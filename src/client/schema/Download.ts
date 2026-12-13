import { Schema } from "effect"
import { ItemId } from "./Library"

export const DownloadFormat = Schema.Literals(["BestAvailable", "Mp4H264Aac"])

export type DownloadFormat = typeof DownloadFormat.Type

export const VideoUrl = Schema.String.check(
  Schema.makeFilter((value) => /^https?:\/\//i.test(value) && URL.canParse(value)),
).pipe(Schema.brand("VideoUrl"))

export const DownloadRequest = Schema.Struct({
  url: VideoUrl,
  format: DownloadFormat,
})

export type DownloadRequest = typeof DownloadRequest.Type

export const DownloadUpdate = Schema.Struct({
  status: Schema.String,
  percent: Schema.NullOr(Schema.Number),
  itemId: Schema.NullOr(ItemId),
})
