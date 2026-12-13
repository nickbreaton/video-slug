#!/bin/sh
set -eu

mkdir -p public
trap 'rm -f public/yt-dlp.erofs.tmp' EXIT
docker run --rm --platform linux/arm64 -i alpine:3.24 sh -e > public/yt-dlp.erofs.tmp <<'BUILD'
apk add --no-cache erofs-utils >&2
mkdir -p /guest/etc/apk
cp -r /etc/apk/keys /etc/apk/repositories /guest/etc/apk/
apk --root /guest --initdb --no-cache add alpine-baselayout busybox ca-certificates yt-dlp-core ffmpeg yt-dlp-ejs yt-dlp-ejs-rt-quickjs >&2
chroot /guest /bin/busybox adduser -D user
echo videoslug > /guest/usr/lib/kw-distro
cat > /guest/etc/inittab <<'INIT'
::sysinit:/usr/lib/kw/rc
::sysinit:/usr/lib/kw/net
hvc0::respawn:/usr/bin/kwbox tty login
::respawn:/usr/bin/kwbox tty serve
::shutdown:/usr/lib/kw/shutdown
INIT
mkfs.erofs --quiet -L kwroot -zlz4 /yt-dlp.erofs /guest >&2
cat /yt-dlp.erofs
BUILD
mv public/yt-dlp.erofs.tmp public/yt-dlp.erofs
