import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { nitro } from "nitro/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "guest-image",
      configureServer({ middlewares }) {
        // A mounted path tells Nitro to leave this file to Vite, which supports byte ranges.
        middlewares.use("/yt-dlp.erofs", (_req, _res, next) => next())
      },
    },
    nitro({
      preset: "node-server",
      serverDir: "src/server",
      features: { websocket: true },
    }),
  ],
  resolve: { tsconfigPaths: true },
})
