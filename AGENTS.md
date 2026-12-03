# rpg-site

Publiczne repo: wspólny kod strony Quartz dla wiki kampanii (`core/` = upstream Quartz v4, `shared/` = wspólne
komponenty i poprawki, `i18n/`, motyw startowy `theme/`), skrypt `build.sh` i reusable workflow
`.github/workflows/wiki.yml`, którym każda wiki buduje i wdraża swoją stronę na GitHub Pages. Opis warstw,
`site.json` i użycia w wiki: `README.md`. Plan: klima-kar/rpg-tools#47.

## Polecenia

```bash
platform test                      # test.sh w kontenerze: build motywu startowego na syntetycznej wiki + testy Quartza
platform up                        # podgląd syntetycznej wiki (tests/wiki + theme/); WIKI=../<wiki> platform up = inna wiki
./build.sh <wiki> [--out DIR]      # build wiki (w kontenerze, jak compose.dev.yml: node 22)
python3 compare-builds.py A B      # dwa buildy identyczne bajt w bajt (poza numerami explorer-N)?
```

## Zasady

- **Repo jest publiczne:** żadnych sekretów, danych prywatnych ani treści kampanii (spoilerów MG, plików prywatnego
  repo kampanii). Dane testowe tylko syntetyczne (`tests/wiki`).
- **`core/` to upstream:** kod w `core/quartz/` zostaje dosłowną kopią commita z `UPSTREAM`; zmiany idą do
  `shared/` (plik o tej samej ścieżce wygrywa). Bump upstream: `README.md` › Bumping upstream Quartz.
- **Zależności:** jeden lock `core/package-lock.json` dla wszystkich wiki; zmiana zależności to osobny PR
  z porównaniem buildów wiki z `.github/wikis.json` (job `wikis` w CI pokazuje różnicę w podsumowaniu).
- **Zmiana wyglądu lub treści strony wiki** (różnica w jobie `wikis`) musi być zamierzona i opisana w PR.
- `wiki.yml` wołają wiki z `@main`: zmiana wejść lub uprawnień wymaga poprawki wywołujących (wiki i szablonu
  `new-campaign` w rpg-tools) w tym samym cyklu. Żadnych tokenów poza `GITHUB_TOKEN`.
- Kod, nazwy i komentarze po angielsku; komentarze tylko `WHY:`, `TODO(#N)` i dyrektywy narzędzi.

## Proces

Gałąź `agent/<temat>` od świeżego `origin/main` → `platform test` → recenzja diffu → PR po polsku (co, dlaczego,
jak sprawdzone, ryzyko, wycofanie). Scala właściciel; scalenie zmienia strony wiki przy ich następnym buildzie
(najpóźniej nocny przebieg), wycofanie = revert.
