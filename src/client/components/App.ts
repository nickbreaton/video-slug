import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { React } from "effect-ui-react"
import { Play } from "lucide-react"
import { GlassBadge } from "@/components/vendor/liquid-glass/glass-badge"
import { IconTile } from "@/components/vendor/reui/icon-tile"
import { KernelError } from "@/services/Kernel"
import { DownloadUpdate, testVideo, YtDlp } from "@/services/YtDlp"

const Message = UiSchema.TaggedEnum({
  CheckKernel: {},
  CheckedKernel: { status: Schema.String },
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

export class Download extends Command.Service<Download>()(
  "video-slug/Download",
  { stream: true, success: DownloadUpdate, error: KernelError },
) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const ytDlp = yield* YtDlp

    return () => ytDlp.download
  }))
}

const download = Download.make().pipe(Command.match({
  onSuccess: (update) => Message.Progress({ update }),
  onFailure: (error) => Message.Failed({ message: error.message }),
}))

const button = "rounded-lg bg-primary px-4 py-2 text-center text-sm font-medium text-primary-foreground disabled:opacity-50"

export const App = React.component({
  name: "App",
  model: Schema.Struct({ checking: Schema.Boolean, running: Schema.Boolean, ...DownloadUpdate.fields }),
  message: Message,
}).make({
  init: () => ({ checking: false, running: false, status: "", percent: null, file: null }),
  update: {
    CheckKernel: ($) => $.evolve({ checking: true, status: "Starting Alpine…" }).run(checkKernel),
    CheckedKernel: ($, { status }) => $.evolve({ checking: false, status }),
    Start: ($) => $.evolve({ running: true, status: "Starting Alpine…", percent: null, file: null }).run(download),
    Cancel: ($) => $.evolve({ running: false, status: "Test cancelled", percent: null }).run(Command.interrupt(Download)),
    Progress: ($, { update }) => $.evolve({ ...update, running: !update.file }),
    Failed: ($, { message }) => $.evolve({ running: false, status: message, percent: null }),
  },
  view: (h, model) =>
    h.main.props({ className: "flex min-h-dvh flex-col items-center justify-center gap-5 p-6" }).children(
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
      h.div.props({ className: "grid w-full max-w-sm gap-3 rounded-xl border border-border p-5" }).children(
        h.h2.props({ className: "font-semibold" }).children("Download test"),
        h.p.props({ className: "text-sm text-neutral-600" }).children(
          "Download ",
          h.a.props({ href: testVideo, target: "_blank", rel: "noopener noreferrer", className: "underline" }).children("this YouTube video"),
          " at the best available quality through the local server. Allow at least 1.6 GB of storage for this 4K test.",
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
          ? h.button.props({ className: button, onClick: h.event(Message.Cancel()) }).children("Cancel test")
          : h.button.props({
              className: button,
              disabled: model.checking,
              onClick: h.event(Message.Start()),
            }).children("Test download speed"),
        model.file
          ? h.a.props({ href: model.file, download: "yvVo3eq0UKE.mp4", className: "text-center text-sm underline" }).children("Save video")
          : null,
      ),
      h.p.props({ role: "status", className: "max-w-md text-center text-sm break-words tabular-nums text-neutral-600" }).children(model.status),
    ),
})
