import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKlapsCatalog, parseKlapsSchedule, parseHeliosSchedule, normalize, canonicalCity } from '../server/providers.js';

test('Wyszukiwanie ignoruje wielkość liter i polskie znaki', () => {
  assert.equal(normalize('  ŁÓDŹ '), 'lodz');
  assert.equal(normalize('Bielsko-Biała'), 'bielsko-biala');
  assert.equal(canonicalCity('Gorzów Wlkp.'), 'Gorzów Wielkopolski');
});
test('Helios obejmuje zwykły repertuar i wydarzenia, bez podwójnego seansu', () => {
  const movie = { id: 1, title: 'Film testowy', duration: 90 };
  const ordinary = { timeFrom: '2026-12-09 18:00:00', moviePrint: { printType: '2D', speakingTypeLabel: 'Napisy' } };
  const data = { movies: { m1: movie }, screenings: { '2026-12-09': {
    m1: { screenings: [ordinary, { ...ordinary, timeFrom: '2026-12-09 20:00:00' }] },
    e1: { screenings: [{ timeFrom: ordinary.timeFrom, screeningMovies: [{ movie, moviePrint: ordinary.moviePrint }] }] }
  } } };
  const films = parseHeliosSchedule(data, { url: 'https://helios.pl/test' }, '2026-12-09');
  assert.equal(films.length, 1);
  assert.equal(films[0].sessions.length, 2);
  assert.deepEqual(films[0].sessions[0].labels, ['2D', 'Napisy']);
  assert.deepEqual(parseHeliosSchedule(data, {}, '2026-12-10'), []);
});
test('Katalog zachowuje miejscowość i kina bez linku, pomija duplikaty sieci', () => {
  const cinemas = parseKlapsCatalog('<section><h2><a>Łódź</a></h2><ul><li><a href="/kina/charlie">Charlie</a></li><li><span>Małe kino</span></li><li><span>Helios</span></li></ul></section>');
  assert.equal(cinemas.length, 2);
  assert.equal(cinemas[0].city, 'Łódź');
  assert.equal(cinemas[0].url, 'https://klaps.space/kina/charlie');
  assert.equal(cinemas[1].hasSchedule, false);
  assert.throws(() => parseKlapsCatalog('<html>Źródło zmieniło strukturę</html>'));
});
test('Seanse są przypisane do daty w Polsce i grupowane według filmu', () => {
  const events = [
    { '@type': 'ScreeningEvent', startDate: '2026-12-09T00:15:00+01:00', endDate: '2026-12-09T02:00:00+01:00', workPresented: { name: 'Film', url: 'https://klaps.space/filmy/film' }, url: 'https://klaps.space/seans/1' },
    { '@type': 'ScreeningEvent', startDate: '2026-12-09T18:00:00+01:00', workPresented: { name: 'Film' }, url: 'javascript:alert(1)' },
    { '@type': 'ScreeningEvent', startDate: '2026-12-10T18:00:00+01:00', workPresented: { name: 'Inny film' } }
  ];
  const films = parseKlapsSchedule(`<script type="application/ld+json">${JSON.stringify(events)}</script>`, '2026-12-09');
  assert.equal(films.length, 1);
  assert.equal(films[0].duration, 105);
  assert.deepEqual(films[0].sessions.map(s => s.time), ['00:15', '18:00']);
  assert.equal(films[0].sessions[1].url, 'https://klaps.space');
});
