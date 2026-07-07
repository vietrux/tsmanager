// Jira plugin UI. Talks to its backend at /api/plugins/jira/* via api.call().
// Styling uses the app's CSS variables so it tracks the light/dark toggle.
const QUICK = [
  { label: 'My open', jql: 'assignee = currentUser() AND resolution = Unresolved ORDER BY updated DESC' },
  { label: 'Reported by me', jql: 'reporter = currentUser() ORDER BY updated DESC' },
  { label: 'Recently updated', jql: 'assignee = currentUser() ORDER BY updated DESC' },
];

// Jira statusCategory.key -> app accent token pair (bg / highlight).
const STATUS_ACCENT = {
  new: ['var(--fill)', 'var(--fg-secondary)'],
  indeterminate: ['var(--accent-info-bg)', 'var(--accent-info-highlight)'],
  done: ['var(--accent-positive-bg)', 'var(--accent-positive-highlight)'],
};

const BTN = 'height:32px;border-radius:0;padding:0 14px;cursor:pointer;font-family:inherit;font-size:13px;font-weight:500;text-transform:uppercase';
const BTN_PRIMARY = `${BTN};background:var(--bg-inverted);color:var(--fg-inverted);border:1px solid transparent`;
const BTN_SECONDARY = `${BTN};background:transparent;color:var(--fg);border:1px solid var(--stroke)`;
const INPUT = 'background:var(--bg);color:var(--fg);border:1px solid var(--stroke);border-radius:0;padding:0 10px;height:32px;font:inherit;width:100%';

export function mount(root, api) {
  root.innerHTML = `
    <div style="max-width:920px">
      <div style="display:flex;align-items:center;gap:12px;margin:0 0 16px">
        <h2 style="margin:0">[ jira ]</h2>
        <div id="j-conn" style="color:var(--fg-tertiary);font-size:12px;text-transform:uppercase"></div>
        <div style="flex:1"></div>
        <button id="j-settings-btn" style="${BTN_SECONDARY}">Settings</button>
      </div>
      <div id="j-settings" style="display:none;border:1px solid var(--stroke);background:var(--bg-1);padding:16px;margin-bottom:16px">
        <div style="color:var(--fg-tertiary);font-size:12px;text-transform:uppercase;margin-bottom:12px">[ connection ]</div>
        <div style="display:grid;grid-template-columns:120px 1fr;gap:10px 12px;align-items:center;max-width:640px">
          <label style="font-size:12px;text-transform:uppercase;color:var(--fg-tertiary)">Base URL</label>
          <input id="j-base" style="${INPUT}" placeholder="https://jira.example.com" />
          <label style="font-size:12px;text-transform:uppercase;color:var(--fg-tertiary)">Username</label>
          <input id="j-user" style="${INPUT}" placeholder="your username (display only)" />
          <label style="font-size:12px;text-transform:uppercase;color:var(--fg-tertiary)">Token</label>
          <input id="j-token" type="password" style="${INPUT}" placeholder="Personal Access Token" />
        </div>
        <div style="display:flex;gap:8px;align-items:center;margin-top:14px">
          <button id="j-save" style="${BTN_PRIMARY}">Save</button>
          <button id="j-test" style="${BTN_SECONDARY}">Test</button>
          <div id="j-settings-msg" style="font-size:12px"></div>
        </div>
      </div>
      <div id="j-toolbar" style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
        <input id="j-jql" style="${INPUT};flex:1;min-width:260px" placeholder="JQL — e.g. project = ABC AND status = Open" />
        <button id="j-run" style="${BTN_PRIMARY}">Search</button>
      </div>
      <div id="j-quick" style="display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap"></div>
      <div id="j-body"></div>
    </div>`;

  const $ = (s) => root.querySelector(s);
  const bodyEl = $('#j-body');
  const jqlEl = $('#j-jql');

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (ts) => (ts ? new Date(ts).toLocaleString() : '');
  const badge = (cat, text) => {
    const [bg, fg] = STATUS_ACCENT[cat] || STATUS_ACCENT.new;
    return `<span style="background:${bg};color:${fg};font-size:12px;text-transform:uppercase;padding:1px 6px;white-space:nowrap">${esc(text)}</span>`;
  };
  const info = (t) => `<div style="color:var(--fg-tertiary)">${esc(t)}</div>`;
  const error = (t) => `<div style="color:var(--accent-error-highlight)">${esc(t)}</div>`;

  // --- settings ---
  const settingsEl = $('#j-settings');
  const msgEl = $('#j-settings-msg');
  $('#j-settings-btn').onclick = () => {
    settingsEl.style.display = settingsEl.style.display === 'none' ? 'block' : 'none';
  };

  async function loadConfig() {
    try {
      const c = await api.call('/config');
      $('#j-base').value = c.baseUrl || '';
      $('#j-user').value = c.username || '';
      $('#j-token').placeholder = c.hasToken ? '•••••• (stored — leave blank to keep)' : 'Personal Access Token';
      $('#j-conn').textContent = c.baseUrl
        ? `${c.username || 'connected'} · ${c.baseUrl.replace(/^https?:\/\//, '')}${c.hasToken ? '' : ' · NO TOKEN'}`
        : 'not configured';
      return c;
    } catch (e) {
      $('#j-conn').textContent = 'config error';
      return null;
    }
  }

  $('#j-save').onclick = async () => {
    msgEl.textContent = '';
    msgEl.style.color = 'var(--fg-tertiary)';
    const body = { baseUrl: $('#j-base').value, username: $('#j-user').value };
    const tok = $('#j-token').value.trim();
    if (tok) body.token = tok;
    try {
      await api.call('/config', { method: 'POST', body: JSON.stringify(body) });
      $('#j-token').value = '';
      await loadConfig();
      msgEl.textContent = 'Saved';
      msgEl.style.color = 'var(--accent-positive-highlight)';
    } catch (e) {
      msgEl.textContent = e.message;
      msgEl.style.color = 'var(--accent-error-highlight)';
    }
  };

  $('#j-test').onclick = async () => {
    msgEl.textContent = 'Testing…';
    msgEl.style.color = 'var(--fg-tertiary)';
    try {
      const me = await api.call('/myself');
      msgEl.textContent = `OK — ${me.displayName || me.name} <${me.emailAddress || ''}>`;
      msgEl.style.color = 'var(--accent-positive-highlight)';
    } catch (e) {
      msgEl.textContent = e.message;
      msgEl.style.color = 'var(--accent-error-highlight)';
    }
  };

  // --- quick filters ---
  const quickEl = $('#j-quick');
  for (const q of QUICK) {
    const b = document.createElement('button');
    b.textContent = q.label;
    b.style.cssText = BTN_SECONDARY + ';height:28px;padding:0 10px;font-size:12px';
    b.onclick = () => { jqlEl.value = q.jql; search(); };
    quickEl.append(b);
  }

  // --- search + list ---
  async function search() {
    bodyEl.innerHTML = info('Loading…');
    let data;
    try {
      const jql = jqlEl.value.trim();
      data = await api.call('/search' + (jql ? '?jql=' + encodeURIComponent(jql) : ''));
    } catch (e) {
      bodyEl.innerHTML = error(e.message);
      return;
    }
    const issues = data.issues || [];
    if (!issues.length) { bodyEl.innerHTML = info('No issues match.'); return; }
    bodyEl.innerHTML = `<div style="color:var(--fg-tertiary);font-size:12px;text-transform:uppercase;margin-bottom:8px">${issues.length} of ${data.total} issue(s)</div>`;
    for (const it of issues) {
      const f = it.fields || {};
      const cat = f.status && f.status.statusCategory && f.status.statusCategory.key;
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:12px;align-items:center;border:1px solid var(--stroke);border-radius:0;padding:10px 12px;margin-bottom:6px;cursor:pointer;background:var(--bg-1)';
      row.onmouseenter = () => (row.style.borderColor = 'var(--stroke-active)');
      row.onmouseleave = () => (row.style.borderColor = 'var(--stroke)');
      row.innerHTML = `
        <span style="color:var(--accent-main-highlight);font-weight:500;white-space:nowrap">${esc(it.key)}</span>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.summary || '')}</span>
        ${f.priority ? `<span style="color:var(--fg-tertiary);font-size:12px;text-transform:uppercase;white-space:nowrap">${esc(f.priority.name)}</span>` : ''}
        ${f.status ? badge(cat, f.status.name) : ''}`;
      row.onclick = () => openIssue(it.key);
      bodyEl.append(row);
    }
  }

  async function openIssue(key) {
    bodyEl.innerHTML = info('Loading ' + key + '…');
    let it;
    try { it = await api.call('/issue/' + encodeURIComponent(key)); }
    catch (e) { bodyEl.innerHTML = error(e.message); return; }
    const f = it.fields || {};
    const cat = f.status && f.status.statusCategory && f.status.statusCategory.key;
    const base = ($('#j-base').value || '').replace(/\/+$/, '');
    const link = base ? `${base}/browse/${it.key}` : '';
    const meta = (k, v) => v ? `<div style="display:flex;gap:8px"><span style="color:var(--fg-tertiary);text-transform:uppercase;min-width:90px">${k}</span><span>${esc(v)}</span></div>` : '';
    bodyEl.innerHTML = `
      <button id="j-back" style="${BTN_SECONDARY};height:28px;padding:0 10px;font-size:12px;margin-bottom:12px">← Back</button>
      <div style="border:1px solid var(--stroke);background:var(--bg-1);padding:16px">
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
          <span style="color:var(--accent-main-highlight);font-weight:500">${esc(it.key)}</span>
          ${f.status ? badge(cat, f.status.name) : ''}
          ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer" style="margin-left:auto;color:var(--fg-tertiary);font-size:12px;text-transform:uppercase;text-decoration:none">Open in Jira ↗</a>` : ''}
        </div>
        <div style="font-size:16px;font-weight:500;margin-bottom:16px">${esc(f.summary || '')}</div>
        <div style="display:flex;flex-direction:column;gap:4px;font-size:13px;margin-bottom:16px">
          ${meta('Type', f.issuetype && f.issuetype.name)}
          ${meta('Priority', f.priority && f.priority.name)}
          ${meta('Assignee', f.assignee && (f.assignee.displayName || f.assignee.name))}
          ${meta('Reporter', f.reporter && (f.reporter.displayName || f.reporter.name))}
          ${meta('Project', f.project && f.project.name)}
          ${meta('Updated', fmt(f.updated))}
        </div>
        <div style="color:var(--fg-tertiary);font-size:12px;text-transform:uppercase;margin-bottom:6px">[ description ]</div>
        <div style="white-space:pre-wrap;font-size:13px;line-height:1.5">${f.description ? esc(f.description) : info('No description.').replace(/^<div[^>]*>|<\/div>$/g, '')}</div>
      </div>`;
    $('#j-back').onclick = search;
  }

  $('#j-run').onclick = search;
  jqlEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });

  // boot: load config, then show issues (or nudge to Settings if unconfigured).
  loadConfig().then((c) => {
    if (c && c.baseUrl && c.hasToken) { jqlEl.value = QUICK[0].jql; search(); }
    else { bodyEl.innerHTML = info('Not configured — open Settings to add your Jira URL and token.'); settingsEl.style.display = 'block'; }
  });
}

export function unmount(root) { root.innerHTML = ''; }
