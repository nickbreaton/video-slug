import { Context, Effect, Layer, type Scope } from "effect"

const create = (file: File) => Effect.acquireRelease(
  Effect.sync(() => URL.createObjectURL(file)),
  (url) => Effect.sync(() => URL.revokeObjectURL(url)),
)

export class ObjectUrl extends Context.Service<ObjectUrl, {
  /** The URL stays valid until the scope closes. */
  readonly create: (file: File) => Effect.Effect<string, never, Scope.Scope>
}>()("video-slug/services/ObjectUrl") {
  static readonly layer = Layer.succeed(ObjectUrl, ObjectUrl.of({ create }))
}
