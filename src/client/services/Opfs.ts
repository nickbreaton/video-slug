import { type Cause, Deferred, Effect, Exit, Fiber, Queue, type Scope, Sink, Stream } from "effect"
import { StorageError } from "@/schema/Storage"

export const failure = (cause: unknown) => new StorageError({ message: String(cause) })

export const root = Effect.tryPromise({ try: () => navigator.storage.getDirectory(), catch: failure })

export const directory = (parent: FileSystemDirectoryHandle, name: string, create = false) =>
  Effect.tryPromise({ try: () => parent.getDirectoryHandle(name, { create }), catch: failure })

export const directories = (parent: FileSystemDirectoryHandle) =>
  Stream.fromAsyncIterable(parent.values(), failure).pipe(
    Stream.filter((entry) => entry.kind === "directory"),
  )

export const remove = (parent: FileSystemDirectoryHandle, name: string, recursive = false) =>
  Effect.tryPromise({ try: () => parent.removeEntry(name, { recursive }), catch: failure })

export const file = (parent: FileSystemDirectoryHandle, name: string) =>
  Effect.tryPromise({ try: () => parent.getFileHandle(name), catch: failure }).pipe(
    Effect.flatMap(snapshot),
  )

export const readText = (parent: FileSystemDirectoryHandle, name: string) =>
  file(parent, name).pipe(Effect.flatMap((file) => Effect.tryPromise({ try: () => file.text(), catch: failure })))

const withWriter = (
  handle: FileSystemFileHandle,
  options: FileSystemCreateWritableOptions,
  use: (writer: FileSystemWritableFileStream) => Effect.Effect<void, StorageError>,
) => Effect.acquireUseRelease(
  Effect.tryPromise({ try: () => handle.createWritable(options), catch: failure }),
  use,
  (writer, exit) => Exit.isSuccess(exit)
    ? Effect.tryPromise({ try: () => writer.close(), catch: failure })
    : Effect.tryPromise({ try: () => writer.abort(), catch: failure }).pipe(Effect.ignore),
)

export const writeText = Effect.fn("Opfs.writeText")(function*(
  parent: FileSystemDirectoryHandle,
  name: string,
  text: string,
) {
  const handle = yield* createFile(parent, name)

  yield* withWriter(handle, {}, (writer) => Effect.tryPromise({ try: () => writer.write(text), catch: failure }))
})

// The guest pushes one command at a time and expects a reply after the write.
// The sink pulls the acknowledgement only after the browser accepts the chunk.
export const openWriter = Effect.fn("Opfs.openWriter")(function*(
  handle: FileSystemFileHandle,
  options: FileSystemCreateWritableOptions,
  scope: Scope.Scope,
) {
  const commands = yield* Queue.bounded<Stream.Stream<FileSystemWriteChunkType>, Cause.Done>(1)
  const writable = yield* Effect.tryPromise({ try: () => handle.createWritable(options), catch: failure })

  const pump = yield* Stream.fromQueue(commands).pipe(
    Stream.flatten(),
    Stream.run(Sink.fromWritableStream<FileSystemWriteChunkType, StorageError>({
      evaluate: () => writable,
      onError: failure,
    })),
    Effect.forkIn(scope, { startImmediately: true }),
  )

  const send = (command: FileSystemWriteChunkType) => Effect.gen(function*() {
    const done = yield* Deferred.make<void>()
    const request = Stream.concat(Stream.succeed(command), Stream.fromEffectDrain(Deferred.succeed(done, undefined)))

    yield* Queue.offer(commands, request)
    yield* Deferred.await(done)
  }).pipe(Effect.raceFirst(Fiber.join(pump)))

  return {
    write: (position: number, data: Uint8Array) =>
      send({ type: "write", position, data: new Uint8Array(data) }).pipe(Effect.as(data.length)),
    truncate: (size: number) => send({ type: "truncate", size }),
    close: Queue.end(commands).pipe(Effect.andThen(Fiber.join(pump))),
  }
})

export type Writer = Effect.Success<ReturnType<typeof openWriter>>

export const createFile = (parent: FileSystemDirectoryHandle, name: string) =>
  Effect.tryPromise({ try: () => parent.getFileHandle(name, { create: true }), catch: failure })

export const snapshot = (handle: FileSystemFileHandle) =>
  Effect.tryPromise({ try: () => handle.getFile(), catch: failure })

export const readRange = (handle: FileSystemFileHandle, offset: number, length: number) =>
  snapshot(handle).pipe(
    Effect.flatMap((file) => Effect.tryPromise({
      try: () => file.slice(offset, offset + length).arrayBuffer(),
      catch: failure,
    })),
    Effect.map((bytes) => new Uint8Array(bytes)),
  )

export const truncate = (handle: FileSystemFileHandle, size: number) =>
  withWriter(handle, { keepExistingData: true }, (writer) =>
    Effect.tryPromise({ try: () => writer.truncate(size), catch: failure })
  )
