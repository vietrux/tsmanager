// Server config lives in the encrypted store (safeStorage under Electron), so
// it's edited here rather than by hand. The password is never sent back to the
// UI — only whether one is stored — and a blank password field keeps the
// existing one.
import { el } from "./dom.js";
import { addTab } from "./tabs.js";
import { loadServers } from "./sidebar.js";
import { confirmAction, toast } from "./ui.js";

export function openManageServers() {
  addTab(
    "+ Servers",
    "pane view",
    (wrap) => {
      let editingId = null;

      const inp = (props) => {
        const i = el("input", props);
        i.style.width = "100%";
        return i;
      };
      const fId = inp({ placeholder: "prod1  (unique id)" });
      const fName = inp({ placeholder: "Prod 1" });
      const fHost = inp({ placeholder: "1.2.3.4 or host.example.com" });
      const fPort = inp({ placeholder: "22", type: "number" });
      const fUser = inp({ placeholder: "ubuntu" });
      const fPass = inp({
        placeholder: "leave blank to keep",
        type: "password",
      });
      const fOpts = inp({
        placeholder: '-o ProxyCommand="cloudflared access ssh --hostname x"',
      });

      const fClear = el("input", { type: "checkbox" });
      const clearWrap = el("label", {}, fClear, " clear stored password");
      clearWrap.style.cssText =
        "display:none;align-items:center;gap:6px;color:var(--fg-tertiary);font-size:12px;text-transform:uppercase;margin-top:8px";

      const field = (labelText, input) => {
        const l = el("div", { textContent: labelText });
        l.style.cssText =
          "text-transform:uppercase;font-size:12px;color:var(--fg-tertiary);margin:10px 0 4px";
        return el("div", {}, l, input);
      };

      const formTitle = el("h4", { textContent: "[ add server ]" });
      formTitle.style.margin = "0 0 8px";
      const saveBtn = el("button", { textContent: "Save server" });
      const cancelBtn = el("button", {
        className: "ghost",
        textContent: "Cancel",
      });
      const btnRow = el("div", {}, saveBtn, cancelBtn);
      btnRow.style.cssText = "display:flex;gap:8px;margin-top:16px";

      const form = el(
        "div",
        {},
        formTitle,
        field("id", fId),
        field("name", fName),
        field("host", fHost),
        field("port", fPort),
        field("user", fUser),
        field("password", fPass),
        clearWrap,
        field("ssh options", fOpts),
        btnRow,
      );
      form.style.cssText =
        "max-width:520px;border:1px solid var(--stroke);background:var(--bg-1);padding:16px;margin-bottom:24px";

      const listWrap = el("div", {});

      function resetForm() {
        editingId = null;
        formTitle.textContent = "[ add server ]";
        fId.readOnly = false;
        fId.style.opacity = "1";
        for (const i of [fId, fName, fHost, fPort, fUser, fPass, fOpts])
          i.value = "";
        fPass.placeholder = "leave blank to keep";
        fClear.checked = false;
        clearWrap.style.display = "none";
      }

      function fillForm(s) {
        editingId = s.id;
        formTitle.textContent = "[ edit " + s.id + " ]";
        fId.value = s.id;
        fId.readOnly = true;
        fId.style.opacity = "0.6";
        fName.value = s.name || "";
        fHost.value = s.host || "";
        fPort.value = s.port || "";
        fUser.value = s.user || "";
        fOpts.value = s.sshOptions || "";
        fPass.value = "";
        fClear.checked = false;
        clearWrap.style.display = s.hasPassword ? "flex" : "none";
        fPass.placeholder = s.hasPassword
          ? "leave blank to keep current"
          : "(none)";
        wrap.scrollTop = 0;
      }

      cancelBtn.onclick = resetForm;

      saveBtn.onclick = async () => {
        const body = {
          id: fId.value.trim(),
          name: fName.value.trim(),
          host: fHost.value.trim(),
          port: fPort.value.trim(),
          user: fUser.value.trim(),
          password: fPass.value,
          clearPassword: fClear.checked,
          sshOptions: fOpts.value.trim(),
        };
        if (!body.id || !body.host) {
          toast("id and host are required", { type: "error" });
          return;
        }
        if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(body.id)) {
          toast("id may contain only letters, digits, dot, underscore, and dash", { type: "error" });
          return;
        }
        saveBtn.disabled = true;
        saveBtn.textContent = "saving…";
        try {
          const r = await fetch("/api/servers", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }).then((x) => x.json());
          if (r.error) throw new Error(r.error);
          resetForm();
          await render();
          loadServers();
          toast("Server saved", { type: "success" });
        } catch (e) {
          toast(e.message, { type: "error" });
        }
        saveBtn.disabled = false;
        saveBtn.textContent = "Save server";
      };

      async function render() {
        let cfg;
        try {
          cfg = await fetch("/api/servers/config").then((r) => r.json());
        } catch (e) {
          listWrap.textContent = e.message;
          return;
        }
        listWrap.innerHTML = "";

        const badge = el("div", {
          textContent: cfg.encrypted
            ? `✶ storage: encrypted — ${cfg.storage || "AES"}`
            : "storage unavailable",
        });
        badge.style.cssText =
          "font-size:12px;text-transform:uppercase;margin-bottom:16px;color:" +
          (cfg.encrypted
            ? "var(--accent-positive-highlight)"
            : "var(--accent-error-highlight)");
        listWrap.append(badge);

        const h = el("h4", { textContent: "[ configured servers ]" });
        h.style.margin = "0 0 8px";
        listWrap.append(h);

        if (!cfg.servers.length) {
          listWrap.append(
            el("div", {
              className: "sub",
              textContent: "no servers yet — add one above",
            }),
          );
          return;
        }
        for (const s of cfg.servers) {
          const titleRow = el("div", {});
          titleRow.style.cssText = "display:flex;align-items:center";
          titleRow.append(
            el("span", { className: "name", textContent: s.name || s.host }),
          );
          if (s.hasPassword) {
            const pw = el("span", { textContent: "PW" });
            pw.style.cssText =
              "margin-left:8px;font-size:11px;padding:1px 5px;background:var(--accent-main-bg);color:var(--accent-main-highlight);text-transform:uppercase";
            titleRow.append(pw);
          }
          const meta = el("div", {
            className: "sub",
            textContent: `${s.user ? s.user + "@" : ""}${s.host}${s.port ? ":" + s.port : ""}${s.sshOptions ? "  " + s.sshOptions : ""}`,
          });
          const info = el("div", {}, titleRow, meta);
          info.style.flex = "1";

          const edit = el("button", {
            className: "ghost",
            textContent: "Edit",
          });
          edit.onclick = () => fillForm(s);
          const del = el("button", {
            className: "ghost",
            textContent: "Delete",
          });
          del.style.cssText =
            "color:var(--accent-error-highlight);border-color:var(--accent-error-highlight)";
          del.onclick = async () => {
            if (!(await confirmAction(`Delete server "${s.id}"?`, { danger: true, confirmText: "Delete" }))) return;
            try {
              const r = await fetch(`/api/servers/${s.id}`, {
                method: "DELETE",
              }).then((x) => x.json());
              if (r.error) throw new Error(r.error);
              if (editingId === s.id) resetForm();
              await render();
              loadServers();
              toast("Server deleted", { type: "success" });
            } catch (e) {
              toast(e.message, { type: "error" });
            }
          };
          const actions = el("div", {}, edit, del);
          actions.style.cssText = "display:flex;gap:8px";

          const card = el("div", {}, info, actions);
          card.style.cssText =
            "display:flex;align-items:center;gap:12px;background:var(--bg-1);border:1px solid var(--stroke);padding:12px;margin-bottom:8px;max-width:640px";
          listWrap.append(card);
        }
      }

      wrap.innerHTML = '<h2 style="margin:0 0 16px">[ servers ]</h2>';
      wrap.append(form, listWrap);
      render();
    },
    "manage-servers",
  );
}
