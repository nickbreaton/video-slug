import { Effect, Layer } from "effect"
import { ReactDomHost } from "effect-ui-react/dom"
import { App, CheckKernel } from "@/components/App"
import { Kernel } from "@/services/Kernel"
import { YtDlp } from "@/services/YtDlp"
import "./styles.css"

const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing application root")
}

const services = CheckKernel.layer.pipe(Layer.provide(YtDlp.layer), Layer.provide(Kernel.layer))

ReactDomHost.mount(App, {}, root).pipe(
  Layer.provide(services),
  Layer.launch,
  Effect.runFork,
)
