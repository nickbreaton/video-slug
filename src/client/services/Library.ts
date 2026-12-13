import { Context, Effect, Layer, Schema, Stream } from "effect"
import { infoFile, stateFile } from "@/LibraryLayout"
import { type Item, type ItemId, ItemState } from "@/schema/Library"
import { StorageError } from "@/schema/Storage"
import { Storage, type StoredItem } from "./Storage"

const decodeState = Schema.decodeEffect(Schema.fromJsonString(ItemState))
const decodeInfo = Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ title: Schema.String })))

const readMedia = Effect.fn("Library.readMedia")(function*(item: StoredItem) {
  const state = yield* item.readText(stateFile).pipe(
    Effect.flatMap(decodeState),
    Effect.mapError((error) => new StorageError({ message: error.message })),
  )

  const file = yield* item.file(state.media)

  return { state, file }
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
}>()("video-slug/services/Library") {
  static readonly layer = Layer.effect(Library, Effect.gen(function*() {
    const storage = yield* Storage

    return Library.of({
      list: storage.items.pipe(
        // Skip incomplete items without swallowing failures to enumerate the library.
        Stream.filterMapEffect((item) => Effect.result(describe(item))),
        Stream.runCollect,
        Effect.map((items) => items.sort((a, b) => b.completedAt - a.completedAt)),
      ),
      open: (id) => Stream.unwrap(Effect.gen(function*() {
        const item = yield* storage.open(id)
        const { file } = yield* readMedia(item)

        const url = yield* Effect.acquireRelease(
          Effect.sync(() => URL.createObjectURL(file)),
          (url) => Effect.sync(() => URL.revokeObjectURL(url)),
        )

        return Stream.concat(Stream.succeed(url), Stream.never)
      })),
    })
  }))
}
