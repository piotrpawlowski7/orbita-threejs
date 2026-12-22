# ZAMROK (dawniej Twierdza HD) — symulacje i grafiki

Reguły gry w `zamrok/index.html` (między `CORE-START` a `CORE-END`) nie używają przeglądarki, więc da się je testować w Node.

| Skrypt | Do czego |
|---|---|
| `golden.mjs` | tryb Basic musi grać identycznie jak w commicie `6a7099e` (120 gier, 1440 fal) |
| `skills.mjs` | testy zasad Advanced: czary, moce bossów, wrogowie, wieże, mapy 11–13, gwiazdki, wyzwanie dnia, zapis gry |
| `tune.mjs [mapy] [gry]` | dobiera życie wrogów na mapach Advanced; `FIX=1` tylko mierzy obecne wartości |
| `compare.mjs` | sprawdza, czy żadna specjalizacja ani nowa wieża nie dominuje |
| `modes.mjs` | długość Trybu kart i Maratonu bossów; `CARDS=all` mierzy siłę każdej karty |
| `mapdraw.mjs` | podgląd układu mapy w terminalu |
| `lang.mjs` | sprawdza, czy każdy napis ma angielską wersję i czy słownik nie ma zbędnych wpisów |
| `ship.sh <plik z opisem>` | testy, commit, push i sprawdzenie żywej strony |
| `art/` | prompty i konwersja grafik (klucz Gemini tylko przez `--env-file`, nigdy w repo) |
