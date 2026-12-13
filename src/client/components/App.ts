import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiSchema } from "effect/ui"
import { React } from "effect-ui-react"
import { Play } from "lucide-react"
import { GlassBadge } from "@/components/vendor/liquid-glass/glass-badge"
import { IconTile } from "@/components/vendor/reui/icon-tile"
import { DownloadFormat, DownloadRequest, DownloadUpdate, VideoUrl } from "@/schema/Download"
import { KernelError } from "@/schema/Kernel"
import { Item, ItemId } from "@/schema/Library"
import { StorageError } from "@/schema/Storage"
import { Library } from "@/services/Library"
import { YtDlp } from "@/services/YtDlp"
import { Thumbnail } from "./Thumbnail"

const Message = UiSchema.TaggedEnum({
  Open: { id: ItemId },
  Opened: { url: Schema.String },
  Close: {},
  LibraryFailed: { message: Schema.String },
  CheckKernel: {},
  CheckedKernel: { status: Schema.String },
  SetSource: { value: Schema.String },
  SetFormat: { format: DownloadFormat },
  PlaybackFailed: {},
  Start: {},
  Cancel: {},
  Progress: { update: DownloadUpdate },
  Failed: { message: Schema.String },
})

export class CheckKernel extends Command.Service<CheckKernel>()(
  "video-slug/CheckKernel",
  { success: Schema.String, error: KernelError },
) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const ytDlp = yield* YtDlp

    return () => ytDlp.version
  }))
}

const checkKernel = CheckKernel.make().pipe(Command.match({
  onSuccess: (version) => Message.CheckedKernel({ status: `Boot check passed · yt-dlp ${version}` }),
  onFailure: (error) => Message.CheckedKernel({ status: `Boot check failed: ${error.message}` }),
}))

export class ListVideos extends Query.Service<ListVideos>()("video-slug/ListVideos", {
  args: {},
  success: Schema.Array(Item),
  error: StorageError,
  staleTime: 0,
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const library = yield* Library

    return () => library.list
  }))
}

export class Download extends Command.Service<Download>()(
  "video-slug/Download",
  {
    args: DownloadRequest.fields,
    stream: true,
    success: DownloadUpdate,
    error: Schema.Union([KernelError, StorageError]),
    invalidates: () => [ListVideos],
  },
) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const ytDlp = yield* YtDlp

    return ytDlp.download
  }))
}

const download = (request: DownloadRequest) => Download.make(request).pipe(Command.match({
  onSuccess: (update) => Message.Progress({ update }),
  onFailure: (error) => Message.Failed({ message: error.message }),
}))

export class OpenVideo extends Command.Service<OpenVideo>()("video-slug/OpenVideo", {
  args: { id: ItemId }, stream: true, success: Schema.String, error: StorageError,
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const library = yield* Library

    return ({ id }) => library.open(id)
  }))
}

const button = "rounded-lg bg-primary px-4 py-2 text-center text-sm font-medium text-primary-foreground disabled:opacity-50"

export const App = React.component({
  name: "App",
  model: Schema.Struct({
    source: Schema.String,
    format: DownloadFormat,
    checking: Schema.Boolean,
    running: Schema.Boolean,
    status: Schema.String,
    percent: Schema.NullOr(Schema.Number),
    selected: Schema.NullOr(ItemId),
    url: Schema.NullOr(Schema.String),
    libraryError: Schema.String,
  }),
  message: Message,
  queries: { videos: { query: ListVideos, args: () => ({}) } },
}).make({
  init: () => ({
    source: "",
    format: document.createElement("video").canPlayType('video/mp4; codecs="av01.0.12M.08, opus"') ? "BestAvailable" : "Mp4H264Aac",
    checking: false, running: false, status: "", percent: null,
    selected: null, url: null, libraryError: "",
  }),
  update: {
    SetSource: ($, { value }) => $.evolve({ source: value, status: "" }),
    SetFormat: ($, { format }) => $.evolve({ format }),
    PlaybackFailed: ($) => $.evolve({
      libraryError: "This browser couldn’t play this saved video. Use Save video to open it in another player.",
    }),
    LibraryFailed: ($, { message }) => $.evolve({ libraryError: message, selected: null, url: null }),
    Open: ($, { id }) => $.evolve({ selected: id, libraryError: "" }).run(
      OpenVideo.make({ id }).pipe(Command.match({
        onSuccess: (url) => Message.Opened({ url }),
        onFailure: (error) => Message.LibraryFailed({ message: error.message }),
      })),
    ),
    Opened: ($, { url }) => $.evolve({ url }),
    Close: ($) => $.evolve({ selected: null, url: null, libraryError: "" }).run(Command.interrupt(OpenVideo)),
    CheckKernel: ($) => $.evolve({ checking: true, status: "Starting Alpine…" }).run(checkKernel),
    CheckedKernel: ($, { status }) => $.evolve({ checking: false, status }),
    Start: ($) => {
      if ($.model.running || $.model.checking) return $.model

      const url = $.model.source.trim()

      if (!Schema.is(VideoUrl)(url)) return $.evolve({ status: "Enter a valid HTTP or HTTPS video URL." })

      return $.evolve({ running: true, status: "Starting Alpine…", percent: null }).run(
        download({ url, format: $.model.format }),
      )
    },
    Cancel: ($) => $.evolve({ running: false, status: "Download cancelled", percent: null }).run(Command.interrupt(Download)),
    Progress: ($, { update: { status, percent, itemId } }) => $.evolve({ status, percent, running: itemId === null }),
    Failed: ($, { message }) => $.evolve({ running: false, status: message, percent: null }),
  },
  view: (h, model) => {
    const videos = AsyncResult.getOrElse(h.queries.videos, () => [])
    const listError = Option.getOrUndefined(AsyncResult.error(h.queries.videos))

    return h.main.props({ className: "flex min-h-dvh flex-col items-center justify-center gap-5 p-6" }).children(
      h.div.props({ className: "flex items-center gap-3" }).children(
        h.el(IconTile).props({ variant: "solid" }).children(
          h.el(Play).props({ fill: "currentColor", "aria-hidden": true }),
        ),
        h.h1.props({ className: "text-2xl font-semibold tracking-tight" }).children("VideoSlug"),
        h.el(GlassBadge).props({ className: "bg-orange-600 text-white" }).children("Beta"),
      ),
      h.button.props({
        className: button,
        disabled: model.checking || model.running,
        onClick: h.event(Message.CheckKernel()),
      }).children("Test Linux boot"),
      h.form.props({
        className: "grid w-full max-w-sm gap-3 rounded-xl border border-border p-5",
        onSubmit: h.event(Message.Start(), { preventDefault: true }),
      }).children(
        h.label.props({ className: "grid gap-2 font-semibold" }).children(
          "Video URL",
          h.input.props({
            type: "url",
            required: true,
            placeholder: "Paste a video link",
            value: model.source,
            disabled: model.running,
            autoCapitalize: "none",
            spellCheck: false,
            className: "min-w-0 rounded-lg border border-border px-3 py-2 font-normal",
            onChange: h.event((event) => Message.SetSource({ value: event.currentTarget.value })),
          }),
        ),
        h.label.props({ className: "flex items-center gap-2 text-sm" }).children(
          h.input.props({
            type: "checkbox",
            checked: model.format === "Mp4H264Aac",
            disabled: model.running,
            onChange: h.event((event) => Message.SetFormat({
              format: event.currentTarget.checked ? "Mp4H264Aac" : "BestAvailable",
            })),
          }),
          "Compatible MP4 (H.264 + AAC)",
        ),
        h.p.props({ className: "text-xs text-neutral-600" }).children(
          model.format === "Mp4H264Aac" ? "Best compatible quality. Resolution may be lower." : "Best available quality. Some devices may not play it.",
        ),
        model.running
          ? h.progress.props({
              "aria-label": "Current download stage",
              className: "h-2 w-full accent-orange-600",
              max: 100,
              value: model.percent ?? undefined,
            })
          : null,
        model.running
          ? h.button.props({ type: "button", className: button, onClick: h.event(Message.Cancel()) }).children("Cancel download")
          : h.button.props({
              className: button,
              type: "submit",
              disabled: model.checking || !model.source.trim(),
            }).children("Download video"),
      ),
      h.p.props({ role: "status", className: "text-sm text-neutral-600" }).children(model.status),
      listError ? h.p.props({ role: "alert" }).children(listError.message) : null,
      !model.selected && model.libraryError ? h.p.props({ role: "alert" }).children(model.libraryError) : null,
      videos.length ? h.section.props({ className: "flex w-full max-w-sm flex-col gap-3" }).children(
        h.h2.props({ className: "font-semibold" }).children("Saved videos"),
        ...videos.map((item) => h.div.key(item.id).props({ className: "grid gap-2" }).children(
          h.button.props({
            className: "flex items-center gap-3 text-left text-sm underline disabled:no-underline",
            disabled: model.selected !== null,
            onClick: h.event(Message.Open({ id: item.id })),
          }).children(
            Thumbnail(h, { key: item.id, props: { id: item.id } }),
            h.span.props({ className: "line-clamp-3 min-w-0" }).children(item.title),
          ),
          model.selected === item.id && model.url ? h.div.props({ className: "grid gap-2" }).children(
            h.video.props({
              controls: true,
              playsInline: true,
              src: model.url,
              onError: h.event(Message.PlaybackFailed()),
              className: "w-full rounded-lg",
            }),
            model.libraryError ? h.p.props({ role: "alert" }).children(model.libraryError) : null,
            h.a.props({ href: model.url, download: item.media, className: "text-sm underline" }).children("Save video"),
            h.button.props({ className: button, onClick: h.event(Message.Close()) }).children("Close player"),
          ) : null,
        )),
      ) : null,
    )
  },
})
