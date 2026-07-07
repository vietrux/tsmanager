// Plugins: the sidebar list of enabled plugins, their mounted views, and the
// ⚙ manager to enable/disable them at runtime.
import { $, el } from "./dom.js";
import { addTab, closeTab, openViews } from "./tabs.js";
import { toast } from "./ui.js";

const pluginsBox = $("#plugins");

export async function loadPlugins() {
  let plugins = [];
  try {
    plugins = await fetch("/api/plugins").then((r) => r.json());
  } catch {
    return;
  }
  pluginsBox.innerHTML = "";
  const enabled = plugins.filter((p) => p.enabled && p.hasFrontend);
  if (!enabled.length) {
    pluginsBox.append(
      el("div", { className: "sub", textContent: "none enabled — click ⚙" }),
    );
  }
  for (const p of enabled) {
    const row = el(
      "div",
      { className: "row" },
      el("div", { className: "name", textContent: `${p.icon} ${p.name}` }),
      el("div", { className: "sub", textContent: p.description }),
    );
    row.onclick = () => openPluginView(p);
    pluginsBox.append(el("div", { className: "server" }, row));
  }
}

// The API object handed to each plugin's frontend: call() talks to its backend.
function pluginApi(id) {
  return {
    id,
    call: async (p, opts = {}) => {
      const res = await fetch(`/api/plugins/${id}${p}`, {
        headers: { "content-type": "application/json" },
        ...opts,
      });
      if (!res.ok)
        throw new Error(
          (await res.json().catch(() => ({})))?.error || `HTTP ${res.status}`,
        );
      return res.status === 204 ? null : res.json();
    },
  };
}

function openPluginView(p) {
  addTab(
    `${p.icon} ${p.name}`,
    "pane view",
    (wrap) => {
      wrap.dataset.plugin = p.id;
      let mod;
      import(`/plugins/${p.id}/frontend.js?t=${Date.now()}`)
        .then((m) => {
          mod = m;
          m.mount(wrap, pluginApi(p.id));
        })
        .catch((e) => {
          wrap.textContent = "Failed to load plugin: " + e.message;
        });
      return () => {
        try {
          mod && mod.unmount && mod.unmount(wrap);
        } catch {
          /* ignore */
        }
      };
    },
    `plugin:${p.id}`,
  );
}

function closeViewsOfPlugin(id) {
  for (const [vid, v] of [...openViews])
    if (v.wrap.dataset.plugin === id) closeTab(vid);
}

export function openManagePlugins() {
  addTab(
    "⚙ Plugins",
    "pane view",
    (wrap) => {
      const render = async () => {
        let plugins = [];
        try {
          plugins = await fetch("/api/plugins").then((r) => r.json());
        } catch (e) {
          wrap.textContent = e.message;
          return;
        }
        wrap.innerHTML = '<h2 style="margin:0 0 16px">[ manage plugins ]</h2>';
        if (!plugins.length) {
          wrap.append(
            el("div", {
              className: "sub",
              textContent: "No plugins found in plugins/.",
            }),
          );
          return;
        }
        for (const p of plugins) {
          const cb = el("input", { type: "checkbox" });
          cb.checked = p.enabled;
          cb.onchange = async () => {
            cb.disabled = true;
            try {
              const r = await fetch(
                `/api/plugins/${p.id}/${cb.checked ? "enable" : "disable"}`,
                { method: "POST" },
              ).then((x) => x.json());
              if (r.error) throw new Error(r.error);
              if (!cb.checked) closeViewsOfPlugin(p.id);
              await loadPlugins();
            } catch (e) {
              toast(e.message, { type: "error" });
              cb.checked = !cb.checked;
            }
            cb.disabled = false;
          };
          const info = el(
            "div",
            {},
            el("div", {
              className: "name",
              textContent: `${p.icon} ${p.name}`,
            }),
            el("div", { className: "sub", textContent: p.description }),
          );
          info.style.flex = "1";
          const card = el("label", {}, cb, info);
          card.style.cssText =
            "display:flex;align-items:center;gap:12px;background:var(--bg-1);border:1px solid var(--stroke);border-radius:0;padding:12px;margin-bottom:8px;max-width:640px;cursor:pointer";
          wrap.append(card);
        }
      };
      render();
    },
    "manage-plugins",
  );
}
