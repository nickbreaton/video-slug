# VideoSlug 2.0

VideoSlug is an open-source, self-hostable web app for saving videos to a phone and watching them offline. Open the site, paste a link, and download.

The device runs yt-dlp and FFmpeg and owns the library. A small server provides the app and network access for downloads. Once a video is saved, opening the app, browsing the library and watching it should work when the server is inaccessible. 

This plan is intended to be implemented in small, reviewable chunks, not all at once.

## Features

### Open the app

- Use a mobile-first website directly or install it as a PWA.
- Self-host an instance on a home server, it should fully stateless.

### Add a video

- Paste a URL to immediately fetch the title, thumbnail, duration, source and available formats.
- Show quality, estimated size and device compatibility when known. Offer a sensible default and let the user choose another format.
- Add the selection to the queue and continue browsing or adding links. 

Note: Using unkernal allows us to download just once to the device itself. Sometimes multiple streams are combined with ffmpeg, so this elinamtes work on the server and double douwnloading of initial then combined resources. It also allows the browser to select the best codec for its needs.

### Manage downloads

- Run one download at a time. Show the active job, waiting items and failures that can be retried.
- Distinguish preparation, video and audio transfer, merging and saving. Show progress, speed and time remaining when available.
- Cancel an active job, remove a waiting item or retry a failed download. Preserve completed videos across interruptions and explain which jobs need restarting.

### Browse and watch offline

- Browse saved videos by thumbnail, title, duration and source. Show file size and playback progress.
- Play with native video controls, seek, use available captions and resume from the last position.
- Export a video to the device independently of the app. Show storage usage and free space, and let users delete individual videos and their associated files.

## Technical decisions

### Application architecture

- TypeScript, Vite, React, Effect and `effect-ui-react`. Effect services manage resources and application logic. Effect UI handles state and presentation.
- Split `src/client` and `src/server`. Nitro builds the client and Node server together.
- Keep the library and player independent of Linux and the network. Start the VM only for work that requires the guest tools.

### Design system

- Tailwind, shadcn/ui and ReUI. Use Liquid Glass sparingly, currently just the Beta badge.
- Only vendored shadcn components use TSX. Write app UI in Effect UI `.ts` files. Anti-slop linting is installed.

### Linux runtime

- `unkernel` runs Alpine ARM64 in a browser worker with 768 MiB of guest memory. Docker builds the EROFS image with yt-dlp, FFmpeg, CA certificates and JS runtime required by yt-dlp. 
- Boot on demand and release per job. Consider an idle timeout if repeated boots are expensive.
- The guest sends TCP traffic over the same-origin `/wisp/` WebSocket. The home server connects upstream. Media bytes pass through it, while the device runs yt-dlp, merges and stores the result.
- Serve a prebuilt image as a static asset with byte-range support.

### Effect services

- `Kernel` handles VM lifecycle, commands and file transfer. `YtDlp` runs the test download and reports progress. `Wisp` manages TCP streams per connection.
- **Metadata and downloads** — Extend `YtDlp` to extract metadata, list formats and run the selected download. Keep process output parsing and cancellation inside the service.
- **Queue** — Schedule one job at a time and track waiting, active, failed and cancelled jobs.
- **Storage** — Own OPFS access, the guest mount, quota checks and cleanup of unfinished files.
- **Library** — Discover completed items, decode metadata, update playback state and open files for playback or export.
- **Settings** — Persist user preferences independently of the library. Queue and preference storage can use IndexedDB without duplicating the video catalog.

### Local storage

**The Origin Private File System (OPFS) is the system of record for the library.** Each video is a self-contained directory. The app should be able to discard its in-memory index, restart offline and reconstruct the entire library from those directories.

#### One file shared by Linux and the browser

- **Mount one item.** `Storage` opens `library/<item-id>/` in OPFS and exposes that directory to Linux at `/mnt/output` through [unkernel’s custom `Fs` interface](https://github.com/pithings/unkernel#mount-host-files) over 9p. An OPFS-backed virtual disk can hold scratch files, but the browser needs individual file handles for the library.
- **Write the final file in place.** Direct FFmpeg’s output and yt-dlp’s sidecar files to the mount. Map guest writes to byte offsets in an OPFS writable stream so FFmpeg can go back and update the MP4 header. Wait for successful processing and [writer closure](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/createWritable) before marking the item complete in `state.json`. Ignore unfinished items during discovery.
- **Query OPFS through Effect.** `Library` enumerates item directories through `Storage`, decodes the metadata and returns the selected media [`File`](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/getFile) on demand. This works independently of the mount and VM. Keep completed media immutable and save playback changes separately.
- **Play and seek locally.** Set the native video element’s `src` to `URL.createObjectURL(file)`. The browser can seek within a supported media file directly, without a second export, a JavaScript buffer of the whole video or an HTTP server. Scope each [object URL](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Schemes/blob) to its consumer with `Effect.acquireRelease`. Revoke it after detaching the player and create a fresh URL from OPFS when reopening the item.

#### Library layout

Example of one completed item, with filenames illustrative of the selected format and available sidecars.

```text
library/<item-id>/
  video.mp4
  video.info.json
  thumbnail.webp
  subtitles.en.vtt
  state.json
```

- Keep yt-dlp's original metadata from `--write-info-json`. Decode only the fields the UI needs with Effect Schema, tolerating missing optional fields and extra extractor data.
- Save thumbnails and subtitles locally when available. Keep app-owned state such as completion, media filename and playback position in `state.json`. Updating playback position leaves extractor metadata untouched.
- Deleting a library item removes its directory and any cached entry. An exported copy remains independent.

#### Offline availability

- Cache the application shell with a service worker. Opening the library should require neither a server request nor a cached Linux image.
- Request persistent browser storage where supported. Estimate peak space for separate tracks and the merged output before starting a job. Make clear that clearing site data removes the local library and offer export for safekeeping.

### Hosting and deployment

- Self-host a stateless Nitro Node server for the app, Linux image and Wisp. Use `bun run dev` or `bun run build` followed by `bun run start`. The start script binds to loopback.
- Document Tailscale setup as recommended path.

### Security

- Keep the prototype private. Wisp currently has no authentication or destination restrictions. Before exposing it, validate origins, control access, restrict destinations including private networks, and limit resource use. Keep the no-setup phone experience as a design constraint.
