// Server dashboard: one tab per server with OVERVIEW / DOCKER / PORTS /
// PROCESSES / SCREEN sections — "everything running in the background" in
// tables, with actions. Logs/attach open real terminal tabs (terminal.js).
import { el } from "./dom.js";
import { addTab } from "./tabs.js";
import { openTerminal } from "./terminal.js";
import { renderFiles } from "./files.js";
import { confirmAction, toast } from "./ui.js";

const api = async (path, opts = {}) => {
  const res = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...opts,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
};

const fmtBytes = (n) => {
  if (n == null || !Number.isFinite(n)) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(n >= 10 || i === 0 ? 0 : 1) + u[i];
};

const badge = (text, cls) => {
  const b = el("span", { className: `badge ${cls}`, textContent: text });
  return b;
};

const mini = (text, onclick, danger) => {
  const b = el("button", { className: "ghost mini", textContent: text });
  if (danger) b.classList.add("danger");
  b.onclick = async () => {
    b.disabled = true;
    try { await onclick(); } catch (e) { toast(e.message, { type: "error" }); }
    b.disabled = false;
  };
  return b;
};

function table(headers, rows) {
  const t = el("table", { className: "tbl" });
  const tr = el("tr");
  for (const h of headers) tr.append(el("th", { textContent: h }));
  t.append(tr);
  for (const cells of rows) {
    const row = el("tr");
    for (const c of cells) {
      const td = el("td");
      if (c instanceof Node) td.append(c);
      else td.textContent = c == null ? "—" : c;
      row.append(td);
    }
    t.append(row);
  }
  return t;
}

const note = (text) => el("div", { className: "sub", textContent: text });

export function openServerDash(s) {
  addTab(
    `⊞ ${s.name}`,
    "pane view",
    (wrap) => {
      const body = el("div");
      const tabsRow = el("div", { className: "dash-tabs" });
      const sections = {
        overview: renderOverview,
        docker: renderDocker,
        ports: renderPorts,
        processes: renderProcesses,
        screen: renderScreen,
        files: renderFiles,
      };
      let current = "overview";

      const show = (name) => {
        current = name;
        for (const t of tabsRow.children)
          t.classList.toggle("active", t.dataset.s === name);
        body.textContent = "loading…";
        Promise.resolve(sections[name](body, s)).catch((e) => { body.textContent = "error: " + e.message; });
      };
      for (const name of Object.keys(sections)) {
        const t = el("div", { className: "dash-tab", textContent: name });
        t.dataset.s = name;
        t.onclick = () => show(name);
        tabsRow.append(t);
      }

      const refresh = el("button", { className: "ghost", textContent: "⟳ refresh" });
      refresh.onclick = () => show(current);
      const head = el("div", {},
        el("div", {},
          el("h2", { textContent: `[ ${s.name} ]` }),
          el("div", { className: "sub", textContent: `${s.user ? s.user + "@" : ""}${s.host}` })),
        refresh);
      head.style.cssText = "display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:12px";

      wrap.append(head, tabsRow, body);
      show("overview");
    },
    `dash:${s.id}`,
  );
}

// ------------------------------------------------------------- overview ----
async function renderOverview(body, s) {
  const o = await api(`/api/servers/${s.id}/overview`);
  body.textContent = "";
  if (o.error) { body.append(note(o.error)); return; }
  const card = (k, v) =>
    el("div", { className: "card" },
      el("div", { className: "k", textContent: k }),
      el("div", { className: "v", textContent: v || "—" }));
  const memV = o.mem ? `${fmtBytes(o.mem.total - o.mem.available)} / ${fmtBytes(o.mem.total)}` : "—";
  const diskV = o.disk ? `${fmtBytes(o.disk.total - o.disk.available)} / ${fmtBytes(o.disk.total)}` : "—";
  body.append(el("div", { className: "cards" },
    card("host", o.host), card("os", o.os), card("uptime", (o.uptime || "").replace(/^up /, "")),
    card("load", o.load), card("memory", memV), card("disk /", diskV)));
}

// --------------------------------------------------------------- docker ----
async function renderDocker(body, s) {
  const d = await api(`/api/servers/${s.id}/docker`);
  body.textContent = "";
  if (!d.available) { body.append(note(d.reason)); return; }
  if (!d.containers.length) { body.append(note("no containers")); return; }

  const statCells = new Map(); // container name -> {cpu, mem} tds
  const act = async (cid, action) => {
    if (action !== "start" && !(await confirmAction(`docker ${action} ${cid}?`, { danger: true }))) return;
    await api(`/api/servers/${s.id}/docker/${cid}/${action}`, { method: "POST" });
    await renderDocker(body, s);
  };
  const rows = d.containers.map((c) => {
    const running = c.state === "running";
    const cpu = el("span", { textContent: "…" });
    const mem = el("span", { textContent: "…" });
    if (running) statCells.set(c.name, { cpu, mem });
    else { cpu.textContent = "—"; mem.textContent = "—"; }
    const actions = el("div", { className: "act" });
    if (running)
      actions.append(mini("shell", () => openTerminal(s, { mode: "docker-exec", session: c.name, title: `${c.name}·sh` })));
    actions.append(
      mini("logs", () => openTerminal(s, { mode: "docker-logs", session: c.name, title: `${c.name}·logs` })),
      running
        ? mini("restart", () => act(c.name, "restart"), true)
        : mini("start", () => act(c.name, "start")),
      running
        ? mini("stop", () => act(c.name, "stop"), true)
        : mini("rm", () => act(c.name, "rm"), true));
    return [
      badge(c.state, running ? "ok" : "mut"),
      el("span", { className: "name", textContent: c.name }),
      c.image, c.status, c.ports || "—", cpu, mem, actions,
    ];
  });
  body.append(table(["state", "name", "image", "status", "ports", "cpu", "mem", ""], rows));

  // Fill cpu/mem in the background — docker stats takes a couple of seconds.
  api(`/api/servers/${s.id}/docker/stats`).then(({ stats }) => {
    for (const st of stats) {
      const cell = statCells.get(st.name);
      if (cell) { cell.cpu.textContent = st.cpu; cell.mem.textContent = st.mem; }
    }
    for (const cell of statCells.values())
      if (cell.cpu.textContent === "…") { cell.cpu.textContent = "—"; cell.mem.textContent = "—"; }
  }).catch(() => {});
}

// ---------------------------------------------------------------- ports ----
async function renderPorts(body, s) {
  const d = await api(`/api/servers/${s.id}/ports`);
  body.textContent = "";
  if (!d.available) { body.append(note(d.reason)); return; }
  if (!d.ports.length) { body.append(note("nothing listening")); return; }

  const rows = d.ports.map((p) => {
    const actions = el("div", { className: "act" });
    if (p.forwardedTo) {
      const a = el("a", {
        href: `http://127.0.0.1:${p.forwardedTo}`, target: "_blank",
        rel: "noopener noreferrer", textContent: `:${p.forwardedTo} ↗`,
      });
      a.style.color = "var(--accent-main-highlight)";
      actions.append(a, mini("unforward", async () => {
        await api(`/api/servers/${s.id}/ports/${p.port}/forward`, { method: "DELETE" });
        await renderPorts(body, s);
      }));
    } else if (!s.local && /^tcp/.test(p.proto)) {
      actions.append(mini("→ local", async () => {
        await api(`/api/servers/${s.id}/ports/${p.port}/forward`, { method: "POST" });
        await renderPorts(body, s);
      }));
    }
    if (p.pid) {
      actions.append(mini("kill", async () => {
        if (!(await confirmAction(`kill ${p.process || "pid " + p.pid} (${p.pid})?`, { danger: true }))) return;
        await api(`/api/servers/${s.id}/kill`, { method: "POST", body: JSON.stringify({ pid: p.pid }) });
        await renderPorts(body, s);
      }, true));
    }
    return [
      el("span", { className: "name", textContent: String(p.port) }),
      p.proto, p.addr, p.process || "—", p.pid || "—", actions,
    ];
  });
  body.append(table(["port", "proto", "address", "process", "pid", ""], rows));
  if (!s.local)
    body.append(note("→ local forwards a server port to 127.0.0.1 here over the shared ssh connection (great for services bound to the server's localhost)."));
}

// ------------------------------------------------------------ processes ----
async function renderProcesses(body, s) {
  const d = await api(`/api/servers/${s.id}/processes`);
  body.textContent = "";

  const h = (text) => {
    const x = el("h4", { textContent: text });
    x.style.margin = "16px 0 8px";
    return x;
  };

  body.append(h("[ pm2 ]"));
  if (!d.pm2) body.append(note("pm2 not found on this server"));
  else if (!d.pm2.length) body.append(note("no pm2 apps"));
  else {
    const act = async (name, action) => {
      if (action !== "start" && !(await confirmAction(`pm2 ${action} ${name}?`, { danger: true }))) return;
      await api(`/api/servers/${s.id}/pm2/${name}/${action}`, { method: "POST" });
      await renderProcesses(body, s);
    };
    const rows = d.pm2.map((p) => {
      const online = p.status === "online";
      const up = online && p.uptime ? fmtDuration(Date.now() - p.uptime) : "—";
      return [
        badge(p.status || "?", online ? "ok" : "err"),
        el("span", { className: "name", textContent: p.name }),
        p.cpu != null ? p.cpu + "%" : "—",
        p.memory != null ? fmtBytes(p.memory) : "—",
        String(p.restarts ?? "—"), up,
        el("div", { className: "act" },
          mini("logs", () => openTerminal(s, { mode: "pm2-logs", session: p.name, title: `${p.name}·pm2` })),
          mini("restart", () => act(p.name, "restart"), true),
          online ? mini("stop", () => act(p.name, "stop"), true) : mini("start", () => act(p.name, "start"))),
      ];
    });
    body.append(table(["status", "name", "cpu", "mem", "↺", "uptime", ""], rows));
  }

  body.append(h("[ top processes ]"));
  const rows = d.processes.map((p) => [
    String(p.pid), p.user, p.cpu + "%", p.mem + "%", p.time,
    el("span", { className: "sub", textContent: p.cmd }),
    el("div", { className: "act" }, mini("kill", async () => {
      if (!(await confirmAction(`kill pid ${p.pid}?`, { danger: true }))) return;
      await api(`/api/servers/${s.id}/kill`, { method: "POST", body: JSON.stringify({ pid: p.pid }) });
      await renderProcesses(body, s);
    }, true)),
  ]);
  body.append(table(["pid", "user", "cpu", "mem", "time", "command", ""], rows));
}

const fmtDuration = (ms) => {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return sec + "s";
  if (sec < 3600) return Math.floor(sec / 60) + "m";
  if (sec < 86400) return Math.floor(sec / 3600) + "h " + Math.floor((sec % 3600) / 60) + "m";
  return Math.floor(sec / 86400) + "d " + Math.floor((sec % 86400) / 3600) + "h";
};

// --------------------------------------------------------------- screen ----
async function renderScreen(body, s) {
  const d = await api(`/api/servers/${s.id}/screens`);
  body.textContent = "";
  if (!d.available) { body.append(note(d.reason)); return; }

  if (!d.sessions.length) body.append(note("no screen sessions"));
  else {
    const rows = d.sessions.map((sc) => [
      badge(sc.attached ? "attached" : "detached", sc.attached ? "ok" : "mut"),
      el("span", { className: "name", textContent: sc.name }),
      String(sc.pid),
      el("div", { className: "act" },
        mini("attach", () => openTerminal(s, { mode: "screen", session: sc.name, title: `${s.name}:${sc.name}` })),
        mini("kill", async () => {
          if (!(await confirmAction(`kill screen session "${sc.name}"?`, { danger: true }))) return;
          await api(`/api/servers/${s.id}/screens/kill`, {
            method: "POST", body: JSON.stringify({ pid: sc.pid, name: sc.name }),
          });
          await renderScreen(body, s);
        }, true)),
    ]);
    body.append(table(["status", "name", "pid", ""], rows));
  }

  const name = el("input", { placeholder: "new session name" });
  const btn = el("button", { className: "ghost", textContent: "+ new screen" });
  btn.onclick = () => {
    const v = name.value.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(v)) return toast("letters, digits, . _ - only", { type: "error" });
    openTerminal(s, { mode: "screen-new", session: v, title: `${s.name}:${v}` });
  };
  const row = el("div", { className: "row-inline" }, name, btn);
  row.style.maxWidth = "360px";
  body.append(row);
}
