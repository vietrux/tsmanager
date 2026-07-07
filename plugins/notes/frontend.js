// Notes plugin UI. The host calls mount(container, api); api.call(path, opts)
// talks to this plugin's backend at /api/plugins/notes/*.
export function mount(root, api) {
  root.innerHTML = `
    <div style="max-width:720px">
      <h2 style="margin:0 0 16px">[ notes ]</h2>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px">
        <textarea id="n-text" rows="3" placeholder="Write a note… (Ctrl+Enter to save)"
          style="width:100%;background:var(--bg);color:var(--fg);border:1px solid var(--stroke);border-radius:0;padding:8px;font:inherit;resize:vertical"></textarea>
        <div style="display:flex;justify-content:flex-end">
          <button id="n-add"
            style="height:36px;background:var(--bg-inverted);color:var(--fg-inverted);border:1px solid transparent;border-radius:0;padding:0 20px;cursor:pointer;font-family:inherit;font-size:14px;font-weight:500;text-transform:uppercase">Add note</button>
        </div>
      </div>
      <div id="n-list"></div>
    </div>`;

  const textEl = root.querySelector('#n-text');
  const listEl = root.querySelector('#n-list');

  function fmt(ts) { return new Date(ts).toLocaleString(); }

  async function render() {
    let notes = [];
    try { notes = await api.call('/notes'); } catch (e) { listEl.textContent = 'Error: ' + e.message; return; }
    listEl.innerHTML = '';
    if (!notes.length) { listEl.innerHTML = '<div style="color:var(--fg-tertiary)">No notes yet.</div>'; return; }
    for (const n of notes) {
      const card = document.createElement('div');
      card.style.cssText = 'background:var(--bg-1);border:1px solid var(--stroke);border-radius:0;padding:12px;margin-bottom:8px';
      const body = document.createElement('div');
      body.textContent = n.text;
      body.style.cssText = 'white-space:pre-wrap;margin-bottom:8px';
      const meta = document.createElement('div');
      meta.style.cssText = 'display:flex;justify-content:space-between;align-items:center;color:var(--fg-tertiary);font-size:12px;text-transform:uppercase';
      const del = document.createElement('button');
      del.textContent = 'delete';
      del.style.cssText = 'background:var(--accent-error-bg);color:var(--accent-error-highlight);border:0;border-radius:0;padding:3px 8px;cursor:pointer;font-size:12px;text-transform:uppercase;font-family:inherit';
      del.onclick = async () => { await api.call('/notes/' + n.id, { method: 'DELETE' }); render(); };
      meta.append(document.createTextNode(fmt(n.ts)), del);
      card.append(body, meta);
      listEl.append(card);
    }
  }

  async function add() {
    const text = textEl.value.trim();
    if (!text) return;
    await api.call('/notes', { method: 'POST', body: JSON.stringify({ text }) });
    textEl.value = '';
    render();
  }

  root.querySelector('#n-add').onclick = add;
  textEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add(); });
  render();
}

export function unmount(root) { root.innerHTML = ''; }
