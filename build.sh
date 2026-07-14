#!/usr/bin/env bash
# Build the Meowork .deb (and optionally install it, replacing the old app).
#
#   ./build.sh            build the .deb into dist/
#   ./build.sh --install  build, then install it (replaces the old "tsmanager"
#                         package that also owned /usr/bin/meowork; sudo prompts)
set -euo pipefail

cd "$(dirname "$0")"

INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --install) INSTALL=1 ;;
    -h|--help)
      echo "usage: ./build.sh [--install]"
      echo "  (no args)  build the .deb into dist/"
      echo "  --install  build, then install it (replaces the old app; sudo prompts)"
      exit 0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

# --- build --------------------------------------------------------------------
echo "==> Bundling app (electron-vite) + packaging .deb (electron-builder)…"
npm run dist

DEB="$(ls -t dist/*.deb 2>/dev/null | head -1 || true)"
[ -n "$DEB" ] || { echo "build produced no .deb in dist/" >&2; exit 1; }
echo "==> Built: $DEB"

[ "$INSTALL" -eq 1 ] || { echo "Done. Run './build.sh --install' to install it."; exit 0; }

# --- replace the old app ------------------------------------------------------
# The previously installed "tsmanager" package also ships /usr/bin/meowork and
# meowork.desktop, so it must be removed first to avoid a dpkg file conflict.
if dpkg -l tsmanager >/dev/null 2>&1; then
  echo "==> Removing the old 'tsmanager' package (it owned /usr/bin/meowork)…"
  sudo dpkg -r tsmanager || true
fi

echo "==> Installing (sudo — type your password when prompted)…"
sudo dpkg -i "$DEB" || sudo apt-get install -f -y

# Refresh desktop/menu caches so the launcher entry updates.
echo "==> Refreshing menu caches…"
sudo update-desktop-database /usr/share/applications 2>/dev/null || true
command -v gtk-update-icon-cache >/dev/null && \
  sudo gtk-update-icon-cache -f /usr/share/icons/hicolor 2>/dev/null || true
command -v kbuildsycoca5 >/dev/null && kbuildsycoca5 --noincremental 2>/dev/null || true
command -v kbuildsycoca6 >/dev/null && kbuildsycoca6 --noincremental 2>/dev/null || true

echo "==> Installed. Launch with 'meowork' or find Meowork in the app launcher."
