import { mkdir, writeFile } from 'node:fs/promises';
import { catalogs, schedules, today } from '../server/providers.js';

// Run locally where the public Multikino website permits automated requests.
// Store only the application's normalized public metadata, never cookies or tokens.
const cinemas = await catalogs.multikino();
const days = Array.from({ length: 7 }, (_, index) => {
  const date = new Date(`${today()}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + index);
  return date.toISOString().slice(0, 10);
});
const snapshot = { updatedAt: new Date().toISOString(), cinemas, schedules: {} };
let cursor = 0;
async function worker() {
  while (cursor < cinemas.length) {
    const cinema = cinemas[cursor++];
    for (const date of days) {
      const films = await schedules.multikino(cinema, date);
      snapshot.schedules[`${cinema.id}/${date}`] = { cinema, date, films, updatedAt: new Date().toISOString(), stale: false };
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
await mkdir('snapshots', { recursive: true });
await writeFile('snapshots/multikino.json', JSON.stringify(snapshot));
console.log(`Zapisano ${cinemas.length} kin Multikino i ${Object.keys(snapshot.schedules).length} repertuarów. Bez danych sesji.`);
