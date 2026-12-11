# Finančný analytik

Osobná appka pre iPhone, ktorá spracuje výpisy z Tatra banky a ukáže, kam idú peniaze.

## Súkromie na prvom mieste

- Všetky dáta sú uložené **len v zariadení** (IndexedDB). Appka nemá server, nič neodosiela, nemá analytiku ani sledovanie a nikdy nežiada prihlasovacie údaje do banky.
- Všetky knižnice sú priamo v projekte, nič sa nenačítava z internetu. Bezpečnostné pravidlo (CSP) v `docs/index.html` navyše zakazuje akékoľvek spojenie mimo adresy appky.
- Do repozitára sa **nikdy** nenahrávajú skutočné výpisy, zálohy ani snímky obrazovky (stráži to `.gitignore`). Testovacie výpisy v `tests/data/` sú úplne vymyslené.

## Čo kde je

| Priečinok | Čo obsahuje |
|---|---|
| `docs/` | samotná appka – presne toto sa zverejní na GitHub Pages |
| `tests/` | automatické testy a vymyslené testovacie výpisy |
| `tools/` | pomocné skripty (lokálny server, ikony, príprava novej verzie) |

## Príkazy (na počítači, v priečinku projektu)

| Príkaz | Čo urobí |
|---|---|
| `npm install` | stiahne pomocné nástroje na testy (do appky sa nedostanú) |
| `npm start` | spustí appku na počítači na adrese localhost:8417 |
| `npm test` | spustí automatické testy |
| `npm run build` | po každej zmene v `docs/` pripraví novú verziu appky (offline súbory) |
| `npm run icons` | znova vytvorí ikony appky |
| `npm run fixtures` | znova vytvorí vymyslené testovacie výpisy (PDF) v `tests/data/` |
| `npm run vendor` | skopíruje knižnicu pdf.js do `docs/vendor/pdfjs/` (len pri jej aktualizácii) |

## Ako appka číta výpis

1. Výpis (PDF) vyberieš v appke Súbory. Súbor sa prečíta **priamo v telefóne** knižnicou pdf.js, ktorá je súčasťou appky.
2. Ak je PDF chránené heslom, appka si ho vypýta. Heslo použije len na otvorenie súboru a nikam ho neuloží.
3. Appka rozpozná pohyby (platby kartou, prevody, trvalé príkazy, výbery z bankomatu, poplatky) a ich počet a súčet porovná so súhrnom **SPOLU** na konci výpisu.
4. Platby, ktoré už v appke sú, preskočí – ten istý výpis môžeš importovať aj viackrát.
5. Z čísel účtov a kariet sa ukladajú len posledné 4 číslice. Meno, adresa, e-mail ani číslo klienta z hlavičky výpisu sa neukladajú.

Ak import skutočného výpisu nefunguje, appka ponúkne **Zobraziť štruktúru**: rozloženie výpisu, v ktorom sú
písmená nahradené znakom x a číslice znakom 9. Tento text neobsahuje osobné údaje a podľa neho sa dá čítanie opraviť.

## Ako appka triedi platby do kategórií

Všetko sa počíta priamo v zariadení – bez internetu a bez AI. Pri každej platbe platí prvé, čo sedí:

1. **Typ pohybu:** výber z bankomatu → Výber hotovosti, poplatok banke → Poplatky banke.
2. **Tvoje pravidlá:** keď platbe zmeníš kategóriu a zvolíš **Zapamätať**, appka si zapamätá text v názve obchodníka
   (napr. „Uber Eats“) alebo účet príjemcu či platiteľa (napr. tvoj sporiaci účet). Platí to aj pre budúce výpisy.
3. **Vstavané pravidlá** pre bežné obchody a služby (Tesco, Lidl, Billa, dm, Dr.Max, Slovnaft, Bolt, O2, Netflix, Alza…).
4. **Prijatá platba** → Príjem.

Platbu, ktorej kategóriu zmeníš ručne, appka sama nikdy nezmení. Platby bez kategórie nájdeš v **Kategórie → Nezaradené platby**.

## Prehľad, vyhľadávanie a postrehy

- **Prehľad** ukazuje za vybraný mesiac výdavky, príjmy a rozdiel, porovnanie s predchádzajúcim mesiacom, graf výdavkov
  podľa kategórií a obchodníkov, u ktorých míňaš najviac. Mesiac zmeníš šípkami alebo ťuknutím na jeho názov.
- Prevody medzi vlastnými účtami (kategórie typu „Neráta sa“) sa nerátajú ani do výdavkov, ani do príjmov.
  Peniaze vrátené na kartu znižujú výdavky svojej kategórie.
- Platba patrí do mesiaca podľa dátumu platby (nie podľa dňa, keď ju banka spracovala). Mesiac pred prvým importovaným
  výpisom preto obsahuje len pár platieb – appka ho označí ako **neúplný** a neporovnáva ho.
- **Postrehy** sa počítajú priamo v appke, bez AI:
  - kategórie, v ktorých výdavky stúpli aspoň o 20 € a zároveň o 25 % oproti predchádzajúcemu mesiacu,
  - pravdepodobné predplatné – rovnaký obchodník a podobná suma (najviac o 5 % iná) aspoň 2 mesiace po sebe, s ročným súčtom,
  - opakované drobné platby – aspoň 3 platby do 15 € u rovnakého obchodníka v jednom mesiaci,
  - výbery z bankomatu – na čo sa hotovosť minula, appka nevie.
- Ťuknutím na kategóriu, obchodníka alebo postreh sa otvoria príslušné **Platby**. Tam môžeš hľadať podľa obchodníka,
  mena, správy pre príjemcu, sumy (napr. 9,99) alebo dátumu a filtrovať podľa mesiaca a kategórie.

## Záloha a obnova

- **Pozor:** keď vymažeš ikonu appky z plochy, iPhone vymaže aj všetky jej dáta. Jediná ochrana je záloha.
- **Nastavenia → Zálohovať** vytvorí jeden súbor `financie-zaloha-RRRR-MM-DD.json` so všetkými dátami appky (platby,
  výpisy, kategórie, pravidlá). Na iPhone ťukni na **Uložiť zálohu** a v ponuke vyber **Uložiť do Súborov** – najlepšie
  na iCloud Drive, tam ju nájdeš aj po výmene telefónu. Na počítači sa súbor stiahne.
- Záloha **nie je zaheslovaná** a sú v nej tvoje platby, preto ju nikomu neposielaj. Meno, adresa, e-mail, číslo klienta
  ani celé čísla účtov a kariet v nej nie sú (appka ich vôbec neukladá).
- **Obnoviť zo zálohy** (v Nastaveniach a na úvodnej obrazovke prázdnej appky): appka najprv ukáže, čo v zálohe je,
  a až po potvrdení nahradí všetky dáta v appke obsahom zálohy. Ak súbor nie je v poriadku, v appke sa nič nezmení.
- Ak záloha ešte nie je alebo je staršia ako 30 dní, appka to pri otvorení (aj pri návrate do nej) pripomenie.
  Krížik pri pripomienke = pripomenúť neskôr (pri ďalšom spustení appky alebo o 12 hodín).
- **Vymazať všetky dáta** (v Nastaveniach) sa pýta dvakrát a predtým ponúkne zálohu. Súbory záloh v Súboroch zostanú.
- Zálohu z novšej verzie appky staršia verzia odmietne. Staršiu zálohu novšia verzia vždy obnoví (napr. aj po pridaní
  rozpočtov vo verzii 2).

## Vyskúšanie na počítači

`npm start` a otvor http://localhost:8417. Na skúšku importu sú v `tests/data/` vymyslené výpisy (heslo k zamknutému je v `tests/data/README.md`).

Ak máš na localhost:8417 vlastné dáta, vymyslené výpisy skúšaj radšej na adrese http://test.localhost:8417 – má samostatné
úložisko, takže sa testovacie platby nepomiešajú s tvojimi.
