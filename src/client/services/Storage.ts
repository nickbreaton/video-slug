import { Context, Effect, Exit, Layer, Stream } from "effect"
import { libraryDirectory, stateFile } from "@/LibraryLayout"
import { ItemId, type ItemState } from "@/schema/Library"
import * as Opfs from "./Opfs"
import { outputFs, type OutputFs } from "./OutputFs"

const library = Effect.flatMap(Opfs.root, (root) => Opfs.directory(root, libraryDirectory, true))

const item = (directory: FileSystemDirectoryHandle) => ({
  id: ItemId.make(directory.name),
  file: (name: string) => Opfs.file(directory, name),
  readText: (name: string) => Opfs.readText(directory, name),
})

export type StoredItem = ReturnType<typeof item>

const items = Stream.fromEffect(library).pipe(Stream.flatMap(Opfs.directories), Stream.map(item))

const open = (id: ItemId) => library.pipe(
  Effect.flatMap((root) => Opfs.directory(root, id)),
  Effect.map(item),
)

const save = <E>(run: (output: OutputFs) => Effect.Effect<void, E>) => Effect.gen(function*() {
  const root = yield* library
  const id = ItemId.make(crypto.randomUUID())

  return yield* Effect.acquireUseRelease(
    Opfs.directory(root, id, true),
    (directory) => Effect.scopedWith((scope) => Effect.gen(function*() {
      const output = outputFs(directory, scope)

      yield* run(output)

      const finished = yield* output.finish
      const state: typeof ItemState.Type = { ...finished, completedAt: Date.now() }

      yield* Opfs.writeText(directory, stateFile, JSON.stringify(state))

      return id
    })),
    (_, exit) => Exit.isSuccess(exit) ? Effect.void : Opfs.remove(root, id, true).pipe(
      Effect.catch(Effect.logWarning),
    ),
  )
})

export class Storage extends Context.Service<Storage, {
  readonly items: typeof items
  readonly open: typeof open
  readonly save: typeof save
}>()("video-slug/services/Storage") {
  static readonly layer = Layer.succeed(Storage, Storage.of({ items, open, save }))
}
