// Study-rules digest for the advisor, served by the get_rules tool (server/advisor.ts) and
// parsed by ./digest.ts. Written in our own words from the official texts listed under
// "Zdroje", checked against them on 2026-12-12. It is a digest, not a copy: quote at most a
// short phrase where the wording matters, and never paste the full regulations into the repo.
//
// Format: Markdown in a string, so the Vite dev server, Vercel functions and the Node tests all
// import it the same way (no file reads at runtime). Each "## Title {#id}" section is one
// get_rules topic. Every rule ends with its exact citation in [[...]]; a citation must start
// with one of the short names in "Zdroje", because the app turns those prefixes into links
// (RULE_DOCUMENTS in src/lib/advisor.ts). Mark anything inferred rather than stated as
// "(odvozeno)". When a regulation changes, update the rule, its citation and the validity date
// in "Zdroje", and keep pinnedRules() in src/lib/advisor.ts and yearChecks() in
// src/lib/insights.ts in step. Do not use backticks or "${" inside the text.

export const RULES_DIGEST = `# Pravidla studia na FEL ČVUT (výtah pro bakalářský program BIO/LEB)

Výtah platí pro bakalářské prezenční studium na FEL ČVUT, studijní plán Lékařská elektronika a bioinformatika 2018. Stav předpisů k 12. 12. 2026. Kde výtah něco neuvádí, nedomýšlej to a odkaž na studijní oddělení.

## Kredity za semestr a akademický rok {#kredity}

- Obvyklá zátěž je 30 kreditů za semestr a 60 za akademický rok; 1 kredit odpovídá 1/60 průměrné roční zátěže. [[SZŘ čl. 5 odst. 1]]
- Minimum získaných kreditů pro pokračování v bakalářském studiu: 15 za první semestr, 30 za první akademický rok a 40 za každý další akademický rok (2 semestry). Pokud student část roku nebyl studentem programu (přerušení, přestup), stačí za takový rok 20. [[SZŘ čl. 14 odst. 4]]
- Do minima se počítají jen kredity za předměty studijního plánu programu, ve kterém je student zapsán. [[SZŘ čl. 14 odst. 4]]
- Volitelné předměty se do minima započítají jen v rozsahu, který určuje akreditace programu. [[SD FEL 2026/04 čl. 2.3.2]] Plán BIO 2018 předepisuje 10 kreditů z volitelných předmětů. [[Plán BIO 2018]]
- Kredity za uznané předměty se nepočítají do semestru ani roku, ve kterém byly uznány, jen do celkového součtu za studium. [[SZŘ čl. 14 odst. 6]]
- Kontrola probíhá za úseky daného studijního plánu (semestr, akademický rok, blok). Kdo nezíská ani minimum, tomu se studium ukončuje pro nesplnění požadavků. [[SZŘ čl. 14 odst. 7]]
- **Výjimka z minima 40 kreditů:** jiný počet kreditů může stanovit děkan, a to (a) v rámci individuálního studijního plánu nebo uznávání podle čl. 13 odst. 9 až 11, nebo (b) když studentovi v daném akademickém roce chybí do celkového počtu kreditů za celé studium (u bakaláře 180) méně než 40 kreditů. Je to možnost děkana („může stanovit“), ne automatický nárok. [[SZŘ čl. 14 odst. 5]]
  - Častý omyl: výjimka se neváže na „méně než 20 povinných kreditů“, ale na méně než 40 kreditů chybějících do celkových 180 kreditů.
- **Závěr studia na FEL:** studentovi, kterému chybí jen předmět Bakalářská práce a případně další předměty vypsané v daném semestru, dohromady s bakalářskou prací nejvýše 30 kreditů, se pro postup do dalšího ročníku stanoví povinnost získat v tom akademickém roce aspoň 2/3 součtu kreditů všech zapsaných předmětů, je-li tato hodnota nižší než 40. Kredity za neúspěšně zapsanou bakalářskou práci se do součtu nepočítají. Kdo minimum nesplní, tomu se studium ukončí. [[Vyhl. FEL 4/2016 bod 2]] Totéž opakuje vyhláška k zápisu do ZS 2026/27. [[Vyhl. FEL 11/2026 pozn. 2]]
- Starší vyhláška FEL formuluje podobné pravidlo pro studenty, kterým chybí předměty za méně než 20 kreditů (bez bakalářské práce): neřeší individuální studijní plán, zapíšou si všechny chybějící vypsané předměty a pro postup musí získat 2/3 zapsaných kreditů. Při rozporu má přednost novější úprava (odvozeno). [[Vyhl. FEL 5/2009]]
- Ke vstupu do rozvrhu a uzavření zápisu do ZS 2026/27 bylo nutné mít minimum kreditů pro pokračování (1. ročník 30, ostatní 40) a absolvované všechny povinné a povinně volitelné předměty zapsané podruhé. [[Vyhl. FEL 11/2026 bod 2B]]
- Kvůli prospěchovému stipendiu fakulta doporučuje zapisovat aspoň 30 kreditů za semestr; podmínky stipendia výtah nepokrývá. [[Vyhl. FEL 11/2026 bod 1]]

## Zápis předmětů {#zapis}

- Od 2. semestru bakalářského studia si student musí zapsat předměty studijního plánu aspoň za 20 kreditů a zároveň aspoň jeden povinný předmět, pokud mu nějaký k zápisu zbývá. [[SD FEL 2026/04 čl. 2.1.2]]
- Výjimky z minima 20 kreditů: [[SD FEL 2026/04 čl. 2.1.2]]
  - student, který už má zápočet z bakalářské práce a chybí mu z předmětů vypsaných v semestru méně než 20 kreditů, si zapíše jen tyto chybějící předměty;
  - student, kterému chybí jen bakalářská práce a případně další předměty vypsané v semestru, dohromady s bakalářskou prací nejvýše 30 kreditů, si zapíše bakalářskou práci a všechny tyto předměty. Kdo ještě nemá absolvovaný projektový předmět svého plánu, bakalářskou práci zapisovat nemusí.
  - Je-li v těchto případech zapsáno méně než 20 kreditů, o individuální studijní plán se nežádá. [[Vyhl. FEL 4/2016 bod 2]]
- Přednostně se zapisují dosud nezapsané nebo nesplněné povinné a povinně volitelné předměty, které doporučený průchod řadí do aktuálního nebo dřívějšího semestru. [[SD FEL 2026/04 čl. 2.1.3]]
- Předběžným zápisem lze vyznačit předměty nejvýše za 40 kreditů. Kdo si předmět předběžně nezapíše, dostane ho v řádném zápisu jen při volné kapacitě; při převisu rozhoduje vedoucí katedry a přednost mají studenti, pro které je předmět povinný. [[SD FEL 2026/04 čl. 2.1.4]]
- Strop 40 kreditů za semestr platí i v řádných zápisech. [[Vyhl. FEL 13/2026]] K uzavření zápisu do ZS 2026/27 musel být součet zapsaných kreditů 20 až 40. [[Vyhl. FEL 11/2026 bod 2B]]
- Pořadí při převisu: nejdřív studenti, kterým je předmět povinný nebo povinně volitelný, pak volitelný, nakonec ti, v jejichž plánu předmět není. [[Vyhl. FEL 13/2026 pozn. 2]]
- Předmět, který si student sám zapsat nemůže (není v jeho plánu), může zapsat studijní oddělení se souhlasem proděkana; počítá se pak jako volitelný. [[Vyhl. FEL 13/2026]]
- Předmět s nesplněnou prerekvizitou nebo korekvizitou si student sám nezapíše; zapsat ho může jen studijní oddělení se souhlasem vedoucího katedry a proděkana. [[Vyhl. FEL 11/2026 bod 2B]]
- Do dvou týdnů od začátku výuky lze zapsané předměty na žádost zrušit nebo přes studijní oddělení přidat (při volné kapacitě). [[SD FEL 2026/04 čl. 2.1.5]] Po konci období zápisů jsou zapsané předměty závazné; zrušit je jde jen výjimečně ze závažných důvodů se souhlasem proděkana. [[SD FEL 2026/04 čl. 2.1.6]]
- Bakalář si magisterský předmět smí zapsat jen výjimečně a jen tak, aby jeho kredity šly nad rámec 180 kreditů potřebných k absolvování. [[Vyhl. FEL 11/2026 bod 1]]
- Kdo se v určeném termínu nezapíše a do pěti dnů se písemně neomluví, tomu se studium ukončuje. [[SZŘ čl. 13 odst. 4]]
- Za nastavení své kreditové zátěže odpovídá student sám, pokud splnil podmínky zápisu. [[SZŘ čl. 13 odst. 12]]

## Opakovaný zápis a poslední pokus {#opakovani}

- Předmět, který student řádně neukončil, si může zapsat podruhé; každý předmět nejvýše dvakrát. [[SZŘ čl. 6 odst. 3]] [[SZŘ čl. 6 odst. 5]]
- Za druhý zápis se počítá i zápis téhož předmětu v jiném jazyce, formě nebo programu a zápis předmětu, který je v plánu označen jako rovnocenný nebo náhradní. [[SZŘ čl. 6 odst. 4]] Varianty předmětu (hlavně jazykové) se počítají jako tentýž předmět. [[SD FEL 2026/04 čl. 2.3.1]]
- Pokud student ani při druhém zápisu povinného nebo povinně volitelného předmětu nezíská zápočet, nebo předmět řádně neukončí, studium se ukončuje. [[SZŘ čl. 9 odst. 3]] [[SZŘ čl. 10 odst. 5]]
- Výjimka: když student už před začátkem semestru, ve kterém si povinně volitelný předmět zapisuje, splnil minimální počet povinně volitelných předmětů i kreditů, posuzuje se tento předmět jen jako volitelný. [[SZŘ čl. 9 odst. 3]] [[SZŘ čl. 10 odst. 5]]
- Děkan může na žádost výjimečně povolit druhý zápis už splněného předmětu; první výsledek se pak změní na F. [[SZŘ čl. 6 odst. 3]]
- Mezifakultní přestup děkan nepovolí mimo jiné tomu, kdo neukončil povinný nebo povinně volitelný předmět zapsaný podruhé. [[SZŘ čl. 15 odst. 6]]

## Zápočty, zkoušky a opravné termíny {#zkousky}

- Předmět končí zápočtem, klasifikovaným zápočtem, zkouškou, nebo zápočtem a zkouškou; u kombinace je zápočet podmínkou pro zkoušku. [[SZŘ čl. 6 odst. 1]] Kredity student získá řádným ukončením: zápočtem, nebo známkou A až E. [[SZŘ čl. 6 odst. 2]]
- Požadavky na zápočet musí být zveřejněny nejpozději do konce prvního týdne výuky. [[SZŘ čl. 9 odst. 1]] Proti neudělení zápočtu lze do 5 pracovních dnů požádat vedoucího katedry o přezkoumání; jinou opravnou možnost v semestru student nemá. [[SZŘ čl. 9 odst. 3]]
- Po hodnocení F u zkoušky má student opravný termín. Druhý opravný termín je možný, jen pokud počet druhých opravných termínů ze všech předmětů za celé studium nepřekročí dvojnásobek počtu let standardní doby studia (u tříletého bakaláře tedy 6, odvozeno). Další termín už není. [[SZŘ čl. 10 odst. 4]]
- Nepřijatý výsledek zkoušky se hodnotí F; k předchozím neúspěšným termínům se v opravném termínu nepřihlíží. [[SZŘ čl. 10 odst. 7]]
- Kdo se na přihlášenou zkoušku nedostaví a předem se neomluví nebo neodhlásí, dostane F. Opožděnou omluvu lze uznat jen ze závažných důvodů do 5 pracovních dnů. [[SZŘ čl. 10 odst. 8]]
- Na žádost studenta nebo zkoušejícího se opravná zkouška koná před tříčlennou komisí. [[SZŘ čl. 10 odst. 9]]
- Předmět musí být ukončen do konce zkouškového období; děkan může ze závažných důvodů povolit zkoušku později, nejvýš o jeden semestr. [[SD FEL 2026/04 čl. 2.2]]
- Stupnice: A (1), B (1,5), C (2), D (2,5), E (3), F (4). [[SZŘ čl. 11 odst. 1]] Vážený průměr se počítá z předmětů zakončených zkouškou nebo klasifikovaným zápočtem, vážených kredity. [[SZŘ čl. 12 odst. 1]] „Prospěl s vyznamenáním“ znamená u bakaláře celkový vážený průměr nejvýše 1,50 a státnici celkově za A. [[SZŘ čl. 18 odst. 2]]

## Doba studia, přerušení a poplatky {#doba}

- Maximální doba bakalářského studia je dvojnásobek standardní doby studia; na FEL to je 6 let včetně státní závěrečné zkoušky. [[SZŘ čl. 3 odst. 8]] [[SD FEL 2025/01 čl. 6.4]]
- Do doby studia se počítají i všechna přerušení (kromě uznané doby rodičovství). [[SZŘ čl. 3 odst. 7]] Překročení maximální doby znamená ukončení studia; děkan ji může na žádost výjimečně jednou prodloužit o 8 měsíců. [[SZŘ čl. 3 odst. 9]]
- Standardní doba programu BIO/LEB je podle akreditace; akreditační spis výtah nemá. Z maximální doby 6 let (dvojnásobek) a ze standardního zápisu bakalářky do 6. semestru vyplývá 3 roky (odvozeno). [[SD FEL 2025/01 čl. 6.4]] [[SD FEL 2025/01 čl. 3.4]]
- Poplatek za delší studium se platí, když studium trvá déle než standardní doba plus jeden rok, za každých dalších započatých šest měsíců. Do doby se počítají i dřívější bakalářská a magisterská studia na veřejných VŠ, která neskončila řádně. [[Statut ČVUT čl. 11 odst. 1]] U tříletého programu tedy poplatek začíná po 4 letech studia (odvozeno).
- Pro akademický rok 2026/27 je poplatek 24 200 Kč za každých započatých 6 měsíců u programu s koeficientem ekonomické náročnosti 1,00; vyšší koeficienty mají vyšší částku. Koeficient programu LEB výtah nemá. [[Poplatky ČVUT 2026/27]]
- Přerušení povoluje děkan na písemnou žádost podanou před začátkem semestru; trvá nejméně jeden semestr. Nelze ho povolit, pokud je důvodná obava, že po návratu bude studium ukončeno. [[SZŘ čl. 13 odst. 5]] [[SZŘ čl. 13 odst. 6]] Kromě závažných, hlavně zdravotních důvodů lze přerušit až po úspěšném prvním roce. [[SZŘ čl. 13 odst. 7]]
- Individuální studijní plán může děkan povolit na písemnou žádost podanou aspoň 30 dní před začátkem akademického roku (kromě nečekaných zdravotních důvodů); maximální doba studia se tím nemění a neplnění ISP vede k ukončení studia. [[SZŘ čl. 13 odst. 9]] FEL uvádí jako důvod např. dlouhodobou nemoc; zpětně na konci semestru se ISP zpravidla nepovoluje, žádá se hned, jak problém nastane. [[Vyhl. FEL 5/2009]]

## Bakalářská práce a státní závěrečná zkouška {#szz}

- Státní závěrečná zkouška (SZZ) má dvě části: obhajobu bakalářské práce a odbornou zkoušku z tematických okruhů programu. [[SZŘ čl. 16 odst. 3]] [[SD FEL 2025/01 čl. 1.3]] Podmínky připuštění a okruhy dává dokumentace programu, kterou výtah nemá. [[SZŘ čl. 16 odst. 6]]
- Téma bakalářské práce si student vybere nejpozději před začátkem řádných zápisů do semestru, ve kterém chce studium dokončit (standardně před zápisem do 6. semestru). Téma zpravidla navazuje na semestrální projekt. [[SD FEL 2025/01 čl. 3.4]] Zadání platí tři semestry; pak lze výjimečně žádat o prodloužení. [[SD FEL 2025/01 čl. 3.6]]
- Předmět Bakalářská práce se zapisuje v semestru, kdy student počítá s dokončením studia, a jen když je práce v KOSu ve stavu „Schvalování zadání“ nebo „Zadána“. [[SD FEL 2025/01 čl. 3.8]] Práce se odevzdává v semestru zápisu v termínu časového plánu. [[SD FEL 2025/01 čl. 3.10]]
- Kdo práci po prvním zápisu neodevzdá, zapíše si předmět podruhé. Po druhém zápisu lze výjimečně předem žádat o náhradní termín odevzdání. Kdo neodevzdá ani po druhém zápisu, tomu se studium ukončuje. [[SD FEL 2025/01 čl. 3.10]] [[SD FEL 2025/01 čl. 3.11]] [[SZŘ čl. 16 odst. 4]] [[Vyhl. FEL 4/2016 bod 3]]
- Ke státnici se student přihlásí v KOSu v termínu časového plánu a nejpozději tři pracovní dny před prvním dnem termínu státnic musí mít splněný a v KOSu uzavřený studijní plán. [[SD FEL 2025/01 čl. 4.1]] Splněným plánem se rozumí aspoň 180 kreditů a všechny předměty plánu včetně zápočtu z bakalářské práce. [[Vyhl. FEL 4/2016 bod 1]]
- SZZ musí student složit (i s opakováním) do 1,5 roku od splnění všech ostatních požadavků; tím dnem je poslední den zkouškového období posledního semestru, kdy měl zapsané předměty plánu. Zároveň musí stihnout maximální dobu studia. [[SZŘ čl. 16 odst. 9]] [[SZŘ čl. 16 odst. 10]]
- SZZ nebo její část lze opakovat jen jednou; opakuje se jen část hodnocená F. Při F z obhajoby je podmínkou přepracování práce. F i v opakované SZZ znamená ukončení studia. [[SZŘ čl. 17 odst. 1]] [[SZŘ čl. 17 odst. 5]] [[SZŘ čl. 17 odst. 6]]
- Termíny 2026/27: přihláška k bakalářské SZZ do 30. 11. 2026 (zimní termín) a do 30. 4. 2027 (letní); odevzdání bakalářské práce do 5. 1. 2027 a do 21. 5. 2027; bakalářské státnice 25. 1. až 5. 2. 2027 a 8. až 18. 6. 2027; opravný termín odborné části 30. 8. až 3. 9. 2027. [[Časový plán FEL 2026/27]] Časový plán 2027/28 výtah nemá.

## Povinně volitelné a volitelné předměty {#volitelne}

- Plán BIO 2018: povinné předměty 126 kreditů (25 předmětů), bakalářská práce 20 kreditů, zkouška z angličtiny (2 předměty, 0 kreditů); povinně volitelné „Povinně volitelné předměty“ aspoň 14 kreditů (nejvýš 86) a aspoň 3 předměty; „Programování“ aspoň 6 kreditů (nejvýš 12), 1 až 2 předměty; „Úvod do inženýrství“ aspoň 4 kredity (nejvýš 8), 1 až 2 předměty; z volitelných předmětů 10 kreditů; celkem 180 kreditů. [[Plán BIO 2018]]
- Volitelné předměty se do minima kreditů pro pokračování počítají jen v rozsahu akreditace (u BIO 2018 tedy 10 kreditů, odvozeno z plánu). [[SD FEL 2026/04 čl. 2.3.2]]
- Studijní plán určuje, ve kterém semestru se předmět obvykle vypisuje. [[SZŘ čl. 4 odst. 4]] Skutečné vypsání se ověřuje v KOSu.
- Povinně volitelný předmět zapsaný po splnění minima skupiny se pro kontrolu studia posuzuje jako volitelný (viz Opakovaný zápis). [[SZŘ čl. 10 odst. 5]]
- Volitelné předměty jiných fakult ČVUT nebo jiných univerzit: buď předběžný zápis v KOSu a potvrzení na studijním oddělení FEL, nebo žádost přes studijní referentku proděkanovi FEL se souhlasem cílové fakulty; předmět se pak uzná jako volitelný. [[Vyhl. FEL 2/2015]]
- Tělesná výchova je ve všech programech nepovinná; TV-V1 za 1 kredit lze zapisovat opakovaně. [[Vyhl. FEL 13/2026 pozn. 1]]

## Uznávání předmětů {#uznavani}

- Děkan může na žádost uznat úsek studia nebo jednotlivé předměty, pokud od jejich splnění neuplynulo víc než pět let; uznání může podmínit rozdílovou zkouškou. [[SZŘ čl. 13 odst. 10]]
- FEL z předchozího studia uznává předměty hodnocené A až C (1 až 2) nebo zakončené zápočtem; D a E jen při přestupu v rámci FEL nebo z jiné fakulty ČVUT. Předměty FEL se uznávají v roli, jakou mají v aktuálním plánu; jiné zpravidla jako volitelné, pokud vedoucí katedry nedoporučí jinou roli. Po úspěšně ukončeném studiu stejného typu lze uznat nejvýš 40 % kreditů, z celoživotního vzdělávání nejvýš 60 %. Rozhoduje proděkan. [[Vyhl. FEL 8/2026]]
- Kredity uznaných předmětů se nepočítají do minima za semestr nebo rok, ve kterém byly uznány. [[SZŘ čl. 14 odst. 6]] [[Vyhl. FEL 8/2026]]
- Předměty ze zahraničního výjezdu se uznávají, pokud obsahem odpovídají programu; rozhoduje děkan. [[SZŘ čl. 13 odst. 11]]

## Termíny akademického roku 2026/27 {#terminy}

- Zimní semestr 21. 9. 2026 až 14. 2. 2027: výuka do 10. 1. 2027, zkouškové období 11. 1. až 12. 2. 2027 (zápočty i zkoušky nejpozději 12. 2. 2027). [[Časový plán FEL 2026/27]]
- Předběžné zápisy do letního semestru proběhly 9. až 20. 11. 2026 (posunuto kvůli výpadku IS). [[Vyhl. FEL 13/2026]] Řádné zápisy do letního semestru 25. 1. až 15. 2. 2027; vlastní vyhláška k nim k 12. 12. 2026 ještě nevyšla. [[Vyhl. FEL 13/2026]] [[Časový plán FEL 2026/27]]
- Letní semestr 15. 2. až 27. 6. 2027: výuka do 23. 5. 2027, zkouškové 24. 5. až 25. 6. 2027, opravný týden 30. 8. až 3. 9. 2027. [[Časový plán FEL 2026/27]]
- Předběžné zápisy do zimního semestru 2027/28: 12. až 23. 4. 2027; zápisy vyšších ročníků do 2027/28: 8. 6. až 17. 9. 2027 (11:30). [[Časový plán FEL 2026/27]]

## Co výtah nepokrývá {#nepokryto}

Na tyto věci výtah odpověď nemá. Řekni to a doporuč studijní oddělení nebo garanta programu:

- akreditační spis programu LEB (výslovná standardní doba studia, podmínky připuštění ke SZZ, tematické okruhy státnic);
- zákon č. 111/1998 Sb. o vysokých školách v plném znění;
- časový plán akademického roku 2027/28 a vyhlášku k řádnému zápisu do LS 2026/27;
- podmínky stipendií;
- koeficient ekonomické náročnosti programu LEB, tedy přesnou výši poplatku za delší studium;
- rozhodovací praxi děkana u výjimek (čl. 14 odst. 5 a ISP): předpis říká jen, že děkan může.

## Zdroje {#zdroje}

- **SZŘ**: Studijní a zkušební řád pro studenty ČVUT, XIII. úplné znění, účinné od 14. 9. 2026. https://www.cvut.cz/sites/default/files/content/74c76d2e-7f4d-4cb1-ac28-b0765c7f88f2/cs/20260915-studijni-a-zkusebni-rad-pro-studenta-xiii-uplne-zneni-ucinnost-od-14092026.pdf
- **SD FEL 2026/04**: Doplňující pravidla pro výuku a studium předmětů na ČVUT FEL (FEL_SD_2026_04_V01), účinná od 22. 5. 2026. https://intranet.fel.cvut.cz/cz/rozvoj/SD_2026_04.pdf (články 1.x pro učitele a 2.x pro studenty)
- **SD FEL 2025/01**: Směrnice děkana pro závěrečné práce a státní závěrečné zkoušky (FEL_SD_2025_01_V03), účinná od 13. 4. 2026. https://intranet.fel.cvut.cz/cz/rozvoj/smerniceSZZ.pdf
- **Vyhl. FEL 4/2016**: Řešení problémů spojených se zápisem předmětu Bakalářská/Diplomová práce a SZZ, naposledy upravena 20. 1. 2026. https://intranet.fel.cvut.cz/cz/education/announce/1604.html
- **Vyhl. FEL 5/2009**: Podmínky individuálního studijního plánu a postupu do vyššího ročníku (upraveno podle SZŘ od 1. 10. 2017). https://intranet.fel.cvut.cz/cz/education/announce/0905.html
- **Vyhl. FEL 8/2026**: Uznávání předmětů z předchozího studia, 19. 5. 2026. https://intranet.fel.cvut.cz/cz/education/announce/2608.html
- **Vyhl. FEL 2/2015**: Zapisování volitelných předmětů vyučovaných mimo FEL (doplněno 17. 12. 2018). https://intranet.fel.cvut.cz/cz/education/announce/1502.html
- **Vyhl. FEL 11/2026**: Zápis do zimního semestru 2026/27, 4. 6. 2026 (bod 1 Zápisy v kostce, bod 2B podmínky zápisu, pozn. 2 výjimky pro nejvyšší ročníky). https://intranet.fel.cvut.cz/cz/education/announce/2611.html
- **Vyhl. FEL 13/2026**: Předběžné zápisy do letního semestru 2026/27, 26. 10. 2026. https://intranet.fel.cvut.cz/cz/education/announce/2613.html
- **Vyhl. FEL 14/2026**: Přihlášení ke SZZ v zimním termínu 2026/27, 11. 11. 2026. https://intranet.fel.cvut.cz/cz/education/announce/2614.html
- **Časový plán FEL 2026/27**: akademický rok 21. 9. 2026 až 19. 9. 2027. https://intranet.fel.cvut.cz/cz/education/harmonogram2627.html
- **Statut ČVUT**: XV. úplné znění, účinné od 1. 10. 2026. https://www.cvut.cz/sites/default/files/content/74c76d2e-7f4d-4cb1-ac28-b0765c7f88f2/cs/20261014-statut-cvut-v-praze-xv-uplne-zneni-ucinnost-od-01102026.pdf
- **Poplatky ČVUT 2026/27**: Poplatky spojené se studiem pro akademický rok 2026/27, zveřejněno 1. 3. 2026. https://www.cvut.cz/sites/default/files/content/d1dc93cd-5894-4521-b799-c7e715d3c59e/cs/20260304-poplatky-spojene-se-studiem-pro-rok-20262027.pdf
- **Plán BIO 2018**: Studijní plán Lékařská elektronika a bioinformatika 2018 v Bílé knize (souhrn skupin a kreditů), data k 12. 12. 2026. https://bilakniha.cvut.cz/cs/stplan30018325.html
`
