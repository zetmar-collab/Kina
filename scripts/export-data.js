import { mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { catalogs, schedules, today, canonicalCity, remote, parseKlapsSchedule, parseHeliosSchedule } from '../server/providers.js';

const output = path.resolve(process.env.DATA_DIR || 'site-data');
const days = Array.from({ length: 7 }, (_, index) => {
  const date = new Date(`${today()}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + index);
  return date.toISOString().slice(0, 10);
});
const timestamp = () => new Date().toISOString();
const readJSON = async file => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } };
const save = async (file, data) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, JSON.stringify(data)); };
async function retry(load) {
  try { return await load(); } catch { await new Promise(resolve => setTimeout(resolve, 750)); return load(); }
}
await mkdir(output, { recursive: true });
const previous = await readJSON(path.join(output, 'cinemas.json'));
const multikinoSnapshot = await readJSON(path.resolve('snapshots/multikino.json'));
const sourceResults = await Promise.all(Object.entries(catalogs).map(async ([provider, load]) => {
  try { return { provider, cinemas: await retry(load), status: 'ok', updatedAt: timestamp() }; }
  catch (error) {
    console.warn(`Katalog ${provider}: ${error.message}`);
    let old = previous?.cinemas.filter(cinema => cinema.provider === provider) || [];
    if (!old.length && provider === 'multikino') old = multikinoSnapshot?.cinemas || [];
    return { provider, cinemas: old, status: old.length ? 'stale' : 'error', blocked: error.message.includes('403'), updatedAt: previous?.sources.find(source => source.provider === provider)?.updatedAt || (provider === 'multikino' ? multikinoSnapshot?.updatedAt : null) || null };
  }
}));
const priority = { helios: 0, multikino: 1, 'cinema-city': 2, klaps: 3 };
const cinemas = sourceResults.flatMap(source => source.cinemas).map(cinema => ({ ...cinema, city: canonicalCity(cinema.city) }))
  .sort((a, b) => a.city.localeCompare(b.city, 'pl') || Number(b.hasSchedule) - Number(a.hasSchedule) || priority[a.provider] - priority[b.provider] || a.name.localeCompare(b.name, 'pl'));
if (!cinemas.length) throw new Error('Nie udało się pobrać żadnego katalogu; poprzednia strona pozostaje opublikowana.');
const failures = {}, stats = { cinemas: cinemas.length, schedules: 0, failed: 0, sessions: 0 };
const filtered = process.env.EXPORT_CINEMAS ? cinemas.filter(c => process.env.EXPORT_CINEMAS.split(',').includes(c.id)) : cinemas;
let cursor = 0;
async function worker() {
  while (cursor < filtered.length) {
    const cinema = filtered[cursor++];
    let getDay = date => schedules[cinema.provider](cinema, date), initialError;
    try {
      // Fetch all dates just once for sources that publish the entire repertoire together.
      if (cinema.provider === 'klaps') {
        const html = cinema.hasSchedule ? await retry(async () => (await remote(cinema.url)).text()) : '';
        getDay = date => parseKlapsSchedule(html, date);
      } else if (cinema.provider === 'helios') {
        const { data } = await retry(async () => (await remote(`https://api.helios.pl/api/v1/cinemas/${cinema.remoteId}/screenings`)).json());
        if (!data?.movies || !data?.screenings) throw new Error('Zmieniona struktura repertuaru Helios');
        getDay = date => parseHeliosSchedule(data, cinema, date);
      }
      if (sourceResults.find(source => source.provider === cinema.provider)?.blocked) throw new Error('Źródło blokuje żądania z tego serwera (403).');
    } catch (error) { initialError = error; }
    for (const date of days) {
      const file = path.join(output, 'schedules', cinema.id, `${date}.json`);
      try {
        if (initialError) throw initialError;
        const films = await retry(() => getDay(date));
        await save(file, { cinema, date, films: films.map(f => ({ ...f, sessions: f.sessions.sort((a, b) => a.time.localeCompare(b.time)) })), updatedAt: timestamp(), stale: false, note: cinema.provider === 'klaps' ? 'Klaps udostępnia seanse specjalne. Pełny repertuar może być dostępny na stronie kina.' : null });
        stats.schedules++; stats.sessions += films.reduce((sum, film) => sum + film.sessions.length, 0);
      } catch (error) {
        stats.failed++; failures[cinema.provider] = (failures[cinema.provider] || 0) + 1;
        const cached = await readJSON(file);
        const seed = cinema.provider === 'multikino' ? multikinoSnapshot?.schedules[`${cinema.id}/${date}`] : null;
        const old = cached && !cached.unavailable && (!seed || cached.updatedAt >= seed.updatedAt) ? cached : seed;
        await save(file, old && !old.unavailable ? { ...old, stale: true } : { cinema, date, films: [], unavailable: true, updatedAt: null });
        console.warn(`${cinema.id} ${date}: ${error.message}`);
      }
    }
    const directory = path.join(output, 'schedules', cinema.id);
    for (const name of await readdir(directory)) if (/^\d{4}-\d{2}-\d{2}\.json$/.test(name) && !days.some(date => name === `${date}.json`)) await rm(path.join(directory, name));
    if (cursor % 25 === 0 || cursor === filtered.length) console.log(`Kina: ${Math.min(cursor, filtered.length)}/${filtered.length}, repertuary: ${stats.schedules}, błędy: ${stats.failed}`);
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
if (!stats.schedules) throw new Error('Wszystkie źródła repertuarów są niedostępne; publikacja przerwana.');
const sources = sourceResults.map(({ provider, status, updatedAt }) => ({ provider, updatedAt, status: failures[provider] && status === 'ok' ? 'partial' : status }));
await save(path.join(output, 'cinemas.json'), { cinemas, sources, today: days[0], lastDate: days.at(-1), generatedAt: timestamp(), refreshHours: 6 });
await save(path.join(output, 'status.json'), { generatedAt: timestamp(), days, sources, ...stats });
console.log(JSON.stringify(stats));
