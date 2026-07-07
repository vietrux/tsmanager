// Plugin host: discovers plugin folders, and enables/disables them at runtime.
// Each plugin folder has a plugin.json manifest, a backend.js (registers API
// routes on a scoped Express router) and a frontend.js (mounts UI in the app).
//
// Runtime plug/unplug works because a single dispatcher looks the plugin up in a
// live registry: enabling adds its router, disabling drops it (its API 404s).
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { pathToFileURL } from 'node:url';

export function createPluginHost({ pluginsDir, dataDir, enabledFile, secrets, ai }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const registry = new Map(); // id -> { manifest, dir, enabled, router }

  // Per-plugin JSON key/value store (data/<id>.json).
  function makeStore(id) {
    const file = path.join(dataDir, `${id}.json`);
    let data = {};
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
    const save = () => fs.writeFileSync(file, JSON.stringify(data, null, 2));
    return {
      get: (k, def) => (k in data ? data[k] : def),
      set: (k, v) => { data[k] = v; save(); },
      delete: (k) => { delete data[k]; save(); },
      all: () => data,
    };
  }

  // Secrets namespaced per plugin so plugins can't read each other's keys.
  function makeSecrets(id) {
    return {
      get: (k) => secrets.get(`${id}:${k}`),
      set: (k, v) => secrets.set(`${id}:${k}`, v),
      delete: (k) => secrets.delete(`${id}:${k}`),
    };
  }

  function readEnabledSet() {
    try { return new Set(JSON.parse(fs.readFileSync(enabledFile, 'utf8'))); } catch { return new Set(); }
  }
  function writeEnabledSet() {
    const ids = [...registry.values()].filter((p) => p.enabled).map((p) => p.manifest.id);
    fs.writeFileSync(enabledFile, JSON.stringify(ids, null, 2));
  }

  async function discover() {
    if (!fs.existsSync(pluginsDir)) return;
    for (const name of fs.readdirSync(pluginsDir)) {
      const dir = path.join(pluginsDir, name);
      const manifestPath = path.join(dir, 'plugin.json');
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        registry.set(manifest.id, { manifest, dir, enabled: false, router: null });
      } catch (e) { console.error(`plugin ${name}: bad manifest — ${e.message}`); }
    }
    for (const id of readEnabledSet()) {
      if (registry.has(id)) await enable(id).catch((e) => console.error(`enable ${id}: ${e.message}`));
    }
  }

  async function enable(id) {
    const p = registry.get(id);
    if (!p) throw new Error('unknown plugin');
    if (p.enabled) return;
    const backendFile = path.join(p.dir, p.manifest.backend || 'backend.js');
    const router = express.Router();
    if (fs.existsSync(backendFile)) {
      // cache-bust so toggling off/on reloads edited code
      const mod = await import(`${pathToFileURL(backendFile).href}?t=${Date.now()}`);
      const register = mod.default || mod.register;
      if (typeof register === 'function') {
        await register({ id, router, store: makeStore(id), secrets: makeSecrets(id), ai });
      }
    }
    p.router = router;
    p.enabled = true;
    writeEnabledSet();
  }

  function disable(id) {
    const p = registry.get(id);
    if (!p) throw new Error('unknown plugin');
    p.enabled = false;
    p.router = null;
    writeEnabledSet();
  }

  function list() {
    return [...registry.values()].map((p) => ({
      id: p.manifest.id,
      name: p.manifest.name,
      icon: p.manifest.icon || '🧩',
      description: p.manifest.description || '',
      enabled: p.enabled,
      hasFrontend: fs.existsSync(path.join(p.dir, p.manifest.frontend || 'frontend.js')),
    }));
  }

  function dispatch(req, res, next) {
    const p = registry.get(req.params.pid);
    if (!p || !p.enabled || !p.router) return res.status(404).json({ error: 'plugin not enabled' });
    p.router(req, res, next);
  }

  return { discover, enable, disable, list, dispatch };
}
