import { Context, Effect, Layer, Schema } from "effect"

export class KernelError extends Schema.TaggedError<KernelError>()("KernelError", {
  message: Schema.String,
}) {}

// The tracks and the merged file must fit together outside the guest's RAM-backed /tmp.
const scratch = { name: "video-slug-scratch", backend: "opfs" } as const

export interface Job {
  readonly program: string
  readonly args: string[]
  /** The guest file to save once the program succeeds. */
  readonly output: string
  readonly onLine: (line: string) => void
}

const attempt = <A>(run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new KernelError({ message: String(cause) }) })

const readLines = async (stream: ReadableStream<Uint8Array>, onLine: (line: string) => void) => {
  const decoder = new TextDecoder()
  let pending = ""

  await stream.pipeTo(new WritableStream<Uint8Array>({
    write(bytes) {
      const lines = (pending + decoder.decode(bytes, { stream: true })).split("\n")

      pending = lines.pop() ?? ""

      for (const line of lines) onLine(line.trimEnd())
    },
  }))

  if (pending) onLine(pending)
}

const boot = attempt(async () => {
  const { createKernel, resetDataDisk } = await import("unkernel/web")

  // Clear any incomplete download left by a closed tab.
  await resetDataDisk(scratch)

  return createKernel({
    distro: new URL("yt-dlp.erofs", document.baseURI).href,
    worker: true,
    memoryMiB: 768,
    disks: [{ kind: "data", template: "bundled", ...scratch }],
    net: {
      kind: "net",
      // src/server/services/Wisp.ts carries the guest's connections.
      backend: { kind: "wisp", servers: new URL("/wisp/", location.origin).href.replace(/^http/, "ws") },
    },
  })
})

type Vm = Effect.Success<typeof boot>

const withVm = <A>(use: (vm: Vm, signal: AbortSignal) => Promise<A>) =>
  // TODO: Reuse the VM across commands and stop it after 60 seconds idle, once all users release it.
  Effect.acquireUseRelease(
    boot,
    (vm) => attempt((signal) => use(vm, signal)),
    (vm) => Effect.promise(async () => {
      vm.stop()
      await vm.exited

      const { resetDataDisk } = await import("unkernel/web")

      await resetDataDisk(scratch)
    }).pipe(Effect.catchCause(Effect.logWarning)),
  )

const exec = (program: string, args: string[]) =>
  withVm(async (vm, signal) => {
    const { exitCode, stdout, stderr } = await vm.exec(program, args, { signal, timeout: 120_000 })

    if (exitCode !== 0) throw new Error(stderr || `${program} failed`)

    return stdout
  })

const run = ({ program, args, output, onLine }: Job) =>
  withVm(async (vm, signal) => {
    const child = await vm.spawn(program, args, { pty: false, signal })
    const errors: string[] = []

    const [end] = await Promise.all([
      child.ended,
      readLines(child.stdout, onLine),
      readLines(child.stderr, (line) => errors.push(line)),
      child.stdin.close(),
    ])

    if (end.type !== "exit" || end.code !== 0) throw new Error(errors.join("\n") || `${program} failed`)

    onLine("[save]")

    const root = await navigator.storage.getDirectory()
    const handle = await root.getFileHandle("video.mp4", { create: true })
    const file = await handle.createWritable()
    const reader = await vm.spawn("cat", [output], { pty: false, signal })

    const [copied] = await Promise.all([
      reader.ended,
      reader.stdout.pipeTo(file, { signal }),
      reader.stdin.close(),
    ])

    if (copied.type !== "exit" || copied.code !== 0) throw new Error("Could not read the finished video")

    return handle.getFile()
  })

export class Kernel extends Context.Service<Kernel, {
  readonly exec: (program: string, args: string[]) => Effect.Effect<string, KernelError>
  readonly run: (job: Job) => Effect.Effect<File, KernelError>
}>()("video-slug/services/Kernel") {
  static readonly layer = Layer.succeed(Kernel, Kernel.of({ exec, run }))
}
