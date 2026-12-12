# VideoSlug

Add videos from around the web to a personal library a  to your device for convenient offline viewing.

Powered by [unkernel](https://unkernel.dev/) and [yt-dlp](https://github.com/yt-dlp/yt-dlp).

## Test a download in unkernel

With Bun, Node.js and Docker running in Linux container mode:

```sh
bun install
bun run image:build
bun run image:download
```

Docker builds an ARM64 Alpine image at `public/yt-dlp.erofs`. The Node smoke test
boots that image in unkernel and uses the host network to download MDN's CC0
flower video with yt-dlp. It saves the result to `downloads/flower.mp4`.
The image includes yt-dlp-core and omits FFmpeg.

## Test a browser boot

After building the image, run `bun run dev` and select **Test Linux boot**.
The app starts Alpine in a Web Worker, runs `yt-dlp --version`, and stops
the guest. Guest networking is disabled. The static host must support HTTP
range requests for `yt-dlp.erofs`.
