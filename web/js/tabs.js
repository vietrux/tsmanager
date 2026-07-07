// Tabs / content panes. Each open target (a console, a tmux session, a plugin
// view, a manager) lives in one tab; `key` dedupes so re-opening the same
// target switches to its tab instead of spawning a duplicate.
import { $, el } from "./dom.js";

let tabSeq = 0;
const tabsBar = $("#tabs");
const termsBox = $("#terms");
export const openViews = new Map(); // id -> { wrap, tab, cleanup, key }

// Drag-to-reorder: each `.tab` is draggable and we live-move the dragged tab
// within the bar as the pointer passes each tab's midpoint. Only the tab bar is
// reordered — panes in #terms are position:absolute, so their DOM order is
// irrelevant. Wired once on the bar (delegated), not per tab.
tabsBar.addEventListener("dragstart", (e) => {
  const tab = e.target.closest?.(".tab");
  if (!tab) return;
  tab.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
});
tabsBar.addEventListener("dragend", (e) => {
  e.target.closest?.(".tab")?.classList.remove("dragging");
});
tabsBar.addEventListener("dragover", (e) => {
  const dragging = tabsBar.querySelector(".tab.dragging");
  if (!dragging) return;
  e.preventDefault();
  const after = [...tabsBar.querySelectorAll(".tab:not(.dragging)")].find((t) => {
    const box = t.getBoundingClientRect();
    return e.clientX < box.left + box.width / 2;
  });
  if (after) tabsBar.insertBefore(dragging, after);
  else tabsBar.append(dragging);
});

// Inline rename: swap the title span for an input; commit on Enter/blur, cancel
// on Escape. Dragging is disabled while editing so the mouse selects text.
function startRename(tab, titleEl, fallback) {
  const input = el("input", {
    className: "tab-rename",
    value: titleEl.textContent,
  });
  tab.draggable = false;
  titleEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (value) => {
    if (done) return;
    done = true;
    titleEl.textContent = value.trim() || fallback;
    input.replaceWith(titleEl);
    tab.draggable = true;
  };
  input.onmousedown = (e) => e.stopPropagation();
  input.onclick = (e) => e.stopPropagation();
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      finish(input.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      finish(titleEl.textContent);
    }
  };
  input.onblur = () => finish(input.value);
}

export function activateTab(id) {
  for (const t of tabsBar.children)
    t.classList.toggle("active", t.dataset.id === id);
  for (const w of termsBox.children) {
    if (!w.dataset || !w.dataset.id) continue;
    const on = w.dataset.id === id;
    w.classList.toggle("active", on);
    if (on && w._fit) {
      w._fit.fit();
      w._term.focus();
    }
  }
}

// Generic tab + content pane. `build(wrap)` fills the pane and may return a
// cleanup fn. The pane is made active (visible) BEFORE build runs so terminals
// can measure their real size (a hidden xterm reports 80x24).
//
// `key` (optional) identifies a tab's content: re-opening the same target
// (a console, a tmux session, a plugin view, a manager) switches to the
// existing tab instead of creating a duplicate.
export function addTab(title, className, build, key) {
  if (key != null) {
    for (const [id, v] of openViews) {
      if (v.key === key) {
        activateTab(id);
        return v.wrap;
      }
    }
  }
  const empty = $("#empty");
  if (empty) empty.remove();
  const id = "tab" + ++tabSeq;

  const wrap = el("div", { className });
  wrap.dataset.id = id;
  termsBox.append(wrap);

  const titleEl = el("span", { className: "title", textContent: title });
  const tab = el(
    "div",
    { className: "tab", draggable: true },
    titleEl,
    el("span", { className: "x", textContent: "✕" }),
  );
  tab.dataset.id = id;
  tab.onclick = (e) => {
    if (e.target.classList.contains("x")) return closeTab(id);
    activateTab(id);
  };
  // Double-click the title to rename (session-only: the default title returns
  // if the tab is closed and its target re-opened).
  titleEl.ondblclick = (e) => {
    e.stopPropagation();
    startRename(tab, titleEl, title);
  };
  tabsBar.append(tab);

  activateTab(id);
  const cleanup = build(wrap, id) || (() => {});
  openViews.set(id, { wrap, tab, cleanup, key });
  return wrap;
}

export function closeTab(id) {
  const v = openViews.get(id);
  if (!v) return;
  try {
    v.cleanup();
  } catch {
    /* ignore */
  }
  v.wrap.remove();
  v.tab.remove();
  openViews.delete(id);
  const next = tabsBar.lastElementChild;
  if (next) activateTab(next.dataset.id);
  else
    termsBox.append(
      el("div", {
        id: "empty",
        innerHTML:
          '&gt; pick a server — open a console, attach a tmux session, or launch a browser<span class="cursor">▌</span>',
      }),
    );
}
