// The left sidebar: the server list, each server's expandable panel (console /
// tmux / browser / connection) and the persistent-connection status dot.
import { $, el } from "./dom.js";
import { openTerminal } from "./terminal.js";
import { openServerDash } from "./server-dash.js";
import { toast } from "./ui.js";

export async function loadServers() {
  const box = $("#servers");
  box.textContent = "loading…";
  let servers = [];
  try {
    servers = await fetch("/api/servers").then((r) => r.json());
  } catch (e) {
    box.textContent = "";
    box.append(el("div", { className: "panel", textContent: e.message }));
    return;
  }
  box.textContent = "";
  box.append(renderLocal());
  if (!servers.length) {
    box.append(
      el("div", {
        className: "panel",
        textContent: "No servers. Use + to add one.",
      }),
    );
    return;
  }
  for (const s of servers) box.append(renderServer(s));
}

// The machine running tsmanager — same dashboard/tmux/console as any server,
// but its commands run locally (no SSH). See __local__ in server/index.js.
const LOCAL = { id: "__local__", name: "Local machine", host: "localhost", local: true };
function renderLocal() {
  return renderServer(LOCAL);
}

function renderServer(s) {
  const panel = el("div", { className: "panel" });
  panel.style.display = "none";

  const caret = el("span", { className: "caret", textContent: "▶" });
  const nameRow = el("div", { className: "name" }, caret);
  if (!s.local) {
    const dot = el("span", { className: "conn", textContent: "○", title: "not connected" });
    s._dot = dot;
    nameRow.append(dot);
  }
  nameRow.append(s.name);
  const row = el(
    "div",
    { className: "row" },
    nameRow,
    el("div", {
      className: "sub",
      textContent: s.local ? "this computer" : `${s.user ? s.user + "@" : ""}${s.host}`,
    }),
  );

  let loaded = false;
  row.onclick = () => {
    const open = panel.style.display === "none";
    panel.style.display = open ? "block" : "none";
    caret.textContent = open ? "▼" : "▶";
    // Collapsing only hides the panel — it never drops the connection or tabs.
    if (open) {
      // Establish the shared connection FIRST so the tmux list (built below)
      // waits for the master instead of racing `connect` to create the
      // ControlMaster socket ("ControlSocket … already exists, disabling
      // multiplexing"). connectServer sets s._connReady synchronously.
      if (!s.local) connectServer(s); // keep the shared connection alive while expanded
      if (!loaded) {
        loaded = true;
        buildPanel(panel, s);
      }
    }
  };
  return el("div", { className: "server" }, row, panel);
}

// Establish (or re-verify) the persistent shared SSH connection for a server.
async function connectServer(s) {
  const dot = s._dot;
  if (dot.dataset.state === "connecting") return;
  dot.dataset.state = "connecting";
  dot.textContent = "◌";
  dot.title = "connecting…";
  dot.style.color = "#ff8800";
  // Cache the in-flight connect (set synchronously) so dependent calls like the
  // tmux list can await the master rather than race it into existence.
  const ready = fetch(`/api/servers/${s.id}/connect`, {
    method: "POST",
  }).then((x) => x.json());
  s._connReady = ready;
  try {
    const r = await ready;
    if (r.connected) {
      dot.dataset.state = "connected";
      dot.textContent = "●";
      dot.style.color = "#00d992";
      dot.title = "connected (persistent)";
    } else {
      dot.dataset.state = "";
      dot.textContent = "○";
      dot.style.color = "#f54545";
      dot.title = r.error || "not connected";
    }
  } catch (e) {
    dot.dataset.state = "";
    dot.textContent = "○";
    dot.style.color = "#f54545";
    dot.title = e.message;
  }
}

async function disconnectServer(s) {
  await fetch(`/api/servers/${s.id}/disconnect`, { method: "POST" }).catch(
    () => {},
  );
  const dot = s._dot;
  dot.dataset.state = "";
  dot.textContent = "○";
  dot.style.color = "";
  dot.title = "not connected";
}

function buildPanel(panel, s) {
  panel.textContent = "";

  // Manager — docker / ports / processes / screen dashboard for this server.
  panel.append(el("div", { className: "label", textContent: "Manage" }));
  const dashBtn = el("button", { textContent: "⊞ Server manager" });
  dashBtn.onclick = () => openServerDash(s);
  panel.append(dashBtn);

  // Console
  panel.append(el("div", { className: "label", textContent: "Console" }));
  const consoleBtn = el("button", { textContent: "Open console" });
  consoleBtn.onclick = () =>
    openTerminal(s, { mode: "console", title: s.name });
  panel.append(consoleBtn);

  // tmux
  panel.append(el("div", { className: "label", textContent: "tmux sessions" }));
  const list = el("div", { textContent: "loading…" });
  panel.append(list);
  refreshTmux(list, s);

  const newName = el("input", { placeholder: "new session name" });
  const newBtn = el("button", { className: "ghost", textContent: "+ new" });
  newBtn.onclick = () => {
    const name = newName.value.trim();
    if (name)
      openTerminal(s, {
        mode: "tmux",
        session: name,
        title: `${s.name}:${name}`,
      });
  };
  panel.append(el("div", { className: "row-inline" }, newName, newBtn));

  // Browser and Connection are SSH-only — the local machine has neither.
  if (s.local) return;

  // Browser — opens a real browser you drive; routed as if from this server.
  panel.append(el("div", { className: "label", textContent: "Browser" }));
  const goBtn = el("button", { textContent: "Launch browser" });
  goBtn.onclick = async () => {
    goBtn.disabled = true;
    goBtn.textContent = "starting…";
    try {
      const res = await fetch(`/api/servers/${s.id}/browser`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }).then((r) => r.json());
      if (res.error) toast("Browser error: " + res.error, { type: "error" });
      else goBtn.textContent = `SOCKS :${res.socksPort} ✓`;
    } catch (e) {
      toast(e.message, { type: "error" });
    } finally {
      goBtn.disabled = false;
      setTimeout(() => (goBtn.textContent = "Launch browser"), 2500);
    }
  };
  panel.append(goBtn);

  // Connection — collapsing keeps it alive; use this to actually close it.
  panel.append(el("div", { className: "label", textContent: "Connection" }));
  const discBtn = el("button", {
    className: "ghost",
    textContent: "Disconnect",
    title:
      "Close the persistent connection (also ends its consoles/attached sessions)",
  });
  discBtn.onclick = () => disconnectServer(s);
  panel.append(discBtn);
}

async function refreshTmux(list, s) {
  list.textContent = "loading…";
  try {
    // Wait for the shared master to come up first (if a connect is in flight),
    // so this reuses it instead of racing to create the ControlMaster socket.
    if (s._connReady) await s._connReady.catch(() => {});
    const { sessions, warning } = await fetch(`/api/servers/${s.id}/tmux`).then(
      (r) => r.json(),
    );
    list.textContent = "";
    if (warning) {
      list.append(el("div", { className: "sub", textContent: warning }));
    }
    if (!sessions.length && !warning)
      list.append(el("div", { className: "sub", textContent: "none yet" }));
    for (const ses of sessions) {
      const item = el(
        "div",
        { className: "sess" },
        el("span", {
          className: "dot",
          textContent: ses.attached ? "● " : "○ ",
        }),
        `${ses.name}  (${ses.windows}w)`,
      );
      item.onclick = () =>
        openTerminal(s, {
          mode: "tmux",
          session: ses.name,
          title: `${s.name}:${ses.name}`,
        });
      list.append(item);
    }
  } catch (e) {
    list.textContent = "error: " + e.message;
  }
}
