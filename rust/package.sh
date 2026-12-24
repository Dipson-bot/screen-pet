#!/usr/bin/env bash
# Makes the files people download, on the system itself: ./package.sh <version>   -> dist/
set -euo pipefail
cd "$(dirname "$0")"; v=$1; mkdir -p dist
if [ "$(uname)" = Darwin ]; then
  s=$(mktemp -d)/icon.iconset; mkdir "$s"
  for n in 16 32 128 256; do sips -z $n $n ../build/icon.png --out "$s/icon_${n}x$n.png" >/dev/null; sips -z $((n*2)) $((n*2)) ../build/icon.png --out "$s/icon_${n}x$n@2x.png" >/dev/null; done
  for t in arm64:aarch64 x64:x86_64; do
    d=$(mktemp -d); a="$d/Screen-pet.app/Contents"; mkdir -p "$a/MacOS" "$a/Resources"
    cp "target/${t#*:}-apple-darwin/release/screen-pet" "$a/MacOS/Screen-pet"
    iconutil -c icns "$s" -o "$a/Resources/icon.icns"
    cat > "$a/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.dipsonbot.screenpet</string>
<key>CFBundleName</key><string>Screen-pet</string>
<key>CFBundleExecutable</key><string>Screen-pet</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$v</string>
<key>CFBundleVersion</key><string>$v</string>
<key>LSApplicationCategoryType</key><string>public.app-category.entertainment</string>
<key>LSMinimumSystemVersion</key><string>11.0</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
P
    codesign --force --sign - "$d/Screen-pet.app"   # not a paid signature: only so that Apple silicon runs it
    codesign --verify --strict "$d/Screen-pet.app"
    ln -s /Applications "$d/Applications"
    for i in 1 2 3; do hdiutil create -volname Screen-pet -srcfolder "$d" -ov -format UDZO "dist/Screen-pet-${t%:*}.dmg" && break; sleep 5; done
    [ -s "dist/Screen-pet-${t%:*}.dmg" ]
  done
else
  d=$(mktemp -d); mkdir -p "$d/usr/bin" "$d/usr/share/applications" "$d/usr/share/icons/hicolor/512x512/apps"
  install -m755 target/release/screen-pet "$d/usr/bin/screen-pet"
  cp ../build/icon.png "$d/usr/share/icons/hicolor/512x512/apps/screen-pet.png"
  printf '[Desktop Entry]\nType=Application\nName=Screen-pet\nComment=A pet for your desktop that wears the looks you add\nExec=/usr/bin/screen-pet\nIcon=screen-pet\nCategories=Utility;\n' > "$d/usr/share/applications/screen-pet.desktop"
  about=(-s dir -n screen-pet -v "$v" --license MIT --vendor Dipson-bot --maintainer "Dipson-bot <72684581+Dipson-bot@users.noreply.github.com>" --url https://github.com/Dipson-bot/screen-pet --description "A pet for your desktop that wears the looks you add" -C "$d" --force)
  fpm -t deb "${about[@]}" -a amd64 -d libwebkit2gtk-4.1-0 -d libgtk-3-0 -d libssl3 --deb-recommends libayatana-appindicator3-1 --deb-recommends libnotify-bin -p dist/Screen-pet-linux.deb usr
  fpm -t rpm "${about[@]}" -a x86_64 -d "libwebkit2gtk-4.1.so.0()(64bit)" -d "libgtk-3.so.0()(64bit)" -d "libssl.so.3()(64bit)" -p dist/Screen-pet-linux.rpm usr
  tar -C "$d/usr/bin" -czf dist/Screen-pet-linux.tar.gz screen-pet
fi
ls -l dist
