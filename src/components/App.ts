import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { React } from "effect-ui-react"
import { Play } from "lucide-react"
import { GlassBadge } from "@/components/vendor/liquid-glass/glass-badge"
import { IconTile } from "@/components/vendor/reui/icon-tile"
import { KernelError } from "@/services/Kernel"
import { YtDlp } from "@/services/YtDlp"

const Message = UiSchema.TaggedEnum({
  CheckKernel: {},
  CheckedKernel: { status: Schema.String },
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

const checkKernel = CheckKernel.make().pipe(
  Command.match({
    onSuccess: (version) => Message.CheckedKernel({ status: `Boot check passed · yt-dlp ${version}` }),
    onFailure: (error) => Message.CheckedKernel({ status: `Boot check failed: ${error.message}` }),
  }),
)

export const App = React.component({
  name: "App",
  model: Schema.Struct({ checking: Schema.Boolean, status: Schema.String }),
  message: Message,
}).make({
  init: () => ({ checking: false, status: "" }),
  update: {
    CheckKernel: ($) => $.set({ checking: true, status: "Starting Alpine…" }).run(checkKernel),
    CheckedKernel: (_, { status }) => ({ checking: false, status }),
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
        className: "rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50",
        disabled: model.checking,
        onClick: h.event(Message.CheckKernel()),
      }).children("Test Linux boot"),
      h.p.props({ role: "status", className: "max-w-md text-center text-sm text-neutral-600" }).children(model.status),
    ),
})
