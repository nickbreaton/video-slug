import type { Fs, FsFile } from "unkernel/web"
import { Context, Effect, Layer, Stream } from "effect"
import { outputMount } from "@/LibraryLayout"
import { KernelError } from "@/schema/Kernel"
import type { OutputFs } from "./OutputFs"

export interface Job {
  readonly program: string
  readonly args: string[]
  readonly output: OutputFs
  readonly onSaving: () => void
  readonly onLine: (line: string) => void
}

const failure = (cause: unknown) => new KernelError({ message: String(cause) })

const attempt = <A>(run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: failure })

const readLines = (stream: ReadableStream<Uint8Array>, onLine: (line: string) => void) =>
  Stream.fromReadableStream({ evaluate: () => stream, onError: failure }).pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.runForEach((line) => Effect.sync(() => onLine(line.trimEnd()))),
  )

const boot = Effect.gen(function*() {
  const { createKernel } = yield* attempt(() => import("unkernel/web"))

  return yield* attempt(() => createKernel({
    distro: new URL("yt-dlp.erofs", document.baseURI).href,
    worker: true,
    memoryMiB: 768,
    net: {
      kind: "net",
      backend: { kind: "wisp", servers: new URL("/wisp/", location.origin).href.replace(/^http/, "ws") },
    },
  }))
})

type Vm = Effect.Success<typeof boot>

const withVm = <A>(use: (vm: Vm) => Effect.Effect<A, KernelError>) =>
  // TODO: Reuse the VM across commands and stop it after 60 seconds idle, once all users release it.
  // Investigate RcMap for this purpose.
  Effect.acquireUseRelease(
    boot,
    use,
    (vm) => Effect.sync(() => vm.stop()).pipe(
      Effect.andThen(attempt(() => vm.exited)),
      Effect.catch(Effect.logWarning),
    ),
  )

const exec = (program: string, args: string[]) =>
  withVm((vm) => Effect.gen(function*() {
    const { exitCode, stdout, stderr } = yield* attempt((signal) => vm.exec(program, args, { signal, timeout: 120_000 }))

    if (exitCode !== 0) return yield* Effect.fail(failure(stderr || `${program} failed`))

    return stdout
  }))

// Only unkernel's 9p callbacks need promises.
const guestFile = ({ read, writer }: Effect.Success<ReturnType<OutputFs["open"]>>): FsFile => {
  const file = { read: (offset: number, length: number) => Effect.runPromise(read(offset, length)) }

  if (!writer) return file

  return {
    ...file,
    setattr: ({ size }) => size === undefined ? undefined : Effect.runPromise(writer.truncate(size)),
    write: (position, data) => Effect.runPromise(writer.write(position, data)),
    close: () => Effect.runPromise(writer.close),
  }
}

const guestFs = (output: OutputFs): Fs => ({
  getattr: (path) => path === "/"
    ? { type: "dir", mode: 0o755 }
    : Effect.runPromise(output.stat(path).pipe(Effect.map((stat) => ({ type: "file" as const, ...stat })))),
  readdir: () => Effect.runPromise(output.names.pipe(
    Effect.map((names) => names.map((name) => ({ name, type: "file" as const }))),
  )),
  open: (path, flags) => Effect.runPromise(output.open(path, flags.write, flags.truncate).pipe(Effect.map(guestFile))),
  create: (path) => Effect.runPromise(output.create(path).pipe(Effect.map(guestFile))),
  setattr: (path, { size }) => size === undefined ? undefined : Effect.runPromise(output.truncate(path, size)),
  remove: (path) => Effect.runPromise(output.remove(path)),
  rename: (from, to) => Effect.runPromise(output.rename(from, to)),
})

const run = ({ program, args, output, onLine, onSaving }: Job) =>
  withVm((vm) => Effect.gen(function*() {
    const mount = yield* attempt(() => vm.mount(outputMount, guestFs(output)))
    const child = yield* attempt((signal) => vm.spawn(program, args, { pty: false, signal }))
    const errors: string[] = []

    const [end] = yield* Effect.all([
      attempt(() => child.ended),
      readLines(child.stdout, onLine),
      readLines(child.stderr, (line) => errors.push(line)),
      attempt(() => child.stdin.close()),
    ], { concurrency: "unbounded" })

    if (end.type !== "exit" || end.code !== 0) {
      return yield* Effect.fail(failure(errors.join("\n") || `${program} failed`))
    }

    onSaving()

    yield* attempt(() => mount.unmount())
  }))

export class Kernel extends Context.Service<Kernel, {
  readonly exec: (program: string, args: string[]) => Effect.Effect<string, KernelError>
  readonly run: (job: Job) => Effect.Effect<void, KernelError>
}>()("video-slug/services/Kernel") {
  static readonly layer = Layer.succeed(Kernel, Kernel.of({ exec, run }))
}
