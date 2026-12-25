---
name: verify
description: Sprawdza zmianę w Overtide, zanim trafi do commita. Testy, typy i lint, prawdziwe API na bazie w pamięci z atrapą Redmine oraz testy Playwright interfejsu. Używaj po każdej zmianie w apps i packages.
---

# Weryfikacja zmiany w Overtide

Wymagania: Bun i `bun install`. Testy interfejsu potrzebują przeglądarki: `bunx playwright install chromium` w `apps/web`. Bez pliku `.env` i bez dostępu do Redmine.

## Którą ścieżkę wybrać

| Zmiana | Ścieżka |
|---|---|
| funkcja w `packages/shared` albo moduł API pokryty testem | szybka |
| synchronizacja, saldo, odbiory, trasy API, schemat bazy | szybka i API na atrapie |
| `apps/web` | szybka i Playwright |
| przed otwarciem PR | wszystko |

## Szybka

Polecenia są niezależne, uruchom je równolegle:

```bash
(cd apps/api && bun test)
(cd packages/shared && bun test)
(cd apps/web && bunx vitest run)
(cd apps/web && bunx tsc --noEmit)
bun run typecheck
bun run lint
```

## API na atrapie Redmine

```bash
bun .claude/skills/verify/smoke.mjs
```

Skrypt uruchamia prawdziwe API we własnym procesie, na bazie w pamięci i bez portu, z atrapą Redmine zamiast prawdziwej instancji. Atrapa odrzuca każde żądanie, którego nie zna. Skrypt synchronizuje dane, liczy saldo, próbuje odebrać za dużo godzin, tworzy poprawny odbiór, sprawdza zapisy, które dotarły do atrapy, i ponawia synchronizację tych samych danych. Zegar scenariusza stoi na 22.04.2026.

Przy zmianie reguł salda albo odbiorów dopisz do skryptu przypadek, który przed zmianą dawał inny wynik.

## Interfejs

W `apps/web`:

```bash
CI=1 bunx playwright test
```

`CI=1` jest konieczne. Bez niego Playwright podłącza się do aplikacji już działającej na portach 8787 i 5173, czyli do prawdziwych danych użytkownika. Jeśli porty są zajęte, nie zamykaj cudzego procesu: powiedz o tym użytkownikowi.

Zmieniony ekran obejrzyj na zrzucie, w szerokości komputera i telefonu.

## Czego nie robić

- Nie uruchamiaj `dev.cmd`: zamyka wszystkie procesy node i bun na komputerze, także cudze.
- Nie uruchamiaj API z prawdziwym plikiem `.env` w ramach weryfikacji. Utworzenie odbioru zapisuje wtedy zgłoszenie i czas w Redmine.

## Co napisać w podsumowaniu

Liczba testów w każdym pakiecie, wynik typów i lintu, wynik `smoke.mjs` i Playwright oraz to, czego nie uruchomiono.

## Na czym sprawdzono ten przepis

2026-12-25, Windows 11, commit `53055e0` (ostatnia zmiana: testy odbiorów nadgodzin): API 96 z 96, shared 33 z 33, web 6 z 6, typy i lint bez błędów, `smoke.mjs` 12 z 12 kontroli, Playwright 5 z 5 w 55 s.
