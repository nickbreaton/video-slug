import { Effect } from "effect"
import { Socket } from "effect/socket"
import { defineWebSocketHandler } from "nitro"
import { Wisp } from "../services/Wisp.ts"

export default defineWebSocketHandler({
  open(peer) {
    // SAFETY: CrossWS types the socket as partial across platforms. Node provides the full event API.
    const ws = peer.websocket as WebSocket
    ws.binaryType = "arraybuffer"
    Socket.fromWebSocket(Effect.succeed(ws)).pipe(
      Effect.flatMap((client) => Wisp.use((wisp) => wisp.serve(client))),
      Effect.provide(Wisp.layer),
      Effect.ensuring(Effect.sync(() => peer.close())),
      Effect.runFork,
    )
  },
})
