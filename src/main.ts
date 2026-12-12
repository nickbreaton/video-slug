import { Effect, Layer } from "effect"
import { ReactDomHost } from "effect-ui-react/dom"
import { App } from "@/components/App"
import "./styles.css"

const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing application root")
}

ReactDomHost.mount(App, {}, root).pipe(Layer.launch, Effect.runFork)
