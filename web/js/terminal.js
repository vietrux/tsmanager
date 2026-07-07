// A web terminal (xterm.js) bridged over a WebSocket to an ssh/local PTY.
// `Terminal` and `FitAddon` come from the vendored classic scripts loaded in
// index.html before this module.
import { addTab } from "./tabs.js";

const TERM_FONT_SIZE = 15; // bump this if the terminal text is too small
const TERM_FONT_FAMILY =
  '"JetBrains Mono", "Fira Code", "Cascadia Code", Menlo, Consolas, monospace';

// Terminal themes mirror the app's light/dark toggle. Dark keeps xterm's
// default ANSI palette (tuned for dark backgrounds); light gets an explicit,
// readable palette so server output (ls, git, …) stays legible on #fafafa.
const TERM_THEMES = {
  dark: {
    background: "#0a0a0a",
    foreground: "#ffffff",
    cursor: "#ff8800",
    cursorAccent: "#0a0a0a",
    selectionBackground: "rgba(255,136,0,0.28)",
  },
  light: {
    background: "#fafafa",
    foreground: "#1f2328",
    cursor: "#e56f00",
    cursorAccent: "#fafafa",
    selectionBackground: "rgba(229,111,0,0.22)",
    black: "#24292e",
    red: "#cf222e",
    green: "#116329",
    yellow: "#7d4e00",
    blue: "#0969da",
    magenta: "#8250df",
    cyan: "#1b7c83",
    white: "#6e7781",
    brightBlack: "#57606a",
    brightRed: "#a40e26",
    brightGreen: "#1a7f37",
    brightYellow: "#633c01",
    brightBlue: "#218bff",
    brightMagenta: "#a475f9",
    brightCyan: "#3192aa",
    brightWhite: "#24292f",
  },
};

const termTheme = () =>
  document.documentElement.classList.contains("dark")
    ? TERM_THEMES.dark
    : TERM_THEMES.light;

// Re-theme every open terminal when the app theme toggles (the toggle flips the
// `dark` class on <html>).
new MutationObserver(() => {
  const theme = termTheme();
  for (const w of document.querySelectorAll("#terms .pane.term"))
    if (w._term) w._term.options.theme = theme;
}).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["class"],
});

export function openTerminal(server, { mode, session, title }) {
  const key =
    mode === "local"
      ? "local"
      : mode === "console"
        ? `console:${server.id}`
        : `${mode}:${server.id}:${session || ""}`;
  addTab(
    title,
    "pane term",
    (wrap) => {
      const term = new Terminal({
        cursorBlink: true,
        fontSize: TERM_FONT_SIZE,
        fontFamily: TERM_FONT_FAMILY,
        theme: termTheme(),
      });
      const fit = new FitAddon.FitAddon();
      term.loadAddon(fit);
      term.open(wrap);
      wrap._term = term;
      wrap._fit = fit;
      fit.fit();

      // Copy: xterm has no keyboard copy of its own — it forwards every key to
      // the PTY (so Ctrl+C stays SIGINT) — and Electron nulls its menu (dropping
      // the native copy role). So bind Ctrl/Cmd+Shift+C to copy the selection;
      // return false to stop xterm sending the key on to the shell.
      // Paste is intentionally NOT handled here: xterm already pastes on the DOM
      // `paste` event, which Chromium fires for both Ctrl+V and Ctrl+Shift+V, so
      // a term.paste() of our own would paste twice.
      term.attachCustomKeyEventHandler((e) => {
        if (e.type !== "keydown") return true;
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.shiftKey && (e.key === "C" || e.key === "c")) {
          const sel = term.getSelection();
          if (sel) navigator.clipboard?.writeText(sel);
          return false;
        }
        return true;
      });

      const enc = new TextEncoder();
      const params = new URLSearchParams({
        mode,
        cols: term.cols,
        rows: term.rows,
      });
      if (server) params.set("server", server.id);
      if (session) params.set("session", session);

      let ws = null;
      let closedByCleanup = false;
      const statusText = document.createElement("span");
      const reconnect = document.createElement("button");
      reconnect.className = "ghost mini";
      reconnect.textContent = "Reconnect";
      const status = document.createElement("div");
      status.className = "term-status";
      status.append(statusText, reconnect);
      wrap.append(status);

      const setStatus = (text, show = true) => {
        statusText.textContent = text;
        status.classList.toggle("show", show);
      };
      const sendResize = () => {
        if (ws?.readyState === WebSocket.OPEN)
          ws.send(JSON.stringify({ t: "r", cols: term.cols, rows: term.rows }));
      };
      const connect = () => {
        try { ws?.close(); } catch { /* ignore */ }
        setStatus("connecting...");
        const scheme = location.protocol === "https:" ? "wss" : "ws";
        ws = new WebSocket(`${scheme}://${location.host}/ws?${params}`);
        ws.binaryType = "arraybuffer";
        ws.onopen = () => {
          fit.fit();
          sendResize();
          setStatus("", false);
        };
        ws.onmessage = (ev) =>
          term.write(
            typeof ev.data === "string" ? ev.data : new Uint8Array(ev.data),
          );
        ws.onerror = () => setStatus("connection error");
        ws.onclose = () => {
          if (!closedByCleanup) {
            term.write("\r\n\x1b[90m[disconnected]\x1b[0m\r\n");
            setStatus("disconnected");
          }
        };
      };
      reconnect.onclick = connect;
      connect();

      const dataSub = term.onData((d) => {
        if (ws?.readyState === WebSocket.OPEN) ws.send(enc.encode(d));
      });
      const resizeSub = term.onResize(sendResize);

      const onWinResize = () => {
        if (wrap.classList.contains("active")) fit.fit();
      };
      window.addEventListener("resize", onWinResize);

      return () => {
        closedByCleanup = true;
        window.removeEventListener("resize", onWinResize);
        try {
          dataSub.dispose();
          resizeSub.dispose();
        } catch {
          /* ignore */
        }
        try {
          ws?.close();
        } catch {
          /* ignore */
        }
        try {
          term.dispose();
        } catch {
          /* ignore */
        }
      };
    },
    key,
  );
}
