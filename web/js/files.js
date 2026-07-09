import { el } from "./dom.js";
import { toast } from "./ui.js";

const api = async (path) => {
  const res = await fetch(path);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
};

const fmtBytes = (n) => {
  if (n == null || !Number.isFinite(n)) return "-";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(n >= 10 || i === 0 ? 0 : 1) + u[i];
};

const encPath = (path) => encodeURIComponent(path || "");

const rowStyle = (depth) =>
  `display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;` +
  `padding:4px 6px 4px ${8 + depth * 18}px;border-bottom:1px solid var(--stroke);`;

const buttonStyle = "height:22px;padding:0 7px;font-size:11px";

function download(server, path) {
  const a = document.createElement("a");
  a.href = `/api/servers/${server.id}/files/download?path=${encPath(path)}`;
  a.download = "";
  document.body.append(a);
  a.click();
  a.remove();
}

function metaLine(item) {
  const bits = [];
  if (item.type) bits.push(item.type);
  if (item.type !== "dir") bits.push(fmtBytes(item.size));
  if (item.mtime) bits.push(new Date(item.mtime * 1000).toLocaleString());
  return bits.join(" · ");
}

export function renderFiles(body, server) {
  body.textContent = "";

  const state = new Map();
  let rootPath = "";
  let currentRoot = null;

  const pathInput = el("input", { placeholder: "path, blank = home" });
  pathInput.style.cssText = "flex:1;min-width:220px";

  const goBtn = el("button", { className: "ghost", textContent: "Open" });
  const upBtn = el("button", { className: "ghost", textContent: "Up" });
  const homeBtn = el("button", { className: "ghost", textContent: "Home" });
  const refreshBtn = el("button", { className: "ghost", textContent: "Refresh" });

  const tree = el("div");
  tree.style.cssText = "border:1px solid var(--stroke);background:var(--bg-1);min-height:420px;overflow:auto";
  const preview = el("div");
  preview.style.cssText = "border:1px solid var(--stroke);background:var(--bg-1);min-height:420px;overflow:auto;padding:12px";

  const layout = el("div", {}, tree, preview);
  layout.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px;align-items:start";

  const toolbar = el("div", {}, pathInput, goBtn, upBtn, homeBtn, refreshBtn);
  toolbar.style.cssText = "display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap";
  body.append(toolbar, layout);

  async function loadDir(path, { force = false } = {}) {
    if (!force && state.has(path)) return state.get(path);
    const data = await api(`/api/servers/${server.id}/files?path=${encPath(path)}`);
    const node = { open: true, loaded: true, path: data.path, parent: data.parent, entries: data.entries };
    state.set(data.path, node);
    if (path !== data.path) state.set(path, node);
    return node;
  }

  function setPreview(content) {
    preview.textContent = "";
    preview.append(content);
  }

  function showIdle() {
    setPreview(el("div", { className: "sub", textContent: "Select a text file or image to preview. Use download for files or folders." }));
  }

  async function previewFile(item) {
    setPreview(el("div", { className: "sub", textContent: "loading..." }));
    try {
      const data = await api(`/api/servers/${server.id}/files/view?path=${encPath(item.path)}`);
      const head = el("div", {},
        el("div", { className: "name", textContent: data.name || item.name }),
        el("div", { className: "sub", textContent: `${data.mime || ""} · ${fmtBytes(data.size)}` }));
      head.style.marginBottom = "12px";
      const dl = el("button", { className: "ghost mini", textContent: "Download" });
      dl.style.cssText = buttonStyle;
      dl.onclick = () => download(server, item.path);

      if (data.type === "text") {
        const pre = el("pre", { textContent: data.text });
        pre.style.cssText = "white-space:pre-wrap;word-break:break-word;margin:12px 0 0;font:13px/1.5 var(--font-mono);";
        setPreview(el("div", {}, head, dl, pre));
      } else if (data.type === "image") {
        const img = el("img", { src: data.dataUrl, alt: data.name || item.name });
        img.style.cssText = "display:block;max-width:100%;height:auto;margin-top:12px;border:1px solid var(--stroke)";
        setPreview(el("div", {}, head, dl, img));
      } else if (data.type === "too_large") {
        setPreview(el("div", {}, head, dl, el("div", { className: "sub", textContent: `Preview skipped because it is larger than ${fmtBytes(data.limit)}.` })));
      } else {
        setPreview(el("div", {}, head, dl, el("div", { className: "sub", textContent: "No inline preview for this file type." })));
      }
    } catch (e) {
      setPreview(el("div", { className: "sub", textContent: e.message }));
    }
  }

  function renderEntry(item, depth) {
    const left = el("div");
    left.style.cssText = "min-width:0;cursor:pointer";
    const icon = item.type === "dir" ? (state.get(item.path)?.open ? "▾ " : "▸ ") : item.type === "link" ? "↪ " : "· ";
    left.append(
      el("div", { className: "name", textContent: icon + item.name }),
      el("div", { className: "sub", textContent: metaLine(item) }),
    );

    const dl = el("button", { className: "ghost mini", textContent: "↓", title: "Download" });
    dl.style.cssText = buttonStyle;
    dl.onclick = (e) => { e.stopPropagation(); download(server, item.path); };

    const row = el("div", {}, left, dl);
    row.style.cssText = rowStyle(depth);
    row.onclick = async () => {
      if (item.type === "dir") {
        const node = state.get(item.path);
        if (node?.loaded) node.open = !node.open;
        else await loadDir(item.path);
        paint();
      } else {
        previewFile(item);
      }
    };
    return row;
  }

  function renderNode(node, depth = 0) {
    const frag = document.createDocumentFragment();
    for (const item of node.entries) {
      frag.append(renderEntry(item, depth));
      const child = state.get(item.path);
      if (item.type === "dir" && child?.open) frag.append(renderNode(child, depth + 1));
    }
    return frag;
  }

  function paint() {
    tree.textContent = "";
    if (!currentRoot) {
      tree.append(el("div", { className: "sub", textContent: "loading..." }));
      return;
    }
    const title = el("div", {},
      el("div", { className: "name", textContent: currentRoot.path }),
      el("div", { className: "sub", textContent: `${currentRoot.entries.length} item(s)` }));
    title.style.cssText = "padding:8px 10px;border-bottom:1px solid var(--stroke);background:var(--bg)";
    tree.append(title);
    if (!currentRoot.entries.length) tree.append(el("div", { className: "sub", textContent: "empty" }));
    else tree.append(renderNode(currentRoot));
  }

  async function openRoot(path, opts) {
    tree.textContent = "loading...";
    try {
      currentRoot = await loadDir(path, opts);
      rootPath = currentRoot.path;
      pathInput.value = rootPath;
      paint();
      showIdle();
    } catch (e) {
      tree.textContent = "";
      tree.append(el("div", { className: "sub", textContent: e.message }));
      toast(e.message, { type: "error" });
    }
  }

  goBtn.onclick = () => openRoot(pathInput.value.trim(), { force: true });
  refreshBtn.onclick = () => openRoot(rootPath, { force: true });
  homeBtn.onclick = () => openRoot("", { force: true });
  upBtn.onclick = () => {
    const parent = currentRoot?.parent;
    if (parent) openRoot(parent, { force: true });
  };
  pathInput.addEventListener("keydown", (e) => { if (e.key === "Enter") openRoot(pathInput.value.trim(), { force: true }); });

  showIdle();
  openRoot("");
}
