#!/usr/bin/env sh
set -eu

HERDR_VERSION="${HERDR_VERSION:-0.9.5}"
HERDR_SHA256_AMD64="${HERDR_SHA256_AMD64:-14d9e8bc8b4a9e0118d77c32266f76d461f09b40342eb23752960bd89f59929d}"
HERDR_SHA256_ARM64="${HERDR_SHA256_ARM64:-17d7536f2da50859523680ef279dffcac8e4a235f4e46fe8da6c2ec44141897c}"
HERDR_INSTALL_DIR="${HERDR_INSTALL_DIR:-/usr/local/bin}"

arch="${TARGETARCH:-$(uname -m)}"
case "$arch" in
  amd64|x86_64)
    asset="herdr-linux-x86_64"
    checksum="$HERDR_SHA256_AMD64"
    ;;
  arm64|aarch64)
    asset="herdr-linux-aarch64"
    checksum="$HERDR_SHA256_ARM64"
    ;;
  *)
    echo "Unsupported architecture for Herdr: $arch" >&2
    exit 1
    ;;
esac

tmp="$(mktemp "${TMPDIR:-/tmp}/herdr.XXXXXX")"
url="https://github.com/ogulcancelik/herdr/releases/download/v${HERDR_VERSION#v}/${asset}"

cleanup() {
  rm -f "$tmp"
}
trap cleanup EXIT INT TERM

echo "Installing Herdr ${HERDR_VERSION#v} from $url"
curl -fsSL "$url" -o "$tmp"
printf '%s  %s\n' "$checksum" "$tmp" | sha256sum -c -

mkdir -p "$HERDR_INSTALL_DIR"
cp "$tmp" "$HERDR_INSTALL_DIR/herdr"
chmod 0755 "$HERDR_INSTALL_DIR/herdr"

"$HERDR_INSTALL_DIR/herdr" --version
