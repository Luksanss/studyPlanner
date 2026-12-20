# felvrh

*fel* jako elektrotechnická fakulta, *vrh* jako rozvrh. Dříve Semester Planner V2; píše se vždy malými písmeny, jedním slovem.

Pro pokračování vývoje v novém chatu začni souborem [docs/handoff.md](docs/handoff.md).

Osobní plánovač studia Lékařská elektronika a bioinformatika na FEL ČVUT. Původní aplikace je uchovaná v `legacy/v1`; V2 je ve `frontend`.

## Spuštění

Vyžaduje aktuální Node.js (testy používají vestavěný TypeScript strip).

```sh
cd frontend
npm ci
npm run dev
```

`npm test` ověřuje import, opakování, kredity, skupiny, migraci a validaci záloh. `npm run build` kontroluje TypeScript a vytváří produkční aplikaci v `frontend/dist`.

## Nasazení

Každý push na `main` se nasadí sám, ruční krok není potřeba:

- **Vercel** (aplikace i `/api`): <https://felvrh.vercel.app>, přes napojení repozitáře. Původní adresa <https://semester-planner-eta.vercel.app> ukazuje na stejné nasazení, ale její data v prohlížeči jsou oddělená, takže plán z ní přeneseš zálohou (Nastavení → Záloha).
- **GitHub Pages**: <https://luksanss.github.io/studyPlanner/>, přes workflow `.github/workflows/ci.yml` po úspěšných testech a buildu. Pages jsou statické, takže `/api` volají na Vercelu (CORS povoluje jen Pages a adresy Vercelu).

Pull requesty a pushe prochází stejnými kontrolami: testy, build a lint.

## Import a používání

První spuštění má dva povinné kroky: jméno a import studijních výsledků. Přehled ani plán nejsou dostupné před úspěšným importem. Existující studium se otevře rovnou. Pro přenos mezi prohlížeči je dostupná i obnova zálohy obsahující výsledky.

1. V KOSu otevři **Studijní výsledky → Tisk studijních výsledků → Česky** a stáhni PDF.
2. V aplikaci klikni nahoře na **Nahrát nový výpis (PDF)**, vyber PDF, zkontroluj náhled a potvrď. Nové výsledky z KOSu se do aplikace dostanou jen takhle, žádné API známky nedává.
3. Zálohu (JSON) nebo export V1 obnovíš v **Nastavení → Záloha → Obnovit ze zálohy**. Semestry 1–4 z V1 se převedou na budoucí semestry 5–8.
4. V **Plánu** přetahuj předměty mezi semestry a zásobníkem: myší, na dotykové obrazovce podržením karty a z klávesnice mezerníkem a šipkami. Během přetahování je dole lišta se všemi semestry a zásobníkem, takže není potřeba scrollovat. Předmět jde přesunout i v jeho detailu. Přesuny mění jen plán, nikoli zápisy či výsledky v KOSu.
5. Kompletní zálohu (JSON) pro přenos do jiného prohlížeče stáhneš v **Nastavení → Záloha**.

PDF se zpracovává v prohlížeči. Rodné číslo z hlavičky se neukládá. Import kontroluje získané kredity proti součtu KOSu. Opakovaný import nahrazuje úplný výpis historie a zachovává plány a poznámky. Úspěšně dokončené opakované předměty se započítají jednou.

## Rozsah a limity

- Historie zápisů, známky, zápočty, kredity a průměry z výpisu.
- Čtyři budoucí semestry, varianty plánu, opakování a minima skupin P/PV/V.
- Obrazovky: **Přehled** (kredity, co řešit, tento semestr, semestry, podmínky plánu), **Plán** (semestry, zásobník, podmínky po plánu), **Výsledky**, **Poradce** a **Nastavení**.
- Práce 20 h týdně, týdenní limit si nastavuješ sám (výchozí stav je bez limitu), samostudium a délka výukové hodiny. Neznámé hodnoty jsou označené.
- Kontrola pravidel studia: 40 kreditů za rok (SZŘ ČVUT čl. 14), 20–40 zapsaných kreditů za semestr (FEL SD_2026_04), návaznosti předmětů a poslední pokus (SZŘ čl. 6).
- Lokální ukládání, export/import záloh, vrácení poslední změny. Změny z jiné otevřené karty se převezmou samy a nikdy se nepřepíšou.
- Údaje o předmětech (kredity, rozsah, zakončení, období, role v plánu, podmínky zápisu) z [Bílé knihy ČVUT](https://bilakniha.cvut.cz), veřejného katalogu generovaného z KOSu. Katalog se sám aktualizuje jednou denně, předmět lze přidat podle kódu. U předmětů je odkaz na výsledky Ankety.
- Volitelně osobní rozvrh z HUB FEL a termíny z Moodle FEL přes iCal odkazy (Nastavení → Kalendáře). Ukazují se na Přehledu v části Tento semestr a v detailu předmětu. Odkazy zůstávají jen v prohlížeči, mimo zálohu.
- **Poradce**: chat nad Claude API. Doporučuje předměty podle tvých výsledků, zájmů a sylabů a odpovídá podle studijních předpisů s citacemi. Ke zprávě jde přiložit obrázek nebo PDF (sponkou, vložením nebo přetažením, nejvýš 4 soubory a 3 MB); soubory zůstávají jen v tomhle prohlížeči a do zálohy nejdou. Lokálně (`npm run dev`) běží přes tvůj přihlášený Claude Code, s `ANTHROPIC_API_KEY` v `frontend/.env.local` přes Claude API. Na Vercelu a Pages potřebuje klíč v proměnných prostředí Vercelu; bez něj nabídne „Použít Claude Code na tomto počítači“ (odpovídá `npm run dev` na tvém počítači) a návod „Jak to spustit“ krok za krokem. Pošle tvoje předměty, známky a plán (bez jména).
- Účty a synchronizace mezi zařízeními přijdou později. KOSapi klient je připravený, data z něj čekají na přístup k FEL instanci (`frontend/.env.example`).

Data patří konkrétní adrese v konkrétním prohlížeči. Publikování aplikace je nesynchronizuje. Nový prohlížeč začíná prázdný a data získá importem.

Předloha pravidel: [BIO 2018](https://intranet.fel.cvut.cz/cz/education/bk/plany/pl30018325.html). Přiřazení ke svému studiu ověř v KOSu a potvrď v nastavení. Kontrola zahrnuje minima skupin, nikoli všechny návaznosti, maxima nebo započitatelnost volitelných kreditů. PDF neobsahuje všechny katalogové údaje; chybějící hodnoty jsou označené.

## Zdrojový kód

- `frontend/src/lib`: model, výpočty (`insights.ts`), import, ukládání a zdroje dat.
- `frontend/src/components`: obrazovky a dialogy; `frontend/src/styles`: jejich CSS (design systém je `src/index.css`).
- `frontend/server`: Bílá kniha, kalendáře, KOSapi, Poradce a přehled pravidel (`knowledge/rules.ts`). Obsluhu `/api/*` používá Vite dev server i Vercel funkce v `frontend/api`. Přehled zdrojů dat: [docs/data-sources.md](docs/data-sources.md). Testy obsahují pouze syntetická data. Osobní výpisy a zálohy nepatří do repozitáře.
