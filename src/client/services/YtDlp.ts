import { Context, Effect, Layer, Queue, Stream } from "effect"
import { mergeFormat, outputTemplate, thumbnailTemplate } from "@/LibraryLayout"
import type { DownloadFormat, DownloadRequest, DownloadUpdate } from "@/schema/Download"
import type { KernelError } from "@/schema/Kernel"
import type { StorageError } from "@/schema/Storage"
import { Kernel } from "./Kernel"
import { Storage } from "./Storage"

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

  return null
}

// An MP4 container alone doesn't guarantee that the browser can decode its tracks.
const formatSelectors = {
  BestAvailable: "bv*+ba/b",
  Mp4H264Aac: [
    "bv[ext=mp4][vcodec^=avc1]+ba[ext=m4a][acodec^=mp4a]",
    "b[ext=mp4][vcodec^=avc1][acodec^=mp4a]",
    // X often omits codec labels. Allow unknowns only after confirmed matches.
    "b[ext=mp4][protocol=https][vcodec^=?avc1][acodec^=?mp4a]",
    "bv[ext=mp4][vcodec^=avc1]+ba[ext=mp4][acodec^=?mp4a]",
  ].join("/"),
} satisfies Record<DownloadFormat, string>

export class YtDlp extends Context.Service<YtDlp, {
  readonly version: Effect.Effect<string, KernelError>
  readonly download: (request: DownloadRequest) => Stream.Stream<typeof DownloadUpdate.Type, KernelError | StorageError>
}>()("video-slug/services/YtDlp") {
  static readonly layer = Layer.effect(YtDlp, Effect.gen(function*() {
    const kernel = yield* Kernel
    const storage = yield* Storage

    return YtDlp.of({
      version: kernel.exec("yt-dlp", ["--version"]).pipe(Effect.map((output) => output.trim())),
      download: ({ url, format }) => Stream.callback<typeof DownloadUpdate.Type, KernelError | StorageError>((queue) => {
        // yt-dlp reports each track separately. The average leaves out boot and merging.
        let bytes = 0
        let seconds = 0

        return storage.save((output) => kernel.run({
          program: "yt-dlp",
          args: [
            "--progress", "--newline", "--progress-delta", "0.5",
            "--socket-timeout", "30", "--retries", "3",
            // QuickJS can spend minutes on the player challenge in the emulated guest.
            "--no-js-runtimes",
            // Multi-video posts can still be playlists. Each library item owns one video and one info file.
            "--no-playlist", "--playlist-items", "1", "--no-write-playlist-metafiles",
            "-f", formatSelectors[format], "--merge-output-format", mergeFormat,
            // Faststart rereads the output before OPFS commits it on close.
            "--postprocessor-args", "Merger+ffmpeg_o:-movflags -faststart",
            "--progress-template",
            "download:transfer %(progress.status)s %(progress.downloaded_bytes)s %(progress.elapsed)s %(progress.total_bytes,progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s %(info.vcodec)s",
            "--no-part", "--no-mtime", "--write-info-json", "--write-thumbnail",
            "-o", outputTemplate, "-o", `thumbnail:${thumbnailTemplate}`, "--", url,
          ],
          output,
          onSaving: () => Queue.offerUnsafe(queue, { status: "Saving…", percent: null, itemId: null }),
          onLine: (line) => {
            if (line.startsWith("transfer finished ")) {
              const track = parse(line)

              bytes += track.bytes
              seconds += track.elapsed
            }

            const update = describe(line)

            if (update) Queue.offerUnsafe(queue, { ...update, itemId: null })
          },
        })).pipe(
          Effect.matchEffect({
            onFailure: (error) => Queue.fail(queue, error),
            onSuccess: (itemId) =>
              Queue.offer(queue, {
                status: `${mbps(bytes / seconds)} · ${mb(bytes)} MB in ${seconds.toFixed(1)} s`,
                percent: null,
                itemId,
              }).pipe(Effect.andThen(Queue.end(queue))),
          }),
          Effect.forkScoped,
        )
      }),
    })
  }))
}
