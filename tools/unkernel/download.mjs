import { mkdir, writeFile } from "node:fs/promises"
import { createKernel, directBackend } from "unkernel/node"

const url = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"

const vm = await createKernel({
  distro: "public/yt-dlp.erofs",
  memoryMiB: 512,
  net: directBackend(),
})

try {
  const result = await vm.exec("yt-dlp", [
    "--no-progress", "--socket-timeout", "15", "--retries", "1",
    "-o", "/tmp/flower.mp4", "--", url,
  ])

  console.log(result.stdout)

  if (result.exitCode !== 0) {
    throw new Error(result.stderr || "yt-dlp failed")
  }

  const file = await vm.exec("cat", ["/tmp/flower.mp4"], { encoding: "buffer" })

  if (file.exitCode !== 0 || !file.stdout.length) {
    throw new Error("Failed to read the downloaded video")
  }

  await mkdir("downloads", { recursive: true })
  await writeFile("downloads/flower.mp4", file.stdout)
  console.log(`Saved downloads/flower.mp4 (${file.stdout.length} bytes)`)
} finally {
  vm.stop()
}
