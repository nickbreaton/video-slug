import { Context, Effect, Layer, Queue, Schema, Stream } from "effect"
import { Kernel, type KernelError } from "./Kernel"

export const testVideo = "https://youtu.be/yvVo3eq0UKE"

export const DownloadUpdate = Schema.Struct({
  status: Schema.String,
  percent: Schema.NullOr(Schema.Number),
  /** An object URL for the finished file. */
  file: Schema.NullOr(Schema.String),
})

const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1)

// Fields in the order of the progress template below.
const parse = (line: string) => {
  const [, phase, bytes, elapsed, total, speed, eta, video] = line.split(" ")

  return {
    finished: phase === "finished",
    bytes: Number(bytes),
    elapsed: Number(elapsed),
    total: Number(total),
    speed: Number(speed),
    eta: Number(eta),
    track: video === "none" ? "Audio" : "Video",
  }
}

const mbps = (bytesPerSecond: number) => `${(bytesPerSecond * 8 / 1_000_000).toFixed(2)} Mbps`

const transfer = (line: string) => {
  const { finished, bytes, total, speed, eta, track } = parse(line)
  const percent = finished ? 100 : total > 0 ? Math.min(99, Math.floor(100 * bytes / total)) : null
  const details = [percent === null ? track : `${track} ${percent}%`]

  details.push(total > 0 ? `${mb(bytes)} / ${mb(total)} MB` : `${mb(bytes)} MB`)

  if (speed > 0) details.push(mbps(speed))

  if (eta > 0 && !finished) {
    details.push(`ETA ${Math.floor(eta / 60)}:${String(Math.floor(eta % 60)).padStart(2, "0")}`)
  }

  return { status: details.join(" · "), percent }
}

const describe = (line: string) => {
  if (line.startsWith("transfer ")) return transfer(line)

  if (line.startsWith("[youtube]")) return { status: "Reading video information…", percent: null }

  if (line.startsWith("[Merger]")) return { status: "Merging video and audio…", percent: null }

  if (line === "[save]") return { status: "Saving…", percent: null }

  return null
}

export class YtDlp extends Context.Service<YtDlp, {
  readonly version: Effect.Effect<string, KernelError>
  readonly download: Stream.Stream<typeof DownloadUpdate.Type, KernelError>
}>()("video-slug/services/YtDlp") {
  static readonly layer = Layer.effect(YtDlp, Effect.gen(function*() {
    const kernel = yield* Kernel

    return YtDlp.of({
      version: kernel.exec("yt-dlp", ["--version"]).pipe(Effect.map((output) => output.trim())),
      download: Stream.callback<typeof DownloadUpdate.Type, KernelError>((queue) => {
        // yt-dlp reports each track separately. The average leaves out boot and merging.
        let bytes = 0
        let seconds = 0

        return kernel.run({
          program: "yt-dlp",
          args: [
            "--progress", "--newline", "--progress-delta", "0.5",
            "--socket-timeout", "30", "--retries", "3",
            // QuickJS can spend minutes on the player challenge in the emulated guest.
            "--no-playlist", "--no-js-runtimes",
            "-f", "bv*+ba/b", "--merge-output-format", "mp4",
            "--progress-template",
            "download:transfer %(progress.status)s %(progress.downloaded_bytes)s %(progress.elapsed)s %(progress.total_bytes,progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s %(info.vcodec)s",
            "-o", "/home/user/video.%(ext)s", "--", testVideo,
          ],
          output: "/home/user/video.mp4",
          onLine: (line) => {
            if (line.startsWith("transfer finished ")) {
              const track = parse(line)

              bytes += track.bytes
              seconds += track.elapsed
            }

            const update = describe(line)

            if (update) Queue.offerUnsafe(queue, { ...update, file: null })
          },
        }).pipe(
          Effect.matchEffect({
            onFailure: (error) => Queue.fail(queue, error),
            onSuccess: (file) =>
              Queue.offer(queue, {
                status: `${mbps(bytes / seconds)} · ${mb(bytes)} MB in ${seconds.toFixed(1)} s`,
                percent: null,
                file: URL.createObjectURL(file),
              }).pipe(Effect.andThen(Queue.end(queue))),
          }),
          Effect.forkScoped,
        )
      }),
    })
  }))
}
