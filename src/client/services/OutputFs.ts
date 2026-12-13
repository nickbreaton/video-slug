import { Effect, type Scope } from "effect"
import { isThumbnail, mediaFiles, outputName } from "@/LibraryLayout"
import type { StorageError } from "@/schema/Storage"
import * as Opfs from "./Opfs"

const pathError = (path: string, code: "ENOENT" | "EEXIST") =>
  Object.assign(new Error(path), { code })

// A single job owns this flat directory. Files are read after the writer closes.
export const outputFs = (directory: FileSystemDirectoryHandle, scope: Scope.Scope) => {
  const files = new Map<string, FileSystemFileHandle>()
  const writers = new Map<FileSystemFileHandle, Opfs.Writer>()
  let failure: StorageError | undefined

  const lookup = (path: string) => Effect.suspend(() => {
    const handle = files.get(path)

    return handle ? Effect.succeed(handle) : Effect.fail(pathError(path, "ENOENT"))
  })

  const open = Effect.fnUntraced(function*(handle: FileSystemFileHandle, write: boolean, truncate: boolean) {
    const read = (offset: number, length: number) => Effect.suspend(() => {
      if (writers.has(handle)) {
        failure = Opfs.failure("Cannot read an unfinished output file")

        return Effect.fail(failure)
      }

      return Opfs.readRange(handle, offset, length)
    })

    if (!write) return { read, writer: undefined }

    const writer = yield* Opfs.openWriter(handle, { keepExistingData: !truncate }, scope)

    writers.set(handle, writer)

    const close = writer.close.pipe(
      // A failed 9p close may not reach the guest process.
      Effect.tapError((error) => Effect.sync(() => {
        failure = error
      })),
      Effect.ensuring(Effect.sync(() => writers.delete(handle))),
    )

    return { read, writer: { ...writer, close } }
  })

  return {
    names: Effect.sync(() => Array.from(files.keys(), (path) => path.slice(1))),
    stat: (path: string) => lookup(path).pipe(
      Effect.flatMap(Opfs.snapshot),
      Effect.map((file) => ({ size: file.size, mtimeMs: file.lastModified })),
    ),
    open: (path: string, write: boolean, truncate: boolean) =>
      lookup(path).pipe(Effect.flatMap((handle) => open(handle, write, truncate))),
    truncate: Effect.fnUntraced(function*(path: string, size: number) {
      const handle = yield* lookup(path)
      const active = writers.get(handle)

      yield* (active ? active.truncate(size) : Opfs.truncate(handle, size))
    }),
    create: Effect.fnUntraced(function*(path: string) {
      const name = outputName(path.slice(1))

      if (files.has(path) || Array.from(files.values()).some((file) => file.name === name)) {
        return yield* Effect.fail(pathError(path, "EEXIST"))
      }

      const handle = yield* Opfs.createFile(directory, name)

      files.set(path, handle)

      return yield* open(handle, true, true)
    }),
    remove: Effect.fnUntraced(function*(path: string) {
      const handle = yield* lookup(path)

      yield* Opfs.remove(directory, handle.name)

      files.delete(path)
    }),
    // Rename only in the guest namespace. No copy or FileSystemHandle.move required.
    rename: Effect.fnUntraced(function*(from: string, to: string) {
      const file = yield* lookup(from)

      files.delete(from)
      files.set(to, file)
    }),
    finish: Effect.gen(function*() {
      if (failure) return yield* Effect.fail(failure)

      if (writers.size) return yield* Effect.fail(Opfs.failure("Output files are still open"))

      const media = mediaFiles.find((name) => files.has(`/${name}`))
      const handle = media && files.get(`/${media}`)

      if (!handle) return yield* Effect.fail(Opfs.failure("Missing finished video"))

      const file = yield* Opfs.snapshot(handle)

      if (file.name !== media) return yield* Effect.fail(Opfs.failure("Unexpected media filename"))

      if (!file.size) return yield* Effect.fail(Opfs.failure("Empty video"))

      // yt-dlp moves the thumbnail into place last. That rename leaves its OPFS name unchanged.
      const thumbnail = Array.from(files).find(([path]) => isThumbnail(path.slice(1)))?.[1].name

      return { media, thumbnail }
    }),
  }
}

export type OutputFs = Omit<ReturnType<typeof outputFs>, "finish">
