cd "$(dirname "$0")"
npx --prefix .. electron render.js out-wide.mp4 2>&1 | grep -vE "ERROR:|THREE"
npx --prefix .. electron render.js out-tall.mp4 tall 2>&1 | grep -vE "ERROR:|THREE"
ls -la *.mp4
