set -euo pipefail

ARCH="${1:-x64}"
case "$ARCH" in
	x64) APPIMAGE_ARCH=x86_64; RUNTIME_SHA256="2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d" ;;
	arm64) APPIMAGE_ARCH=aarch64; RUNTIME_SHA256="00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444" ;;
	*) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
BINARY_DIR="$ROOT/../RuneIDE-linux-$ARCH"
OUT_DIR="$ROOT/.build/linux/appimage"
APPDIR="$OUT_DIR/AppDir-$ARCH"
TOOLS="$OUT_DIR/tools"

APPIMAGETOOL_URL="https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage"
APPIMAGETOOL_SHA256="ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0"
RUNTIME_URL="https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-$APPIMAGE_ARCH"

product() {
	node -p "require(process.argv[1]).$1" "$ROOT/product.json"
}

NAME="$(product applicationName)"
NAME_LONG="$(product nameLong)"
NAME_SHORT="$(product nameShort)"
DESKTOP_NAME="$(product linuxDesktopName)"
ICON="$(product linuxIconName)"
URL_PROTOCOL="$(product urlProtocol)"
VERSION="$(product runeideVersion)"

mkdir -p "$TOOLS"
curl -fsSL -o "$TOOLS/appimagetool" "$APPIMAGETOOL_URL"
curl -fsSL -o "$TOOLS/runtime-$APPIMAGE_ARCH" "$RUNTIME_URL"
sha256sum -c - <<EOF
$APPIMAGETOOL_SHA256  $TOOLS/appimagetool
$RUNTIME_SHA256  $TOOLS/runtime-$APPIMAGE_ARCH
EOF
chmod +x "$TOOLS/appimagetool"

rm -rf "$APPDIR"
mkdir -p "$APPDIR/usr/share/applications"
cp -a "$BINARY_DIR" "$APPDIR/usr/share/$NAME"
cp "$ROOT/resources/linux/code.png" "$APPDIR/$ICON.png"
ln -s "$ICON.png" "$APPDIR/.DirIcon"

sed "s/@@NAME@@/$NAME/g" "$ROOT/build/linux/appimage/AppRun" > "$APPDIR/AppRun"
chmod +x "$APPDIR/AppRun"

desktop() {
	sed \
		-e "s/@@NAME_LONG@@/$NAME_LONG/g" \
		-e "s/@@NAME_SHORT@@/$NAME_SHORT/g" \
		-e "s/@@DESKTOP_NAME@@/$DESKTOP_NAME/g" \
		-e "s/@@NAME@@/$NAME/g" \
		-e "s/@@EXEC@@/$NAME/g" \
		-e "s/@@ICON@@/$ICON/g" \
		-e "s/@@URLPROTOCOL@@/$URL_PROTOCOL/g" \
		"$1" > "$2"
}

desktop "$ROOT/resources/linux/code.desktop" "$APPDIR/$DESKTOP_NAME.desktop"
desktop "$ROOT/resources/linux/code-url-handler.desktop" "$APPDIR/usr/share/applications/$DESKTOP_NAME.UrlHandler.desktop"

ARCH="$APPIMAGE_ARCH" VERSION="$VERSION" APPIMAGE_EXTRACT_AND_RUN=1 \
	"$TOOLS/appimagetool" --no-appstream --runtime-file "$TOOLS/runtime-$APPIMAGE_ARCH" "$APPDIR" "$OUT_DIR/$NAME_SHORT-$VERSION-$APPIMAGE_ARCH.AppImage"
