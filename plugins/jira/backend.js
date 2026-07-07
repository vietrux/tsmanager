// Jira plugin — a thin authenticated proxy to a Jira Server/Data Center REST
// API. The Personal Access Token is sent as `Authorization: Bearer <token>` and
// is kept only in the plugin's namespaced secret store (never in code, never
// returned to the client). Non-secret config (base URL, username) lives in the
// per-plugin JSON store.
export default function register({ router, store, secrets }) {
  const baseUrl = () => (store.get('baseUrl', '') || '').replace(/\/+$/, '');
  const token = () => secrets.get('token');

  // One authenticated GET against /rest/api/2/<path>. Throws {status, message}
  // on any misconfiguration or non-2xx so send() can map it to an HTTP status.
  async function jira(pathAndQuery) {
    const base = baseUrl();
    const tok = token();
    if (!base) throw { status: 400, message: 'Jira base URL not set — open Settings.' };
    if (!tok) throw { status: 400, message: 'Jira token not set — open Settings.' };
    let res;
    try {
      res = await fetch(`${base}/rest/api/2/${pathAndQuery}`, {
        headers: { Authorization: `Bearer ${tok}`, Accept: 'application/json' },
      });
    } catch (e) {
      throw { status: 502, message: `Cannot reach Jira at ${base}: ${e.message}` };
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    if (!res.ok) {
      const msg =
        (data && (Array.isArray(data.errorMessages) && data.errorMessages.join(' '))) ||
        (data && data.message) ||
        `Jira HTTP ${res.status}`;
      throw { status: res.status, message: msg };
    }
    return data;
  }

  const send = (res, p) =>
    p.then((d) => res.json(d)).catch((e) => res.status(e.status || 500).json({ error: e.message || String(e) }));

  // --- config (never echoes the token, only whether one is stored) ---
  const publicConfig = () => ({ baseUrl: baseUrl(), username: store.get('username', ''), hasToken: !!token() });

  router.get('/config', (_req, res) => res.json(publicConfig()));

  router.post('/config', (req, res) => {
    const b = req.body || {};
    if (typeof b.baseUrl === 'string') store.set('baseUrl', b.baseUrl.trim().replace(/\/+$/, ''));
    if (typeof b.username === 'string') store.set('username', b.username.trim());
    if (b.clearToken) secrets.delete('token');
    else if (typeof b.token === 'string' && b.token.trim()) secrets.set('token', b.token.trim());
    res.json(publicConfig());
  });

  // --- validate the connection (used by Settings "Test") ---
  router.get('/myself', (_req, res) => send(res, jira('myself')));

  // --- JQL search; defaults to the current user's open issues ---
  router.get('/search', (req, res) => {
    const jql =
      (req.query.jql && String(req.query.jql)) ||
      'assignee = currentUser() AND resolution = Unresolved ORDER BY updated DESC';
    const qs = new URLSearchParams({
      jql,
      startAt: String(Number(req.query.startAt) || 0),
      maxResults: String(Math.min(Number(req.query.maxResults) || 50, 100)),
      fields: 'summary,status,priority,issuetype,updated,project',
    });
    send(res, jira(`search?${qs}`));
  });

  // --- one issue with enough fields to render a detail view ---
  router.get('/issue/:key', (req, res) => {
    const fields = 'summary,description,status,priority,issuetype,assignee,reporter,updated,created,project,labels';
    send(res, jira(`issue/${encodeURIComponent(req.params.key)}?fields=${fields}`));
  });
}
