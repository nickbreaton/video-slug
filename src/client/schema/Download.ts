import { Schema } from "effect"
import { ItemId } from "./Library"

export const DownloadFormat = Schema.Literals(["BestAvailable", "Mp4H264Aac"])

export type DownloadFormat = typeof DownloadFormat.Type

export const DownloadUpdate = Schema.Struct({
  status: Schema.String,
  percent: Schema.NullOr(Schema.Number),
  itemId: Schema.NullOr(ItemId),
})
