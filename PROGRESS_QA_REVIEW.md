# Progress QA review: laatste twee opdrachten

8 september 2026. Verdict: FAIL voor vrijgave als betrouwbare progressieanalyse.
Dit betekent niet dat de drie beperkte datafixes zijn afgekeurd.

## Scope en wijzigingsherkomst

Git status, log, HEAD-stat, tracked diff-stat en actuele modules/tests gecontroleerd.
Beoordeelde commit: `6c5810f`, uitsluitend DOMAIN_PROGRESS_DESIGN.md (339 regels).
De voorafgaande commit `56be405` is ouder coachwerk, niet de eerste van deze twee opdrachten.

De eerdere reliability-opdracht heeft geen commit. Volgens de sessiehandelingen:
- intervalProgress.js: strict finite-number handling voor decay;
- intervalPeriodProgress.js: dezelfde nullfix en UTC-dagbewerkingen;
- historicalComparableWorkouts.js: stable-ID deduplicatie en UTC-dagbewerkingen;
- z2PeriodProgress.js: UTC-dagbewerkingen;
- tests/progressReliability.test.js: 17 gerichte controles;
- PROGRESS_RELIABILITY_AUDIT.md: audit/stopbesluit.

Deze bestanden zijn nog untracked. Hun huidige implementatie is rechtstreeks
gecontroleerd, maar zonder een pre-opdracht snapshot is hun exacte voor/na-diff
niet onafhankelijk uit git te reconstrueren. De veel grotere bestaande app.js,
CSS, import- en overige werkboomwijzigingen zijn niet aan deze opdrachten toegeschreven.
De docs-only commit verandert geen runtime. Geen claim dat HEAD alleen de geteste app bevat.

## Bevindingen op ernst

### P1: vaste threshold-paceband selecteert op de te meten uitkomst

`data/thresholdEffortBlocks.js:3` definieert 250..280 sec/km.
`isThresholdWorkStart()` op regel 142 vereist deze band.
`data/analysisBlocks.js:21` gebruikt die detector voor threshold running.
Nieuw gereproduceerd: zes identieke 1000m workreps, baseline 270 sec/km,
selected 240 of 300 sec/km. Verwacht feitelijk -30/+30 sec/km; progress geeft geen
pace-delta. Kleine +/-0.25 verschillen binnen de band werken wel.
Dit is selectiebias, geen bewijs dat snel/traag uitgevoerde reps niet bestaan.
Geen grens verbreed: de vervanging vereist een besluit over het threshold-inputcontract.
De nieuwe test blijft bewust rood als reproduceerbare bugmelding, niet skipped/todo.

### P1: legacy UI kan centrale comparability omzeilen

`app.js:1201` intensityStats combineert rijen uit meerdere sessies en neemt eerste/
laatste pace als decay. `app.js:1284` intensityProgressVerdict kan met 5 sec/km en
decaycriteria progressie tonen zonder de centrale evidence-/structure-gates.
Familiekaarten gebruiken het oudere intensity-pad, niet dezelfde selectie als
workout-detail. Een nul of ontbrekende pace kan richting 'Stabiel' leiden.
De nieuwe datafixes herstellen dit pad niet. Niet opgelost: canonieke UI-wiring is
een afzonderlijke begrensde opdracht; geen volledige ketenintegratie claimen.

### P1: recovery/kwaliteit/compleetheid begrenzen exact niet

`data/workoutComparability.js:60` bouwt profielen uit route/blokken; fallback naar
route.reps blijft mogelijk bij nul threshold-blokken. Recovery en quality worden
niet vergeleken. Uitgevoerde QA-probe: VO2 6x1000, 120s versus 180s recovery -> exact.
`data/intervalPeriodProgress.js:73` accepteert exactSession zonder evidencequality-gate.
Daarom betekent exact structureel gelijk volgens V1, niet voldoende gelijkwaardige
inspanning of complete workdata. De drie vorige fixes veranderen deze policy niet.

### P1: threshold-workselectie reageert op herstelduur

Bestaande `tests/thresholdMetrics.test.js:211` faalt daadwerkelijk: alleen herstelduur
wijzigen geeft 263.2 in plaats van 264 sec/km. Dit betreft de inputselectie voor
metrics, niet afronding. Niet voldoende lokaal geisoleerd voor een veilige kleine
fix; apart diagnosticeren voordat progressie op deze blocks wordt vrijgegeven.

### P2: uncertainty en provenance zijn transport, geen zekerheid

`data/performanceEvidence.js:27` evidenceId bevat geen inputrevision/hash.
Quality is normaal unknown en uncertainty null; period-helpers consumeren deze
kwaliteitsvelden niet. Stable-ID deduplicatie lost geen cross-provider-identiteit op.
Lagere HR met dezelfde pace is een feitelijk verschil, geen fitnessbewijs.
Meer reps is volume-evidence, geen snelheidstoename.
QA: recente paces 210/240/270 tegen drie keer 240 geven delta nul. Sessies blijven
zichtbaar, maar er bestaat geen expliciete conflictconclusie. Nul delta bewijst geen
stabiliteit en een enkele uitzonderlijke sessie kan een groepsgemiddelde verplaatsen.

### P2: baselinechecks en testdekking nog onvoldoende

Naast de threshold-fout blijven classification.test.js:39, analysisLapRoles.test.js:85
en historicalComparableWorkouts.test.js:100 rood. De laatste verwachting neemt een
datum buiten het bestaande 183-dagenvenster mee; dit is een contract/testconflict,
niet automatisch een bug in de UTC-fix. Bij laprollen gaat het om recovery count.
Legacy file-level tests stoppen bij de eerste assert; latere asserts in die bestanden
zijn dus niet allemaal uitgevoerd. Een groen build-resultaat heft dit niet op.

## Wat wel gecontroleerd correct blijft

- Strict Number.isFinite in beide interval-progresshelpers voorkomt null -> nul;
  echte nul-decay blijft geldig. De 17 eerdere regressionchecks slagen.
- UTC-vensters werken bij UTC, Brussels en Los Angeles voor de geteste datums.
- Dubbel stable ID telt eenmaal; de laatste aangeleverde versie wint. Nieuwe test
  controleert dat een gewijzigde pace echt uit die laatste versie komt.
- Ontbrekende historische work-HR verdunt de resterende geldige HR-sample niet;
  nieuwe VO2- en threshold-tests slagen. Geen sessie-HR toegevoegd als lapvervanging.
- Andere intervalafstand/family wordt in bestaande comparabilitytests uitgesloten;
  similar reps worden niet in de exact-baseline opgenomen.
- Pure comparability is herhaalbaar en symmetrisch voor het geteste herstelvoorbeeld.
  Dit is determinisme, geen goedkeuring van de inhoudelijke herstelpolicy.
- Z2-, VO2-, race qualification, qualified performances, CS en CS-evidence tests
  slagen voor de aanwezige fixtures. Geen aangetoonde regressie daarin door de drie
  beperkte fixes; geen volledige klinische/wetenschappelijke validatie.

## Architectuur en modelmatige beoordeling

De laatste twee opdrachten voegen geen berekeningen aan AI/coaching toe en wijzigen
de CS- of qualificationketen niet. Het ontwerp bewaart de bedoelde laaggrenzen.
De bestaande app als geheel volgt die keten nog niet consequent door het legacy pad.
Domain inference, readinesscorrecties en confidencecriteria zijn niet geimplementeerd;
het ontwerp vermeldt dat terecht. De eerste reliability-opdracht is inhoudelijk
onvolledig, niet alsnog PASS omdat de documentatie die beperkingen goed beschrijft.

Geen externe wetenschappelijke claims gevalideerd; dit is code-/contract-QA.
Voor causale fitnessconclusies, recoverytolerantie, HR-betrouwbaarheid, meetruis en
clear/probable-labels ontbreekt een vastgesteld beleid. Geen getallen verzonnen.

## Tests en reviewwijzigingen

Toegevoegd: tests/progressQa.test.js, 7 named tests: 6 pass, 1 fail.
De rode test toont de vaste threshold-paceband; de twee diagnostische tests voor
recovery en conflicterende sessies toetsen alleen determinisme/behoud van data,
niet dat het huidige gedrag wetenschappelijk voldoende is.

Volledige suite opnieuw: 58 runner-entries, 53 pass, 5 fail. Voor deze QA-toevoeging:
51 entries, 47 pass, 4 fail. De extra fail is nieuwe dekking van bestaand gedrag.
`npm run build` geslaagd. `git diff --check` geslaagd.
Geen runtimebugs direct gerepareerd: bevindingen vereisen input-/policybesluiten,
of zijn niet voldoende geisoleerd. Alleen dit rapport en de nieuwe tests committen.

Niet als volledig getest beschouwen: sensorbetrouwbaarheid, slechte-evidence-gating,
incomplete work coverage, echte activity-ID overlap en conflict-confidence. Hiervoor
bestaat geen afdoende centrale beslisregel; geen green tests met verzonnen policy.

## Handmatige controle door Stan

Geen echte workouts opgehaald. Gebruik de eerder door Stan genoemde trainingen:
1. VO2 18x400 van 19 aug 2026: 18 workreps; vergelijk hoofdkaart met centrale debug.
2. VO2 6x1000 met laatste rep 4:00/km: zes reps en herstel per baseline controleren.
3. Threshold 6x1000: identieke worklaps bij uiteenlopende herstelduur; reps/pace nakijken.
4. Threshold 2x10 met 284m/306m partials: twee complete blocks en geen fake nul-decay.
5. 60-minuten Z2-run: totale duurvenster, ontbrekende baseline-decoupling en HR-n tellen.

## Vrijgave en exact volgende stap

Veilig voor lokale diagnose en tests, NIET voor nieuwe fitnessclaims of domain-
aggregatie op deze outputs. Volgende opdracht: isoleer threshold work-blockselectie
met twee fixtures (240/270/300 sec/km en alleen gewijzigde recoveryduur), traceer
route -> workblocks -> metrics, en leg het gewenste inputcontract ter beslissing
voor. Geen nieuwe progressieformule. Daarna pas begrensd herstellen en de vijf rode
controles afhandelen; legacy UI-wiring blijft een afzonderlijke blocker voor vrijgave.

Geen push, deployment, databasewijziging of productiegegevenswijziging.
