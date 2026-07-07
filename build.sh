#!/usr/bin/env bash
# Build the MEOWork .deb (and optionally install it).
#
#   ./build.sh            build the .deb into dist/
#   ./build.sh --install  build, then install it (sudo will prompt for your password)
set -euo pipefail

cd "$(dirname "$0")"

INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --install) INSTALL=1 ;;
    -h|--help)
      echo "usage: ./build.sh [--install]"
      echo "  (no args)  build the .deb into dist/"
      echo "  --install  build, then install it (sudo will prompt for your password)"
      exit 0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

# --- build --------------------------------------------------------------------
echo "==> Building .deb with electron-builder…"
./node_modules/.bin/electron-builder --linux deb

DEB="$(ls -t dist/*.deb 2>/dev/null | head -1 || true)"
[ -n "$DEB" ] || { echo "build produced no .deb in dist/" >&2; exit 1; }
echo "==> Built: $DEB"

[ "$INSTALL" -eq 1 ] || { echo "Done. Run './build.sh --install' to install it."; exit 0; }

# --- install ------------------------------------------------------------------
echo "==> Installing (sudo — type your password when prompted)…"
sudo dpkg -i "$DEB" || sudo apt-get install -f -y   # -f pulls in any missing deps

# Refresh desktop/menu caches so the icon shows up in the KDE launcher.
echo "==> Refreshing menu caches…"
sudo update-desktop-database /usr/share/applications 2>/dev/null || true
command -v gtk-update-icon-cache >/dev/null && \
  sudo gtk-update-icon-cache -f /usr/share/icons/hicolor 2>/dev/null || true
# kbuildsycoca rebuilds the *current user's* menu, so run it without sudo.
command -v kbuildsycoca5 >/dev/null && kbuildsycoca5 --noincremental 2>/dev/null || true

echo "==> Installed. Launch with 'meowork' or find MEOWork in the app launcher."
