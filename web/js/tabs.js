// Tabs / content panes. Each open target (a console, a tmux session, a plugin
// view, a manager) lives in one tab. The content area can show either one pane
// or two slots arranged left/right or top/bottom.
import { $, el } from "./dom.js";

let tabSeq = 0;
const tabsBar = $("#tabs");
const termsBox = $("#terms");
export const openViews = new Map(); // id -> { wrap, tab, cleanup, key }

let splitMode = "single"; // single | vertical | horizontal
let activeSlot = "a";
const slotTabs = { a: null, b: null };

const splitFrame = el("div", { className: "split-frame" });
const slots = {
  a: el("div", { className: "split-slot" }),
  b: el("div", { className: "split-slot" }),
};
slots.a.dataset.slot = "a";
slots.b.dataset.slot = "b";
splitFrame.append(slots.a, slots.b);
termsBox.append(splitFrame);

const controls = el("div", { className: "split-controls" });
const splitButtons = {
  single: el("button", { textContent: "1", title: "Single view" }),
  vertical: el("button", { textContent: "L/R", title: "Split left / right" }),
  horizontal: el("button", { textContent: "T/B", title: "Split top / bottom" }),
  swap: el("button", { textContent: "Swap", title: "Swap panes" }),
};
controls.append(splitButtons.single, splitButtons.vertical, splitButtons.horizontal, splitButtons.swap);
tabsBar.prepend(controls);

function viewIds() {
  return [...openViews.keys()];
}

function visibleIds() {
  return splitMode === "single" ? [slotTabs.a].filter(Boolean) : [slotTabs.a, slotTabs.b].filter(Boolean);
}

function firstOtherTab(id) {
  return viewIds().find((x) => x !== id && x !== slotTabs.a && x !== slotTabs.b)
    || viewIds().find((x) => x !== id)
    || null;
}

function selectedTabForSingle() {
  return slotTabs[activeSlot] || slotTabs.a || slotTabs.b || viewIds().at(-1) || null;
}

function hideEmpty() {
  $("#empty")?.remove();
}

function showEmptyIfNeeded() {
  if (openViews.size) {
    hideEmpty();
    return;
  }
  splitMode = "single";
  slotTabs.a = null;
  slotTabs.b = null;
  if (!$("#empty")) {
    termsBox.append(
      el("div", {
        id: "empty",
        innerHTML:
          '&gt; pick a server — open a console, attach a tmux session, or launch a browser<span class="cursor">▌</span>',
      }),
    );
  }
}

function fitPane(wrap, focus = false) {
  if (!wrap || !wrap._fit) return;
  requestAnimationFrame(() => {
    try {
      wrap._fit.fit();
      if (focus) wrap._term?.focus();
    } catch {
      /* pane may have closed */
    }
  });
}

function makePlaceholder(slot) {
  const label = splitMode === "vertical"
    ? (slot === "a" ? "left pane" : "right pane")
    : (slot === "a" ? "top pane" : "bottom pane");
  return el("div", { className: "split-placeholder", textContent: label });
}

function setActiveSlot(slot) {
  activeSlot = slot;
  renderLayout();
}

for (const slot of ["a", "b"]) {
  slots[slot].addEventListener("pointerdown", () => { activeSlot = slot; }, true);
  slots[slot].addEventListener("click", () => setActiveSlot(slot));
}

function renderLayout() {
  showEmptyIfNeeded();
  const ids = viewIds();
  if (!ids.length) {
    splitFrame.remove();
    termsBox.classList.remove("split", "split-vertical", "split-horizontal");
    updateControls();
    return;
  }

  hideEmpty();
  if (!termsBox.contains(splitFrame)) termsBox.append(splitFrame);

  const visible = new Set(visibleIds());
  for (const [id, view] of openViews) {
    if (!visible.has(id) && view.wrap.parentElement !== termsBox) termsBox.append(view.wrap);
    view.wrap.classList.toggle("active", false);
    view.tab.classList.toggle("split-visible", visible.has(id));
    view.tab.classList.toggle("active", splitMode === "single" ? id === slotTabs.a : id === slotTabs[activeSlot]);
  }

  termsBox.classList.toggle("split", splitMode !== "single");
  termsBox.classList.toggle("split-vertical", splitMode === "vertical");
  termsBox.classList.toggle("split-horizontal", splitMode === "horizontal");

  if (splitMode === "single") {
    splitFrame.remove();
    const id = slotTabs.a || ids.at(-1);
    slotTabs.a = id;
    slotTabs.b = null;
    const view = openViews.get(id);
    if (view) {
      if (view.wrap.parentElement !== termsBox) termsBox.append(view.wrap);
      view.wrap.classList.add("active");
      view.tab.classList.add("active");
      fitPane(view.wrap, true);
    }
  } else {
    if (!slotTabs.a) slotTabs.a = ids[0] || null;
    if (slotTabs.a && slotTabs.b === slotTabs.a) slotTabs.b = firstOtherTab(slotTabs.a);

    for (const slot of ["a", "b"]) {
      slots[slot].replaceChildren();
      slots[slot].classList.toggle("focused", activeSlot === slot);
      const id = slotTabs[slot];
      const view = id && openViews.get(id);
      if (view) {
        slots[slot].append(view.wrap);
        view.wrap.classList.add("active");
        view.tab.classList.add("split-visible");
        view.tab.classList.toggle("active", activeSlot === slot);
        fitPane(view.wrap, activeSlot === slot);
      } else {
        slots[slot].append(makePlaceholder(slot));
      }
    }
  }

  updateControls();
}

function updateControls() {
  splitButtons.single.classList.toggle("active", splitMode === "single");
  splitButtons.vertical.classList.toggle("active", splitMode === "vertical");
  splitButtons.horizontal.classList.toggle("active", splitMode === "horizontal");
  splitButtons.swap.disabled = splitMode === "single" || !slotTabs.a || !slotTabs.b;
}

function enableSplit(mode) {
  if (!openViews.size) return;
  if (splitMode !== "single") {
    splitMode = mode;
    renderLayout();
    return;
  }
  const current = selectedTabForSingle();
  splitMode = mode;
  activeSlot = "a";
  slotTabs.a = current;
  if (!slotTabs.b || slotTabs.b === current || !openViews.has(slotTabs.b)) slotTabs.b = firstOtherTab(current);
  renderLayout();
}

function setSingle() {
  splitMode = "single";
  const keep = selectedTabForSingle();
  slotTabs.a = keep;
  slotTabs.b = null;
  activeSlot = "a";
  renderLayout();
}

function swapSlots() {
  if (splitMode === "single") return;
  [slotTabs.a, slotTabs.b] = [slotTabs.b, slotTabs.a];
  activeSlot = activeSlot === "a" ? "b" : "a";
  renderLayout();
}

splitButtons.single.onclick = setSingle;
splitButtons.vertical.onclick = () => splitMode === "vertical" ? setSingle() : enableSplit("vertical");
splitButtons.horizontal.onclick = () => splitMode === "horizontal" ? setSingle() : enableSplit("horizontal");
splitButtons.swap.onclick = swapSlots;
updateControls();

// Drag-to-reorder: each `.tab` is draggable and we live-move the dragged tab
// within the bar as the pointer passes each tab's midpoint. Only the tab bar is
// reordered — panes are positioned by active slots.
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
  if (!openViews.has(id)) return;
  hideEmpty();
  if (splitMode === "single") {
    slotTabs.a = id;
    activeSlot = "a";
  } else {
    const other = activeSlot === "a" ? "b" : "a";
    slotTabs[activeSlot] = id;
    if (slotTabs[other] === id) slotTabs[other] = null;
  }
  renderLayout();
}

// Generic tab + content pane. `build(wrap)` fills the pane and may return a
// cleanup fn. The pane is made active (visible) BEFORE build runs so terminals
// can measure their real size.
//
// `key` (optional) identifies a tab's content: re-opening the same target
// switches to the existing tab instead of creating a duplicate.
export function addTab(title, className, build, key) {
  if (key != null) {
    for (const [id, v] of openViews) {
      if (v.key === key) {
        activateTab(id);
        return v.wrap;
      }
    }
  }
  hideEmpty();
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

  openViews.set(id, { wrap, tab, cleanup: () => {}, key });
  if (splitMode === "single") slotTabs.a = id;
  else {
    const other = activeSlot === "a" ? "b" : "a";
    slotTabs[activeSlot] = id;
    if (slotTabs[other] === id) slotTabs[other] = null;
  }
  renderLayout();
  const cleanup = build(wrap, id) || (() => {});
  openViews.get(id).cleanup = cleanup;
  renderLayout();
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

  for (const slot of ["a", "b"]) {
    if (slotTabs[slot] === id) {
      const other = slotTabs[slot === "a" ? "b" : "a"];
      slotTabs[slot] = viewIds().find((x) => x !== other) || null;
    }
  }

  if (!openViews.size) {
    showEmptyIfNeeded();
    renderLayout();
    return;
  }
  if (splitMode === "single") slotTabs.a = slotTabs.a || viewIds().at(-1);
  renderLayout();
}
