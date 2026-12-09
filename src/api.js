export const staticData = import.meta.env.VITE_STATIC_DATA === 'true';
export const appBase = import.meta.env.BASE_URL;
const localToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());

export async function loadCatalog(signal) {
  const response = await fetch(`${appBase}${staticData ? 'data/cinemas.json' : 'api/cinemas'}`, { signal, cache: 'no-cache' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Katalog jest niedostępny.');
  if (staticData) {
    data.today = localToday();
    data.sources = data.sources.map(source => ({ ...source, status: source.status === 'ok' && Date.now() - Date.parse(source.updatedAt) > 8 * 3600000 ? 'stale' : source.status }));
  }
  return data;
}
export async function loadSchedule(cinema, date, signal) {
  const endpoint = staticData ? `data/schedules/${encodeURIComponent(cinema)}/${date}.json` : `api/schedule?cinema=${encodeURIComponent(cinema)}&date=${date}`;
  const response = await fetch(`${appBase}${endpoint}`, { signal, cache: 'no-cache' });
  if (!response.ok) throw new Error('Repertuar jest chwilowo niedostępny. Sprawdź stronę kina lub inny dzień.');
  const data = await response.json();
  if (data.unavailable) throw new Error('Nie udało się zaktualizować repertuaru tego kina. Sprawdź stronę źródła.');
  if (staticData && Date.now() - Date.parse(data.updatedAt) > 8 * 3600000) data.stale = true;
  return data;
}
