import { NodeSocket } from "@effect/platform-node"
import { Context, Effect, FiberMap, Layer, Queue, Stream } from "effect"
import { Socket } from "effect/socket"

// Wisp v1: https://github.com/MercuryWorkshop/wisp-protocol/blob/main/protocol.md
const Packet = { connect: 1, data: 2, continue: 3, close: 4 } as const

const Close = {
  unspecified: 0x01,
  voluntary: 0x02,
  invalid: 0x41,
  refused: 0x44,
  blocked: 0x48,
} as const

const tcp = 1
const headerSize = 5

/** How many data packets a client may send on a stream before it must wait. */
const credit = 128

const encode = (type: number, stream: number, payload: Uint8Array) => {
  const packet = new Uint8Array(headerSize + payload.length)

  packet[0] = type
  new DataView(packet.buffer).setUint32(1, stream, true)
  packet.set(payload, headerSize)

  return packet
}

const encodeClose = (stream: number, reason: number) => encode(Packet.close, stream, Uint8Array.of(reason))

const encodeContinue = (stream: number, remaining: number) => {
  const payload = new Uint8Array(4)

  new DataView(payload.buffer).setUint32(0, remaining, true)

  return encode(Packet.continue, stream, payload)
}

const closeReason = ({ reason, cause }: Socket.SocketError) => {
  // The remote finished normally. Anything else reaches the guest as a connection reset.
  if (reason instanceof Socket.SocketCloseError && reason.code === 1000) return Close.voluntary

  if (cause instanceof Error && "code" in cause && cause.code === "ECONNREFUSED") return Close.refused

  return Close.unspecified
}

/** Serves one Wisp client until its WebSocket closes, then drops all its streams. */
const serve = Effect.fn("Wisp.serve")(function*(client: Socket.Socket) {
  const { write, writeAll } = yield* client.writer
  const fibers = yield* FiberMap.make<number>()
  const uploads = new Map<number, Queue.Queue<Uint8Array>>()

  const proxy = Effect.fnUntraced(function*(
    stream: number,
    host: string,
    port: number,
    upload: Queue.Queue<Uint8Array>,
  ) {
    const remote = yield* NodeSocket.makeNet({ host, port, noDelay: true, openTimeout: "15 seconds" })
    const writer = yield* remote.writer

    const send = Effect.gen(function*() {
      for (let sent = 1;; sent++) {
        yield* writer.write(yield* Queue.take(upload))

        if (sent % (credit / 2) === 0) {
          yield* write(encodeContinue(stream, Math.max(0, credit - Queue.sizeUnsafe(upload))))
        }
      }
    })

    // Reading opens the connection. Writes wait for the client, which pauses the remote in turn.
    const receive = Socket.toStream(remote).pipe(
      Stream.map((bytes) => encode(Packet.data, stream, bytes)),
      Stream.runForEachArray(writeAll),
    )

    yield* Effect.raceFirst(receive, send)
  }, Effect.scoped)

  const open = (stream: number, payload: Uint8Array) => Effect.gen(function*() {
    if (uploads.has(stream)) return

    if (payload.length < 4 || payload[0] !== tcp) {
      return yield* write(encodeClose(stream, payload[0] === tcp ? Close.invalid : Close.blocked))
    }

    const port = new DataView(payload.buffer, payload.byteOffset).getUint16(1, true)
    const host = new TextDecoder().decode(payload.subarray(3))

    const upload = yield* Queue.unbounded<Uint8Array>()

    uploads.set(stream, upload)

    yield* proxy(stream, host, port, upload).pipe(
      Effect.as(Close.voluntary),
      Effect.catch((error) => Effect.succeed(closeReason(error))),
      Effect.flatMap((reason) => write(encodeClose(stream, reason))),
      Effect.ignore,
      Effect.ensuring(Effect.sync(() => {
        if (uploads.get(stream) === upload) uploads.delete(stream)
      })),
      FiberMap.run(fibers, stream),
    )
  })

  const drop = (stream: number) => FiberMap.remove(fibers, stream)

  const receive = (packet: Uint8Array) => Effect.gen(function*() {
    if (packet.length < headerSize) return

    const stream = new DataView(packet.buffer, packet.byteOffset).getUint32(1, true)
    const payload = packet.subarray(headerSize)

    switch (packet[0]) {
      case Packet.connect:
        return yield* open(stream, payload)

      case Packet.data: {
        const upload = uploads.get(stream)

        if (upload) yield* Queue.offer(upload, payload)

        return
      }

      case Packet.close:
        return yield* drop(stream)
    }
  })

  yield* write(encodeContinue(0, credit)).pipe(Effect.forkScoped)
  yield* Socket.toStream(client).pipe(Stream.runForEach(receive))
}, Effect.scoped)

export class Wisp extends Context.Service<Wisp, {
  readonly serve: (client: Socket.Socket) => Effect.Effect<void, Socket.SocketError>
}>()("video-slug/services/Wisp") {
  static readonly layer = Layer.succeed(Wisp, Wisp.of({ serve }))
}
