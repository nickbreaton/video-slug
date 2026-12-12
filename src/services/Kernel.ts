import { Context, Effect, Layer, Schema } from "effect"

export class KernelError extends Schema.TaggedError<KernelError>()("KernelError", {
  message: Schema.String,
}) {}

const boot = Effect.tryPromise({
  try: async () => {
    const { createKernel } = await import("unkernel/web")
    const distro = new URL("yt-dlp.erofs", document.baseURI).href

    return createKernel({ distro, worker: true, memoryMiB: 512 })
  },
  catch: (cause) => new KernelError({ message: String(cause) }),
})

export class Kernel extends Context.Service<Kernel, {
  readonly exec: (program: string, args: string[]) => Effect.Effect<string, KernelError>
}>()("video-slug/services/Kernel") {
  static readonly layer = Layer.succeed(Kernel, Kernel.of({
    exec: (program, args) =>
      // TODO: Reuse the VM across commands and stop it after 60 seconds idle, once all users release it.
      Effect.acquireUseRelease(
        boot,
        (vm) =>
          Effect.tryPromise({
            try: (signal) => vm.exec(program, args, { signal }),
            catch: (cause) => new KernelError({ message: String(cause) }),
          }).pipe(
            Effect.flatMap(({ exitCode, stdout, stderr }) =>
              exitCode === 0
                ? Effect.succeed(stdout)
                : Effect.fail(new KernelError({ message: stderr || `${program} failed` })),
            ),
          ),
        (vm) => Effect.sync(() => vm.stop()),
      ),
  }))
}
