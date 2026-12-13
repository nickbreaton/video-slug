import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { React } from "effect-ui-react"
import { ItemId } from "@/schema/Library"
import { StorageError } from "@/schema/Storage"
import { Library } from "@/services/Library"

const Message = UiSchema.TaggedEnum({
  Opened: { url: Schema.String },
  Failed: {},
})

export class OpenThumbnail extends Command.Service<OpenThumbnail>()("video-slug/OpenThumbnail", {
  args: { id: ItemId }, stream: true, success: Schema.String, error: StorageError,
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const library = yield* Library

    return ({ id }) => library.openThumbnail(id)
  }))
}

export const Thumbnail = React.component({
  name: "Thumbnail",
  props: Schema.Struct({ id: ItemId }),
  model: Schema.Struct({ url: Schema.NullOr(Schema.String) }),
  message: Message,
}).make({
  init: ($) => $.set({ url: null }).run(
    OpenThumbnail.make({ id: $.props.id }).pipe(Command.match({
      onSuccess: (url) => Message.Opened({ url }),
      onFailure: () => Message.Failed(),
    })),
  ),
  update: {
    Opened: ($, { url }) => $.evolve({ url }),
    Failed: ($) => $.evolve({ url: null }),
  },
  view: (h, { url }) => h.div.props({
    className: "aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-neutral-200",
  }).children(
    url
      ? h.img.props({ src: url, alt: "", className: "size-full object-cover", onError: h.event(Message.Failed()) })
      : null,
  ),
})
