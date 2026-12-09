import express from 'express';
import { createServer } from 'vite';
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { catalogs, schedules, today, canonicalCity } from './providers.js';

const app = express(), port = Number(process.env.PORT || 5173), production = process.argv.includes('--production');
const cache = new Map(), pending = new Map(), cacheDir = path.resolve('.cache');
async function cached(key, ttl, load) {
  let old = cache.get(key);
  if (!old) { try { old = JSON.parse(await readFile(path.join(cacheDir, `${key}.json`), 'utf8')); cache.set(key, old); } catch {} }
  if (old && Date.now() - old.time < ttl) return { ...old, stale: false };
  if (pending.has(key)) return pending.get(key);
  const task = (async () => {
    try {
      const value = await load(), entry = { time: Date.now(), value };
      cache.set(key, entry); await mkdir(cacheDir, { recursive: true }); await writeFile(path.join(cacheDir, `${key}.json`), JSON.stringify(entry));
      return { ...entry, stale: false };
    } catch (error) { if (old) return { ...old, stale: true, warning: error.message }; throw error; }
  })().finally(() => pending.delete(key));
  pending.set(key, task); return task;
}
async function getCatalog() {
  const entries = await Promise.all(Object.entries(catalogs).map(async ([provider, load]) => {
    try { const result = await cached(`catalog-${provider}`, 6 * 3600000, load); return { provider, ...result }; }
    catch (error) { return { provider, error: error.message, value: [] }; }
  }));
  const priority = { helios: 0, multikino: 1, 'cinema-city': 2, klaps: 3 };
  return { cinemas: entries.flatMap(e => e.value).map(c => ({ ...c, city: canonicalCity(c.city) })).sort((a, b) => a.city.localeCompare(b.city, 'pl') || Number(b.hasSchedule) - Number(a.hasSchedule) || priority[a.provider] - priority[b.provider] || a.name.localeCompare(b.name, 'pl')), sources: entries.map(({ provider, time, stale, error }) => ({ provider, updatedAt: time ? new Date(time).toISOString() : null, status: error ? 'error' : stale ? 'stale' : 'ok' })), today: today() };
}
app.get('/api/cinemas', async (_req, res) => {
  try { const result = await getCatalog(); res.status(result.cinemas.length ? 200 : 503).json(result); }
  catch { res.status(503).json({ error: 'Nie udało się pobrać katalogu kin. Spróbuj ponownie.' }); }
});
app.get('/api/schedule', async (req, res) => {
  const { cinema: id, date } = req.query;
  if (typeof id !== 'string' || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) return res.status(400).json({ error: 'Niepoprawna data lub kino.' });
  try {
    const catalog = await getCatalog(), cinema = catalog.cinemas.find(c => c.id === id);
    if (!cinema) return res.status(404).json({ error: 'Nie znaleziono kina.' });
    const result = await cached(`schedule-v2-${cinema.id}-${date}`, 10 * 60000, () => schedules[cinema.provider](cinema, date));
    res.json({ cinema, date, films: result.value.map(f => ({ ...f, sessions: f.sessions.sort((a, b) => a.time.localeCompare(b.time)) })), updatedAt: new Date(result.time).toISOString(), stale: result.stale, note: cinema.provider === 'klaps' ? 'Klaps udostępnia seanse specjalne. Pełny repertuar może być dostępny na stronie kina.' : null });
  } catch (error) { console.error('Repertuar:', error.message); res.status(502).json({ error: 'Źródło repertuaru jest chwilowo niedostępne. Spróbuj ponownie lub przejdź na stronę kina.' }); }
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'Nieznany endpoint.' }));
if (production) { app.use(express.static('dist')); app.get('/{*path}', (_req, res) => res.sendFile(path.resolve('dist/index.html'))); }
else { const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' }); app.use(vite.middlewares); }
app.listen(port, '0.0.0.0', () => console.log(`Kinowo działa: http://localhost:${port}`));
