import { $, el } from "./dom.js";

export function toast(message, { type = "info", timeout = 4200 } = {}) {
  const box = $("#toasts");
  if (!box) return;
  const cls = type === "error" ? "err" : type === "success" ? "ok" : "";
  const item = el("div", { className: `toast ${cls}`.trim(), textContent: message });
  box.append(item);
  const remove = () => item.remove();
  item.onclick = remove;
  if (timeout) setTimeout(remove, timeout);
}

export function confirmAction(message, { danger = false, confirmText = "Confirm", cancelText = "Cancel" } = {}) {
  const root = $("#modal-root");
  if (!root) return Promise.resolve(window.confirm(message));

  return new Promise((resolve) => {
    const close = (value) => {
      backdrop.remove();
      resolve(value);
    };
    const cancel = el("button", { className: "ghost", textContent: cancelText });
    const confirm = el("button", { textContent: confirmText });
    if (danger) confirm.classList.add("danger");
    cancel.onclick = () => close(false);
    confirm.onclick = () => close(true);
    const backdrop = el("div", { className: "modal-backdrop" },
      el("div", { className: "modal", role: "dialog", ariaModal: "true" },
        el("div", { className: "msg", textContent: message }),
        el("div", { className: "actions" }, cancel, confirm)));
    backdrop.onclick = (e) => { if (e.target === backdrop) close(false); };
    backdrop.onkeydown = (e) => {
      if (e.key === "Escape") close(false);
      if (e.key === "Enter") close(true);
    };
    root.append(backdrop);
    confirm.focus();
  });
}
