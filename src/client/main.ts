import { Effect, Layer } from "effect"
import { ReactDomHost } from "effect-ui-react/dom"
import { App, CheckKernel, Download } from "@/components/App"
import { Kernel } from "@/services/Kernel"
import { YtDlp } from "@/services/YtDlp"
import "./styles.css"

const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing application root")
}

ReactDomHost.mount(App, {}, root).pipe(
  Layer.provide(Layer.merge(CheckKernel.layer, Download.layer)),
  Layer.provide(YtDlp.layer),
  Layer.provide(Kernel.layer),
  Layer.launch,
  Effect.runFork,
)
