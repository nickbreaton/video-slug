import { Effect, Layer } from "effect"
import { ReactDomHost } from "effect-ui-react/dom"
import { App, CheckKernel, Download, ListVideos, OpenVideo } from "@/components/App"
import { OpenThumbnail } from "@/components/Thumbnail"
import { Storage } from "@/services/Storage"
import { Library } from "@/services/Library"
import { ObjectUrl } from "@/services/ObjectUrl"
import { Kernel } from "@/services/Kernel"
import { YtDlp } from "@/services/YtDlp"
import "./styles.css"

const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing application root")
}

ReactDomHost.mount(App, {}, root).pipe(
  Layer.provide(Layer.mergeAll(CheckKernel.layer, Download.layer, ListVideos.layer, OpenVideo.layer, OpenThumbnail.layer)),
  Layer.provide(Layer.merge(YtDlp.layer, Library.layer)),
  Layer.provide(Layer.mergeAll(Kernel.layer, Storage.layer, ObjectUrl.layer)),
  Layer.launch,
  Effect.runFork,
)
