import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { Badge } from "@/components/ui/badge"
import "./styles.css"

const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing application root")
}

createRoot(root).render(
  <StrictMode>
    <main className="flex min-h-dvh items-center justify-center gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">VideoSlug</h1>
      <Badge variant="secondary">2.0</Badge>
    </main>
  </StrictMode>,
)
