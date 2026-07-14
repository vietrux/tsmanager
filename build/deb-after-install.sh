#!/bin/bash
# Meowork post-install. Creates the /usr/bin/meowork launcher and makes the
# Electron chrome-sandbox setuid-root so the app starts sandboxed even where
# unprivileged user namespaces are restricted (modern kernels / Ubuntu 24.x
# AppArmor). electron-builder's default probe misdetects this because it runs
# as root at install time, so we force the SUID helper unconditionally.

if type update-alternatives 2>/dev/null >&1; then
    if [ -L '/usr/bin/meowork' ] && [ -e '/usr/bin/meowork' ] && [ "$(readlink '/usr/bin/meowork')" != '/etc/alternatives/meowork' ]; then
        rm -f '/usr/bin/meowork'
    fi
    update-alternatives --install '/usr/bin/meowork' 'meowork' '/opt/Meowork/meowork' 100 || ln -sf '/opt/Meowork/meowork' '/usr/bin/meowork'
else
    ln -sf '/opt/Meowork/meowork' '/usr/bin/meowork'
fi

# Root-owned setuid sandbox helper — so the app starts without --no-sandbox.
chmod 4755 '/opt/Meowork/chrome-sandbox' || true

if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
fi
if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi
