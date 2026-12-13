import { Schema } from "effect"
import { mediaFiles } from "@/LibraryLayout"

export const ItemId = Schema.String.pipe(Schema.brand("LibraryItemId"))

export type ItemId = typeof ItemId.Type

export const ItemState = Schema.Struct({
  media: Schema.Literals(mediaFiles),
  thumbnail: Schema.optional(Schema.String),
  completedAt: Schema.Number,
})

export const Item = Schema.Struct({
  id: ItemId,
  title: Schema.String,
  ...ItemState.fields,
})
