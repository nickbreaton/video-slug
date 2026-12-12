import { Effect, Layer, Schema } from "effect"
import { React } from "effect-ui-react"
import { ReactDomHost } from "effect-ui-react/dom"
import { Play } from "lucide-react"
import { GlassBadge } from "@/components/liquid-glass/glass-badge"
import { IconTile } from "@/components/reui/icon-tile"
import "./styles.css"

const App = React.component({
  name: "App",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    h.main.props({ className: "flex min-h-dvh items-center justify-center gap-3" }).children(
      h.el(IconTile).props({ variant: "solid" }).children(h.el(Play).props({ fill: "currentColor", "aria-hidden": true })),
      h.h1.props({ className: "text-2xl font-semibold tracking-tight" }).children("VideoSlug"),
      h.el(GlassBadge).props({ className: "bg-orange-600 text-white" }).children("Beta"),
    ),
})

const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing application root")
}

ReactDomHost.mount(App, {}, root).pipe(Layer.launch, Effect.runFork)
