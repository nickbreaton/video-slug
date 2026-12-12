import { Context, Effect, Layer } from "effect"
import { Kernel, type KernelError } from "./Kernel"

export class YtDlp extends Context.Service<YtDlp, {
  readonly version: Effect.Effect<string, KernelError>
}>()("video-slug/services/YtDlp") {
  static readonly layer = Layer.effect(YtDlp, Effect.gen(function*() {
    const kernel = yield* Kernel

    return YtDlp.of({
      version: kernel.exec("yt-dlp", ["--version"]).pipe(Effect.map((output) => output.trim())),
    })
  }))
}
