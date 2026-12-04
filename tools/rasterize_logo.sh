#!/bin/sh
# rasterize_logo.sh -- turns the official logo (public/img/bandter-logo.svg,
# never edited) into tools/assets/bandter-logo@4x.png (1152x288, transparent)
# so make_crunch.py can JPEG-crunch it without needing an SVG library.
#
# Only needed when the SVG changes. Uses headless Chrome/Chromium because it
# is the one SVG renderer everybody already has; set CHROME to override.
#
#   sh tools/rasterize_logo.sh && python3 tools/make_crunch.py
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
SVG="$HERE/../public/img/bandter-logo.svg"
OUT="$HERE/assets/bandter-logo@4x.png"
CHROME=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
command -v "$CHROME" >/dev/null 2>&1 || [ -x "$CHROME" ] || CHROME=$(command -v chromium || command -v chromium-browser || command -v google-chrome)
TMP=$(mktemp -d)
cat > "$TMP/logo.html" <<HTML
<!doctype html><style>html,body{margin:0;background:transparent}img{display:block;width:1152px;height:288px}</style>
<img src="file://$SVG">
HTML
mkdir -p "$HERE/assets"
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --default-background-color=00000000 --window-size=1152,288 \
  --screenshot="$OUT" "file://$TMP/logo.html" >/dev/null 2>&1
rm -rf "$TMP"
echo "wrote $OUT"
