#!/bin/sh
# Renders the app icons from the SVG sources (needs rsvg-convert from librsvg).
set -e
cd "$(dirname "$0")"
cp icon.svg ../public/favicon.svg
rsvg-convert -w 192 -h 192 icon.svg -o ../public/pwa-192.png
rsvg-convert -w 512 -h 512 icon.svg -o ../public/pwa-512.png
rsvg-convert -w 512 -h 512 icon-maskable.svg -o ../public/pwa-512-maskable.png
rsvg-convert -w 180 -h 180 icon-maskable.svg -o ../public/apple-touch-icon.png
echo "Icons written to public/"
