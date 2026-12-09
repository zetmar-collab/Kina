# Kinowo

PWA po polsku do wyszukiwania kin po miejscowości i przeglądania repertuarów na komputerze i telefonie. React + Vite, serwer Node.js/Express. Bez kluczy API i kont użytkowników.

## Wersja publiczna — GitHub Pages

- Aplikacja: https://zetmar-collab.github.io/Kina/
- Repozytorium: https://github.com/zetmar-collab/Kina
- Workflow: `.github/workflows/pages.yml`, uruchamiany po zmianie `main`, ręcznie i co 6 godzin (`17 */6 * * *`, UTC).
- GitHub Actions pobiera katalog i repertuary na siedem kolejnych dni, buduje PWA i publikuje pliki JSON razem ze stroną. Nie wymaga osobnego hostingu backendu ani sekretów użytkownika.
- Godziny nie są pobierane na żywo przy każdym wejściu. Interfejs pokazuje czas pobrania. Harmonogram Actions może się opóźniać; dane starsze niż 8 godzin są oznaczane jako zapisane.
- Awaria pojedynczego źródła zachowuje poprzednie dane z oznaczeniem albo pokazuje niedostępność. Ostatnie udane dane są przenoszone pomiędzy uruchomieniami przez cache Actions.
- Status publikowanej paczki: `data/status.json` na stronie. Sesja gościa Multikina istnieje tylko w pamięci procesu pobierającego dane i nie trafia do opublikowanych plików.
- Service worker, manifest, ikony, linki i pobieranie danych obsługują podkatalog `/Kina/`.

Lokalna kompilacja takiej wersji:

```powershell
npm run data:export
npm run build:pages
npx vite preview --host 0.0.0.0
```

Otwórz `http://localhost:4173/Kina/`. Domyślną ścieżkę można zmienić zmienną `VITE_BASE_PATH`.

### Ograniczenie Multikina w GitHub Actions

Multikino zwraca stronę weryfikacji Cloudflare i HTTP 403 dla żądań z publicznych runnerów GitHuba. Nie obchodzimy tej blokady. W takim przypadku wersja Pages publikuje ostatni zapis repertuarów z `snapshots/multikino.json`, oznacza źródło jako nieaktualne i pokazuje czas pobrania. Linki do serwisu kina pozostają dostępne. Pozostałe trzy źródła odświeżają się przez Actions.

Zapis Multikina obejmuje wyłącznie siedem dat z chwili pobrania. Nie jest samoczynnie aktualizowany, dopóki operator blokuje runner. Poza zakresem zapisanych dat aplikacja pokaże niedostępność, a nie pusty lub wymyślony repertuar. Aby odświeżyć go z komputera mającego zwykły dostęp do publicznego serwisu:

```powershell
npm run data:multikino
git add snapshots/multikino.json
git commit -m "Update saved Multikino listings"
git push
```

Pełna automatyzacja także tego źródła wymaga dozwolonego przez operatora dostępu z serwera pobierającego dane lub oficjalnego API. Zapis zawiera tylko jawne metadane kin i seansów; nie zawiera cookies ani tokenów.

## Uruchomienie lokalnego serwera

Wymagany Node.js 22.12 lub nowszy.

```powershell
npm install
npm run dev
```

Otwórz http://localhost:5173. Serwer nasłuchuje na wszystkich interfejsach, więc podgląd telefonu w tej samej sieci jest dostępny pod `http://ADRES_IP_KOMPUTERA:5173` (zależnie od zapory systemowej). Instalacja PWA i service worker na telefonie wymagają HTTPS.

## Wersja produkcyjna

```powershell
npm run build
npm start
```

Opcjonalnie ustaw zmienną `PORT`. Wdrożenie wymaga serwera Node.js z dostępem do internetu oraz HTTPS, np. za reverse proxy. Sam katalog `dist` nie wystarczy: pobieranie repertuarów działa w backendzie. Można użyć dołączonego Dockerfile, publikując port 5173. GitHub Pages korzysta z osobnego trybu statycznego opisanego powyżej.

## Funkcje

- Miejscowości z podpowiedziami i wyszukiwanie bez polskich znaków.
- Wybór kina, filtrowanie sieci, siedem dni repertuaru i kalendarz do 30 dni.
- Tytuły, plakaty, czas trwania, godziny, formaty i linki do źródła; dostępność pól zależy od operatora.
- Wyszukiwanie filmu w wybranym repertuarze.
- Ulubione zapisane na urządzeniu i link do wybranego kina w adresie strony.
- Instalacja PWA, ikony 192/512, service worker w wersji produkcyjnej.
- Ostatnie pobrane repertuary dostępne offline z oznaczeniem zapisanych danych. Plakaty z serwerów operatorów nie są dostępne offline.

## Źródła i ograniczenia

| Źródło | Sposób pobierania | Zakres |
|---|---|---|
| [Klaps](https://klaps.space/kina) | Katalog HTML i dane JSON-LD ScreeningEvent na stronie kina | Seanse specjalne, nie pełen repertuar. Nie każde kino ma stronę szczegółów. |
| [Helios](https://helios.pl/) | Publiczne endpointy `api.helios.pl/api/v1/cinemas` i `cinemas/:id/screenings` | Filmy i seanse udostępnione przez operatora. Godzina otwiera repertuar kina. |
| [Multikino](https://www.multikino.pl/) | Endpointy serwisu `/api/microservice`, sesja gościa z cookies | Filmy, seanse i linki rezerwacji. Dane dostępu gościa wyłącznie w pamięci serwera. |
| [Cinema City](https://www.cinema-city.pl/) | `data-api-service/v1/quickbook/10103` | Kina z wydarzeniami, repertuar dzienny i linki rezerwacji. |

Integracje korzystają z endpointów stron internetowych, które mogą się zmienić; nie są to gwarantowane umową API. Brak seansów oznacza brak publikacji w źródle dla wybranej daty. Nie generujemy przykładowych filmów ani godzin. Link otwiera stronę operatora lub Klaps; zakup następuje w serwisie źródłowym. Przed publicznym wdrożeniem zweryfikuj warunki wykorzystania danych i materiałów graficznych operatorów.

Katalogi są buforowane przez 6 godzin, repertuary przez 10 minut. Backend zapisuje cache w `.cache/`, a w razie awarii pokazuje zapisany wynik z oznaczeniem. Każde źródło katalogu jest obsługiwane niezależnie. Cache serwera nie zawiera danych użytkowników. Ulubione i historia pobranych repertuarów pozostają w localStorage przeglądarki.

## Weryfikacja

```powershell
npm test
npm run build
```

Testy sprawdzają wyszukiwanie polskich nazw, odczyt katalogu, przypisanie seansów do lokalnego dnia i bezpieczne linki. Aktualny stan źródeł zwraca `GET /api/cinemas`; repertuar: `GET /api/schedule?cinema=helios-26&date=YYYY-MM-DD`. Nieprawidłowa data zwraca 400, nieznane kino 404, niedostępne źródło 502.
