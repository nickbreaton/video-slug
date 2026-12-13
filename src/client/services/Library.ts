import { Context, Effect, Layer, Schema, Stream } from "effect"
import { infoFile, stateFile } from "@/LibraryLayout"
import { type Item, type ItemId, ItemState } from "@/schema/Library"
import { StorageError } from "@/schema/Storage"
import { ObjectUrl } from "./ObjectUrl"
import { Storage, type StoredItem } from "./Storage"

const decodeState = Schema.decodeEffect(Schema.fromJsonString(ItemState))
const decodeInfo = Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ title: Schema.String })))

const readState = (item: StoredItem) => item.readText(stateFile).pipe(
  Effect.flatMap(decodeState),
  Effect.mapError((error) => new StorageError({ message: error.message })),
)

const readMedia = Effect.fn("Library.readMedia")(function*(item: StoredItem) {
  const state = yield* readState(item)
  const file = yield* item.file(state.media)

  return { state, file }
})

const readThumbnail = Effect.fn("Library.readThumbnail")(function*(item: StoredItem) {
  const { thumbnail } = yield* readState(item)

  if (!thumbnail) return yield* Effect.fail(new StorageError({ message: "Missing thumbnail" }))

  return yield* item.file(thumbnail)
})

const describe = Effect.fn("Library.describe")(function*(item: StoredItem) {
  const { state } = yield* readMedia(item)

  const title = yield* item.readText(infoFile).pipe(
    Effect.flatMap(decodeInfo),
    Effect.map((info) => info.title),
    Effect.orElseSucceed(() => item.id),
  )

  return { id: item.id, title, ...state }
})

export class Library extends Context.Service<Library, {
  readonly list: Effect.Effect<ReadonlyArray<typeof Item.Type>, StorageError>
  readonly open: (id: ItemId) => Stream.Stream<string, StorageError>
  readonly openThumbnail: (id: ItemId) => Stream.Stream<string, StorageError>
}>()("video-slug/services/Library") {
  static readonly layer = Layer.effect(Library, Effect.gen(function*() {
    const storage = yield* Storage
    const objectUrl = yield* ObjectUrl

    return Library.of({
      list: storage.items.pipe(
        // Skip incomplete items without swallowing failures to enumerate the library.
        Stream.filterMapEffect((item) => Effect.result(describe(item))),
        Stream.runCollect,
        Effect.map((items) => items.sort((a, b) => b.completedAt - a.completedAt)),
      ),
      // Both streams stay open after emitting, so the URL lives until the consumer stops listening.
      open: (id) => Stream.fromEffect(storage.open(id)).pipe(
        Stream.mapEffect(readMedia),
        Stream.mapEffect(({ file }) => objectUrl.create(file)),
        Stream.concat(Stream.never),
        Stream.scoped,
      ),
      openThumbnail: (id) => Stream.fromEffect(storage.open(id)).pipe(
        Stream.mapEffect(readThumbnail),
        Stream.mapEffect(objectUrl.create),
        Stream.concat(Stream.never),
        Stream.scoped,
      ),
    })
  }))
}
