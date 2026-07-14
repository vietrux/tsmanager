# Meowork

Agentless SSH server manager. One encrypted vault of servers, one multiplexed SSH connection per server, and a GUI for the things you normally juggle in a terminal: shells, tmux, docker, processes, ports, tunnels and files.

**Pure SSH — no agent installed on servers.** Target servers: Linux.

## Run

```sh
npm install
npm run dev       # dev with HMR
npm run build     # production build to out/
```

## Build & install (Linux .deb)

```sh
./build.sh            # build dist/meowork_<ver>_amd64.deb
./build.sh --install  # build, remove the old "tsmanager" package, install ours
```

`--install` needs sudo. It removes the previously installed `tsmanager` package
(which also owned `/usr/bin/meowork` + `meowork.desktop`) to avoid a dpkg file
conflict, installs to `/opt/Meowork/`, sets `chrome-sandbox` setuid-root (so the
app runs sandboxed — no `--no-sandbox` needed), and refreshes menu caches.
Launch with `meowork` or from the app launcher. Config/vault live in
`~/.config/meowork/` (shared with `npm run dev`).

## Status / roadmap

- [x] **Phase 1** — encrypted vault (scrypt + AES-256-GCM), SSH connect (password / key / agent) with OpenSSH-style `ProxyCommand` (`%h %p %r`), terminal tabs (xterm.js), tmux list / attach / create
- [x] **Phase 2** — port map (`ss -tulpnH`) per server, built-in SOCKS5 proxy (CONNECT, no deps) tunneled over the ssh2 connection; SOCKS address is copyable for use in any external browser. Or **open a browser through it**: pick from the Chromium-family browsers detected on your machine (`google-chrome`, `chromium`, `brave`, `edge`, `vivaldi`, `opera`) and launch it in a fresh, isolated profile pointed at the proxy (`--proxy-server` + `--proxy-bypass-list=<-loopback>`, so `127.0.0.1:<port>` resolves on the *remote* host). Each listening TCP port has an `open ↗` that jumps straight to it.
- [x] **Phase 3** — file manager over SFTP: browse, edit text files (Ctrl+S save, binary/size-capped detection), download anywhere; image/PDF/video/audio viewers stream through a custom `mfs://` protocol with HTTP Range support (video seeking works)
- [x] **Phase 4** — Docker control: Engine API spoken over the forwarded `/var/run/docker.sock` (streamlocal channel) — list with state/health/ports, start/stop/restart, remove (with confirm); logs and container shells open as terminal tabs (`docker logs -f`, `docker exec -it`); published TCP ports open in the proxied browser
- [x] **Phase 5** — process managers: pm2 (`pm2 jlist` — status, cpu/mem, restarts, uptime; start/stop/restart/delete, logs) + systemd (system & user scopes, JSON with plain-text fallback; start/stop/restart, journalctl logs, filter box)

## Settings

⚙ in the sidebar header opens Settings:

- **Appearance** — app theme (light/dark), terminal theme (light/dark, independent),
  terminal font family (picked from fonts installed on this machine via `fc-list`),
  terminal font size, UI font size (scales the whole interface), and a fullscreen toggle.
  Preferences persist in `localStorage` (`meowork.settings`) and apply live.
- **Servers** — add / edit / remove servers in one place (same as the sidebar `+`/✎/🗑).

## Split view

The workspace can show up to 4 tabs at once (⊞ split in the tab bar): 1 full,
2 columns, 3 = two top + one wide bottom, 4 = 2×2. Click a pane to focus it
(accent outline), click a tab to show it there; a tab already on screen gets
focused instead of duplicated. ⊟ closes a pane — the tab itself stays open.
Tab contents stay mounted across layout changes, so terminals keep scrollback.
Drag the gutters between panes to resize them; drag the divider between the
sidebar and workspace to resize the sidebar (width persisted).

## SSH config integration

The Host field accepts a `~/.ssh/config` alias (autocompleted). HostName, User, Port,
IdentityFile, ProxyCommand and supported options resolve from the config at connect
time — precedence: explicit form fields > extra options > ssh config > defaults.
Auth "auto" tries config IdentityFile, then default keys, then the SSH agent.
Extra options accepted (OpenSSH names): ServerAliveInterval, ConnectTimeout,
Compression, Ciphers, MACs, KexAlgorithms, HostKeyAlgorithms, IdentityAgent.
Unsupported options show a ⚠ warning after connecting instead of being silently dropped.
Parser supports Host wildcards/negation, Include (with globs), first-obtained-wins;
Match blocks are skipped.

## Architecture

```
src/
  shared/    types + the window.api contract (MeoworkApi)
  main/      Electron main process
    vault.ts        encrypted server store; master password -> scrypt -> AES-256-GCM
    connections.ts  one ssh2 Client per server; terminals/execs are channels on it.
                    ProxyCommand is spawned as a child process and handed to ssh2
                    as the transport (Duplex over the child's stdio)
    sshconfig.ts    ~/.ssh/config parser (Host patterns, Include, negation)
    tmux.ts         tmux queries over exec channels
    ports.ts        `ss -tulpnH` parsing
    socks.ts        minimal SOCKS5 server; each connection becomes a
                    forwardOut channel on the server's ssh2 connection
    docker.ts       Docker Engine API over the forwarded unix socket
    procs.ts        pm2 (jlist) + systemctl/journalctl (system & user scopes)
    files.ts        SFTP ops (list/read/write/download) + the mfs:// protocol:
                    mfs://<serverId>/<path> streams remote files with Range
                    support for media seeking and the built-in PDF viewer
    ipc.ts          ipcMain handlers + event forwarding to the renderer
  preload/   contextBridge -> window.api (typed, credentials never cross)
  renderer/  React + zustand + tailwind + motion + xterm.js
```

Security notes:

- Vault file (`vault.bin` in userData) is AES-256-GCM; wrong password = auth-tag failure, no separate hash stored.
- The renderer never sees credentials — `servers:list` strips `auth` down to its type.
- `contextIsolation` on, `nodeIntegration` off, CSP set.
