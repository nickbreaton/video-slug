export const libraryDirectory = "library"
export const stateFile = "state.json"
export const outputMount = "/mnt/output"

const stem = "video"
const thumbnailStem = "thumbnail"

export const mergeFormat = "mp4"
export const infoFile = `${stem}.info.json`
export const outputTemplate = `${outputMount}/${stem}.%(ext)s`
export const thumbnailTemplate = `${outputMount}/${thumbnailStem}.%(ext)s`
export const mediaFiles = [`${stem}.${mergeFormat}`, `${stem}.webm`, `${stem}.mkv`] as const

// Sites choose the image type, so only the stem is known up front.
export const isThumbnail = (name: string) => name.startsWith(`${thumbnailStem}.`)

// yt-dlp and FFmpeg rename temporary files after writing. Give them their
// final OPFS names up front so the guest rename never needs a media copy.
export const outputName = (name: string) => {
  if (name.startsWith(`${infoFile}.`) && name.endsWith(".tmp")) return infoFile

  return mediaFiles.find((file) => name === file.replace(".", ".temp.")) ?? name
}
