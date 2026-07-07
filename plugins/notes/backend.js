// Notes plugin — CRUD over a list of notes kept in the per-plugin store.
import { randomUUID } from 'node:crypto';

export default function register({ router, store }) {
  const load = () => store.get('notes', []);

  router.get('/notes', (_req, res) => res.json(load()));

  router.post('/notes', (req, res) => {
    const text = (req.body && req.body.text || '').trim();
    if (!text) return res.status(400).json({ error: 'text required' });
    const note = { id: randomUUID(), text, ts: Date.now() };
    const notes = load();
    notes.unshift(note);
    store.set('notes', notes);
    res.json(note);
  });

  router.put('/notes/:id', (req, res) => {
    const notes = load();
    const n = notes.find((x) => x.id === req.params.id);
    if (!n) return res.status(404).json({ error: 'not found' });
    n.text = (req.body && req.body.text || '').trim();
    n.ts = Date.now();
    store.set('notes', notes);
    res.json(n);
  });

  router.delete('/notes/:id', (req, res) => {
    store.set('notes', load().filter((x) => x.id !== req.params.id));
    res.status(204).end();
  });
}
