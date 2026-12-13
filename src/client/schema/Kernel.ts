import { Schema } from "effect"

export class KernelError extends Schema.TaggedError<KernelError>()("KernelError", {
  message: Schema.String,
}) {}
