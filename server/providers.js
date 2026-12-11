import * as cheerio from 'cheerio/slim';

export const normalize = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').trim();
export const canonicalCity = city => ({ 'gorzow wlkp.': 'Gorzów Wielkopolski', 'ostrow wlkp.': 'Ostrów Wielkopolski', 'grodzisk wlkp.': 'Grodzisk Wielkopolski', 'jastrzebie zdroj': 'Jastrzębie-Zdrój' }[normalize(city)] || city);
const slug = s => normalize(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const CC = 'https://www.cinema-city.pl/pl/data-api-service/v1/quickbook/10103';
const MULTI = 'https://www.multikino.pl/api/microservice';
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
export async function remote(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Kinowo/1.0)', Accept: 'application/json,text/html', ...options.headers }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Źródło odpowiedziało kodem ${response.status}`);
  return response;
}
const json = async (url, opts) => (await remote(url, opts)).json();
export function parseKlapsCatalog(html) {
  const $ = cheerio.load(html), result = [];
  $('section').each((_, section) => {
    const city = $(section).find('h2').first().text().trim();
    if (!city) return;
    $(section).find('li').each((_, li) => {
      const el = $(li).children().first(), name = el.text().trim(), href = el.attr('href');
      if (!name || /helios|multikino|cinema city/i.test(name)) return;
      result.push({ id: `klaps-${slug(city)}-${slug(name)}`, provider: 'klaps', name, city, url: href ? new URL(href, 'https://klaps.space').href : 'https://klaps.space/kina', hasSchedule: !!href, address: '' });
    });
  });
  if (!result.length) throw new Error('Zmieniona struktura katalogu Klaps');
  return result;
}
export const catalogs = {
  klaps: async () => parseKlapsCatalog(await (await remote('https://klaps.space/kina')).text()),
  helios: async () => {
    const { data } = await json('https://api.helios.pl/api/v1/cinemas');
    if (!Array.isArray(data)) throw new Error('Niepoprawny katalog Helios');
    return data.map(c => ({ id: `helios-${c.id}`, remoteId: c.id, provider: 'helios', name: c.header, city: c.location.city, address: c.location.street, url: `https://helios.pl/${slug(c.location.city)}/${c.slug}`, hasSchedule: true }));
  },
  'cinema-city': async () => {
    const { body } = await json(`${CC}/cinemas/with-event/until/${today()}?attr=&lang=pl_PL`);
    return body.cinemas.map(c => ({ id: `cinema-city-${c.id}`, remoteId: c.id, provider: 'cinema-city', name: `Cinema City ${c.displayName}`, city: c.addressInfo?.city || c.displayName.split(' - ')[0], address: c.addressInfo?.address1 || '', url: c.link, hasSchedule: true }));
  },
  multikino: async () => {
    const data = await json(`${MULTI}/showings/cinemas`);
    const cityNames = ['Gorzów Wielkopolski', 'Rumia', 'Warszawa', 'Poznań', 'Kraków', 'Elbląg', 'Wrocław', 'Pruszków', 'Tychy'];
    return data.result.flatMap(g => g.cinemas).map(c => ({ id: `multikino-${c.cinemaId}`, remoteId: c.cinemaId, provider: 'multikino', name: `Multikino ${c.cinemaName}`, city: cityNames.find(n => c.cinemaName.startsWith(n)) || c.cinemaName, address: '', url: c.whatsOnUrl, hasSchedule: true }));
  }
};
const safeUrl = (url, base) => {
  try { const u = new URL(url, base); return u.protocol === 'https:' ? u.href : base; } catch { return base; }
};
export function parseKlapsSchedule(html, date) {
  const $ = cheerio.load(html), events = [];
  function collect(value) {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') { if (value['@type'] === 'ScreeningEvent') events.push(value); else if (value['@graph']) collect(value['@graph']); }
  }
  $('script[type="application/ld+json"]').each((_, el) => { try { collect(JSON.parse($(el).text())); } catch { /* Other structured data is optional. */ } });
  const grouped = new Map();
  for (const e of events.filter(e => e.startDate?.startsWith(date))) {
    const title = e.workPresented?.name || e.name;
    if (!grouped.has(title)) grouped.set(title, { id: title, title, poster: e.image, genres: [], duration: e.endDate ? Math.round((new Date(e.endDate) - new Date(e.startDate)) / 60000) : null, url: safeUrl(e.workPresented?.url || e.url, 'https://klaps.space'), sessions: [] });
    grouped.get(title).sessions.push({ time: e.startDate.slice(11, 16), url: safeUrl(e.url, 'https://klaps.space'), labels: ['Seans specjalny'] });
  }
  return [...grouped.values()];
}
export function parseHeliosSchedule(data, c, date) {
  const grouped = new Map();
  for (const [key, group] of Object.entries(data?.screenings?.[date] || {})) for (const s of group.screenings || []) {
    const items = s.screeningMovies || (data.movies?.[key] ? [{ movie: data.movies[key], moviePrint: s.moviePrint }] : []);
    for (const sm of items) {
      const m = sm.movie; if (!m) continue;
      if (!grouped.has(m.id)) grouped.set(m.id, { id: String(m.id), title: m.title, poster: m.posterPhoto?.url, duration: m.duration, genres: m.genres?.map(g => g.name) || [], url: m.slug ? `${c.url}/filmy/${m.slug}-${m.id}` : `${c.url}/repertuar`, trailer: m.trailers?.[0]?.youtubeCode ? `https://www.youtube.com/watch?v=${m.trailers[0].youtubeCode}` : null, sessions: [] });
      const f = grouped.get(m.id), time = s.timeFrom.slice(11, 16), labels = [sm.moviePrint?.printType, sm.moviePrint?.speakingTypeLabel].filter(Boolean);
      if (!f.sessions.some(e => e.time === time && e.labels.join() === labels.join())) f.sessions.push({ time, labels, url: `${c.url}/repertuar` });
    }
  }
  return [...grouped.values()];
}
let multiToken, tokenUntil = 0, tokenPending;
async function getMultiToken() {
  if (multiToken && Date.now() < tokenUntil) return multiToken;
  if (!tokenPending) tokenPending = remote(`${MULTI}/auth/token`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://www.multikino.pl' }, body: '{}' }).then(async response => {
    const data = await response.json();
    const cookies = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    if (!data.result?.accessToken && !cookies.includes('microservicesToken=')) throw new Error('Nie udało się uzyskać dostępu do repertuaru Multikina');
    multiToken = data.result?.accessToken ? { Authorization: `Bearer ${data.result.accessToken}` } : { Cookie: cookies };
    tokenUntil = Date.now() + 5 * 60000; return multiToken;
  }).finally(() => { tokenPending = null; });
  return tokenPending;
}
export const schedules = {
  klaps: async (c, date) => c.hasSchedule ? parseKlapsSchedule(await (await remote(c.url)).text(), date) : [],
  'cinema-city': async (c, date) => {
    const { body } = await json(`${CC}/film-events/in-cinema/${c.remoteId}/at-date/${date}?attr=&lang=pl_PL`);
    return body.films.map(f => ({ id: f.id, title: f.name, poster: f.posterLink, duration: f.length, genres: [], url: f.link, trailer: f.videoLink, sessions: body.events.filter(e => e.filmId === f.id && e.businessDay === date).map(e => ({ time: e.eventDateTime.slice(11, 16), labels: e.attributeIds.filter(a => ['2d', '3d', 'imax', '4dx', 'dubbed', 'subbed', 'vip'].includes(a)).map(a => ({ dubbed: 'Dubbing', subbed: 'Napisy' }[a] || a.toUpperCase())), url: safeUrl(e.bookingLink, c.url), soldOut: e.soldOut })) })).filter(f => f.sessions.length);
  },
  helios: async (c, date) => {
    const { data } = await json(`https://api.helios.pl/api/v1/cinemas/${c.remoteId}/screenings`);
    if (!data?.screenings || !data?.movies) throw new Error('Zmieniona struktura repertuaru Helios');
    return parseHeliosSchedule(data, c, date);
  },
  multikino: async (c, date) => {
    const url = `${MULTI}/showings/cinemas/${c.remoteId}/films?showingDate=${date}&isSessionIncluded=true&isSessionAttributesIncluded=true`;
    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
      try { response = await json(url, { headers: await getMultiToken() }); break; }
      catch (error) { tokenUntil = 0; if (attempt || !error.message.includes('401')) throw error; }
    }
    if (!Array.isArray(response?.result)) throw new Error('Niepoprawny repertuar Multikina');
    return response.result.map(f => ({ id: f.filmId, title: f.filmTitle, poster: f.posterImageSrc, duration: f.runningTime || f.duration, genres: (f.genres || []).map(g => typeof g === 'string' ? g : g.name).filter(Boolean), url: f.filmUrl || c.url, sessions: (f.showingGroups || []).flatMap(g => g.sessions || []).filter(s => s.startTime?.startsWith(date)).map(s => ({ time: s.startTime.slice(11, 16), labels: (s.attributes || []).filter(a => ['Language', 'Session'].includes(a.attributeType) && a.shortName).map(a => a.shortName), url: safeUrl(s.bookingUrl, 'https://www.multikino.pl'), soldOut: s.isSoldOut || !s.isBookingAvailable, price: s.formattedPrice })) })).filter(f => f.sessions.length);
  }
};
