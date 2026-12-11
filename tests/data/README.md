# Vymyslené testovacie výpisy

Tieto PDF sú **úplne vymyslené** (meno, adresa, IBAN-y, karta aj sumy). Slúžia na automatické testy
a na vyskúšanie importu v appke. Vytvára ich príkaz `npm run fixtures` – ručne ich neupravuj.

| Súbor | Čo obsahuje |
|---|---|
| `vymysleny-vypis-2026-10.pdf` | október 2026, 26 platieb, 6 strán |
| `vymysleny-vypis-2026-11.pdf` | november 2026, 13 platieb, 4 strany |
| `vymysleny-vypis-2026-11-heslo.pdf` | ten istý november, ale chránený heslom |

Heslo k zamknutému výpisu: `vzor-2026` (len pre tento vymyslený súbor).

Do tohto priečinka **nikdy nedávaj skutočné výpisy** – do repozitára smú len súbory, ktorých názov začína `vymysleny-`.
