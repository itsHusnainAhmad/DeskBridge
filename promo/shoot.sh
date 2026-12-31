#!/bin/bash
# Draws the demo desktop and demo phone with headless Chrome: bash promo/shoot.sh "<path to chrome>" <temp profile folder>
cd "$(dirname "$0")"; here=$(pwd -W 2>/dev/null || pwd)
for n in desktop desktop-files demo-phone demo-phone-open; do
  case $n in desk*) z=1920,1080;; *) z=720,1440;; esac
  "$1" --headless=new --user-data-dir="$2" --hide-scrollbars --force-device-scale-factor=1 --window-size=$z --screenshot="$here/shots/$n.png" "file:///$here/$n.html" 2>/dev/null
done
