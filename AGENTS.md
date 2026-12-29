# rpg-site

- **Porównanie strony przed zmianą i po niej:** `./compare.sh WIKI` zamiast budowania obu stron ręcznie.
- **Repo jest publiczne:** żadnych sekretów, danych prywatnych ani treści kampanii (spoilerów MG); dane testowe tylko
  syntetyczne.
- **Zmiana działa na wszystkich wiki** od ich następnego buildu: różnica w wyglądzie lub treści strony musi być zamierzona
  i opisana w PR.
- **Jedna część testów** zamiast całości, gdy poprawiasz jedno miejsce: `platform test ./test.sh pages` (nazwy podaje błąd
  przy złej nazwie). Przed PR zawsze całość: `platform test`.
