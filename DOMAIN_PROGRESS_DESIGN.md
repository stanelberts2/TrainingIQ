# TrainingIQ: veilige overgang naar domain progress

Datum: 8 september 2026. Status: ontwerp, geen runtime-implementatie.

Onderzocht: de huidige lokale werkboom, niet uitsluitend HEAD. Veel centrale
analysemodules en tests zijn nog ongecommit. De commit van dit rapport maakt die
code niet tot een geteste release. Geen productieactiviteiten opgehaald; uitspraken
over echte workouts hieronder zijn dus geen nieuwe runtimevalidatie.

## A. Current architecture

De beoogde keten is bruikbaar als scheiding van verantwoordelijkheden, maar bestaat
nog niet als volledig aangesloten, betrouwbaar gevalideerde keten.

| Laag | Daadwerkelijke implementatie en begrenzing |
| --- | --- |
| Raw data | `data/workoutModel.js`, `workoutStore.js`, Strava-mapper en Intervals-sync normaliseren/importeren workouts. `analysisLaps.js:getPreferredAnalysisLaps()` kiest een bron, geen vermenging van geselecteerde bronnen. Bronkeuze bewijst geen sensorbetrouwbaarheid. |
| Validated metrics | `analysisRouting.js`, `analysisLapRoles.js`, `analysisBlocks.js` en `thresholdEffortBlocks.js` leveren routes, afgeleide rollen en blokken. `vo2Metrics.js` en `thresholdMetrics.js` rekenen over werkdata. Er zijn validiteitschecks maar geen uniforme, complete kwaliteitsbeoordeling. |
| Workout performance | Centrale work pace, HR, snelste/langzaamste en decay bestaan. `performanceEvidence.js` verpakt bestaande waarden met registermetadata. `qualifiedPerformance.js` onderscheidt expliciet gekwalificeerde race/test-invoer van gewone training. |
| Structure progress | `workoutComparability.js`, `historicalComparableWorkouts.js`, `intervalProgress.js`, `intervalPeriodProgress.js` en `z2PeriodProgress.js` bestaan. Ze leveren selecties, groepsgemiddelden en verschillen; geen gevalideerde fitnesstrend. |
| Domain progress | `runningProgressSummary.js:getRunningProgressSummary()` kiest per Z2/threshold/VO2 de laatste ondersteunde workout en gebruikt diens bestaande period-helper. Het veld `domains` is een presentatiegroepering, geen aggregatie over onafhankelijke structuren. |
| Physiological/load context | `app.js:estimatedTrainingLoad()` gebruikt duur en een intensiteitsproxy; `trainingLoadSummary()` berekent CTL/ATL/TSB-proxies met 42/7-daagse updates. Geen gevalideerde readiness- of fysiologische correctielaag in deze analyseketen. |
| Running fitness evidence | `metricRegistry.js`, `performanceEvidence.js`, `criticalSpeedEvidence.js` bieden bouwstenen. Geen overkoepelende fitness-evidence-aggregator of conflictmodel. |
| Interpretation | Zowel centrale debugwaarden als oudere deterministische conclusies in `app.js`; geen eenduidige evidence-consumer. |
| Coaching | `handleCoachSubmit()` roept lokaal `answerCoachQuestion()` en familie-antwoorden aan. Deze onderzochte call chain gebruikt intent-regex en deterministische antwoorden, geen LLM-rekenpad. Niet aangesloten op een nieuw domain-evidence-contract. |

### Twee huidige progressiepaden

Centraal workout-detail: `renderWorkoutComparabilityDebug()` ->
`getIntervalProgress()` / `getIntervalPeriodProgress()`; Z2 gebruikt
`getZ2PeriodProgress()`. `renderRunningProgressSummaryDebug()` gebruikt de summary.

Oudere Analysis-kaarten: `renderIntensityFamilyPanel()` -> `intensitySessions()` ->
`vo2SessionMetrics()` / `thresholdSessionMetrics()` -> `intensityStats()` ->
`renderIntensityProgressCards()` -> `intensityProgressVerdict()`.
Die familiekaarten kunnen verschillende repafstanden combineren. De afzonderlijke
repvergelijking gebruikt een legacy profileKey. `intensityStats()` bepaalt decay
uit eerste/laatste rij over meerdere sessies; dat is niet centrale workout-decay.
`analysisConfidence()` beoordeelt hoofdzakelijk aanwezigheid van data, niet de
zekerheid van een progressieconclusie. Dit oude pad mag geen domain-input worden.

### Bestaande centrale definities

- Exact interval: ondersteunde running-route, dezelfde family, structuur,
  workDistance of workDuration, en reps. Similar afstand: repverschil gedeeld door
  grootste repaantal <= 25%; similar tijd: maximaal een rep verschil.
- Recoverystructuur, volledige gemeten work coverage en evidencekwaliteit zijn
  momenteel geen harde comparabilityvoorwaarden. Zelfvergelijking in een evidence-
  object is geen bewijs dat twee verschillende workouts vergelijkbaar zijn.
- Historie: eerdere kalenderdagen, standaard 183 dagen terug en maximaal 20
  resultaten. Dat is niet exact zes kalendermaanden. ID-deduplicatie bestaat;
  verschillende provider-ID's van dezelfde fysieke activiteit blijven een risico.
- Interval-period: exact-only, inclusief geselecteerde workout. Bij >=6 sessies
  eerste 3 versus laatste 3; bij 4/5 eerste 2 versus laatste 2; bij 3 eerste versus
  laatste. `comparable` vanaf 5 sessies is een beschikbaarheidsstatus, geen confidence.
- Z2-period gebruikt totale workoutduur +/-20%, geen intervalreps. Efficiency is
  speed/HR; decoupling gebruikt lapdata verdeeld over twee tijdhelften.
- Centrale pace gebruikt totale werkduur/afstand. Work-HR is het gemiddelde van
  beschikbare work-unit-HR's; dit is geen universeel tijdgewogen HR-contract.
  Metric-versies en aggregatiemethode moeten behouden blijven.

## B. Gap analysis

| Onderdeel | Status | Wat ontbreekt / blokkeert |
| --- | --- | --- |
| Centrale lapbron, rollen, routing | implemented, met regressierisico | Bestaande tests zijn niet allemaal groen; geen herschrijving nodig. |
| Work metrics en reconstructie | partially implemented qua betrouwbaarheid | Recoverywijziging beinvloedt een threshold-test onverwacht; inputcontract eerst herstellen. |
| Structurele selectie en periodverschillen | implemented | Nog geen volledige recovery/quality/coverage-gates of uitsluitingsledger. |
| Evidence-envelope en metric registry | implemented | `unknown` kwaliteit is standaard, niet stilzwijgend `good`; uncertainty meestal null. |
| Kwalificatie race/tests en CS | implemented als losse bouwstenen | Geen complete race-progressie of automatische selectie voor longitudinaal CS-bewijs. |
| Canonieke zichtbare progressie | partially implemented | Legacy kaarten en coach kunnen centrale regels omzeilen. |
| Domeinevidence over meerdere structuren | missing | Herkomst, onafhankelijke activiteiten, overlap en conflicten moeten expliciet. |
| Confidence voor richting/fitness | premature | Geen vastgesteld meetruis-, recovery-, HR-coverage- of consistentiebeleid. |
| Load/fysiologische context | partially implemented | Proxies aanwezig; geen betrouwbare confoundercorrectie of readinessbewijs. |
| Externe estimates | missing als evidence-adapters | Bronregistratie bestaat, semantiek/versies/afhankelijkheden nog niet. |
| Gecombineerde running fitness en coaching | premature | Betrouwbare structure-input en domain-evidence ontbreken. |

De vorige audit is aanvullend beschreven in `PROGRESS_RELIABILITY_AUDIT.md`.
Dit ontwerp is zelfstandig leesbaar; dat auditbestand is lokaal nog ongecommit.

## C. Proposed domain-progress model

Voorgesteld, niet gebouwd: domain progress is eerst een verzameling herleidbare
structure-evidence, niet een nieuwe gemiddelde pace of een algemene fitnessscore.

| Domein | Toelaatbare basis | Niet concluderen |
| --- | --- | --- |
| Aerobic endurance | Z2-period pace/HR, efficiency en decoupling, met duurvenster en meetdekking | Geen gemeten aerobe capaciteit; pace en HR vereisen gezamenlijke context. |
| Threshold training performance | Exacte threshold distance/time-structuren elk afzonderlijk | Geen gemeten lactaatdrempel; 2x10 en 6x1000 niet poolen. |
| High-aerobic interval performance | Ondersteunde VO2 distance-structuren elk afzonderlijk | Geen gemeten VO2max; 400m en 1000m houden afzonderlijke uitkomsten. |
| Race performance | Later: expliciet gekwalificeerde races, passende afstand/context | Nog geen centrale race-progressie; nu alleen losse gekwalificeerde observaties. |
| Running speed | Uitstellen als zelfstandig domein | Geen sprint/max-speed evidence. CS/D-prime is een apart speed-duration-model, geen equivalent. |

VO2 time-repeats en over-under hebben niet dezelfde centrale comparability-dekking
als de hierboven ondersteunde routes. Een bestaande route is geen toestemming om
deze automatisch in domain-progress op te nemen.

Aggregatie in twee stappen:
1. Per exact structuurcohort een bestaande period-output met alle input-ID's,
   werkelijke metric-sampleleden en kwaliteitsbeperkingen bewaren.
2. Per domein deze cohorten naast elkaar tonen als evidencekanalen. Niet de paces,
   percentages of confidence-labels van verschillende structuren middelen.

Een Z2-duurvenster is een referentie-afhankelijk cohort, geen transitieve cluster:
als A bij B past en B bij C, hoeft A niet bij C te passen. Identificeer het venster
en endpoint expliciet. Geen automatische clustering via ketens van matches.

De eerstvolgende stap inventariseert uitsluitend de laatste bestaande endpoint-
outputs uit `getRunningProgressSummary()`. Volledige dekking over alle structuren
is een latere uitbreiding, geen verborgen extra historical-retrieval-systeem.

## D. Evidence hierarchy

Geen universele ranglijst waarin ieder race- of devicecijfer overal sterker is.
Prioriteit hangt af van de vraag:
- Training-performance: gevalideerde workdata uit passende structuur.
- Maximale performance/CS: expliciet gekwalificeerde observaties; gewone reps
  worden niet alsnog als all-out gekwalificeerd.
- Duurprestatie: geldige Z2-meetsegmenten binnen passend totaalduurvenster.
- Externe proprietary estimates: context, niet dezelfde observatiecategorie.

Voorgestelde deterministische toelating per metric:
- `invalid`/`unavailable`: uitgesloten voor die metric, reden bewaren.
- `poor`: context-only, geen bijdrage aan directionele conclusie.
- `partial`/`unknown`: zichtbaar als beperkt bewijs; mag confidence niet verhogen.
- `good`: potentieel ondersteunend, mits comparability, coverage en provenance
  aantoonbaar voldoen. Niet afleiden uit providernaam of alleen aanwezige HR.

Dit vermindert invloed zonder verzonnen numerieke gewichten. Voer deze gates niet
stilzwijgend uit in bestaande gemiddelden: bewaar hun ongewijzigde beschrijvende
waarden en markeer afzonderlijk of ze voor conclusies bruikbaar zouden zijn.

Onafhankelijkheid:
- Een fysieke training blijft een evidence-eenheid, ook met Strava- en Intervals-ID.
- Pace en speed uit dezelfde segmenten zijn gecorreleerd; efficiency deelt pace/HR.
- CS en D-prime delen fit-input; dezelfde races tellen niet nogmaals onafhankelijk.
- Overlappende periodvensters leveren geen nieuwe onafhankelijke sessies op.
- Onopgeloste provider-identiteit: `independence: unknown`, geen versterking van
  confidence op basis van het aantal providerrecords. Geen fuzzy identity merge.

Een uitschieter wordt zichtbaar, niet automatisch verwijderd of tot fitnessverandering
verheven. Gemeten verbetering, groter trainingsvolume en veranderde interne belasting
blijven verschillende kanalen. Filter niet op sneller/langzamer tempo om de gewenste
richting vooraf in de selectie te bakken.

## E. Confidence model

Bewaar drie verschillende zaken: data validity, selection support en inferential
confidence. `comparable`, register-tier en R-squared zijn geen confidence-percentage.

Volgende stap retourneert `inference.status: not_assessed` en geen richtingclaim.
Rapporteer wel aantallen onafhankelijke activiteiten (of onbekend), sessies per
metric/groep, ontbrekende waarden, bronwissels, overlap en open kwaliteitsvragen.

Later model, pas na expliciete policybeslissing:
- Geen herhaalde onafhankelijke support: onvoldoende bewijs voor een domeintrend.
- Richting binnen vooraf vastgelegde meetruisband: niet bewezen veranderd; ontbrekende
  precisie mag niet automatisch `stabiel` betekenen.
- Herhaalde richting binnen betrouwbare structuren: kandidaat voor waarschijnlijke
  progressie/achteruitgang; duidelijk vereist aanvullende consistentie en kwaliteit.
- Tegengestelde richtingen: `conflicting`, positieve en negatieve support apart,
  niet wegmiddelen. Ook sneller met hogere HR blijft een expliciete spanning.
- Onbekende omstandigheden of meetonzekerheid beperken conclusies; geen fictief CI.

Minimumsessies, meetruisbanden en criteria voor duidelijk/waarschijnlijk ontbreken
nog als goedgekeurde policy. Geen nieuwe numerieke defaults in deze opdracht.
Een betrouwbaarheidslabel is later een versioned beslisregel, geen kansberekening.

## F. External-estimate strategy

Later een adapter per daadwerkelijk beschikbaar veld, niet per veronderstelde API.
Behoud provider, apparaat/algoritme indien bekend, observation date, ontvangen datum,
unit, measurementType (`estimated`/`predicted`/`proprietary`), metricVersion,
bronfamilie en onderliggende activity-ID's indien bekend. Onbekend blijft null.

Garmin-estimate dat via Intervals wordt doorgegeven blijft Garmin-afgeleid met
Intervals als transportbron: niet twee onafhankelijke metingen. Gedeelde Firstbeat-
afkomst of onbekende vendorafhankelijkheid expliciet bewaren. Geen externe estimate
als correctiefactor voor eigen pace/HR, geen gemiddelde proprietary VO2max met CS,
geen providerwaarde als trainingsclassifier of ground truth gebruiken.

Verschillen in modelversie, stale estimates en conflicten met training-evidence
zichtbaar houden. Register uitbreiden pas bij concrete, gedocumenteerde semantiek;
bestaande SOURCE_TYPES zijn geen bewijs dat importers al bestaan.

## G. Deterministic vs AI boundary

Deterministisch: normalisatie, datums, routing, rollen/blokken, validatie, metrics,
qualification, comparability, selectie, deduplicatie, aggregatie, policy-gates,
conflicts, provenance en confidence-labels. Geen LLM in dit pad.

Later AI: uitleg van reeds berekende evidence, benoemen van beperkingen, vragen naar
ontbrekende context en formuleren van coachingopties binnen vooraf bepaalde grenzen.
Input is het gecontroleerde evidence-contract, niet onbeperkt ruwe providerpayloads.
AI mag geen waarden aanvullen, uitsluitingen opheffen, confidence verhogen of zelf
een fitnessverandering berekenen. Uitspraken moeten evidence-ID's kunnen aanwijzen.
Coaching is geen automatisch gevolg van een enkele sneller uitgevoerde workout.

## H. Proposed data contracts

Alle onderstaande velden zijn een voorstel; bestaande contracts niet ongemerkt wijzigen.
Herbruik bestaande PerformanceEvidence, voeg verwijzingen toe in een audit-envelope.

```ts
type StructureEvidenceAudit = {
  schemaVersion: 1;
  asOfDate: string;
  producer: { name: string; version: string; policyVersion: string };
  coverage: 'latest_supported_endpoint_per_family';
  domains: Array<{
    domain: 'aerobic_endurance' | 'threshold_training' | 'high_aerobic_intervals';
    endpointWorkoutId: string | null;
    analysisRoute: string | null;
    comparisonKey: string | null;
    period: unknown; // Behoud het bestaande concrete period-contract.
    baselineWorkoutIds: string[];
    recentWorkoutIds: string[];
    metrics: Array<{
      metricId: string;
      formulaId: string | null;
      metricVersion: number;
      unit: string;
      baseline: number | null;
      recent: number | null;
      delta: number | null;
      baselineSampleWorkoutIds: string[];
      recentSampleWorkoutIds: string[];
      evidenceIds: string[];
      limitations: string[];
    }>;
    inference: { status: 'not_assessed'; reasons: string[] };
  }>;
  provenance: Array<{
    workoutId: string;
    activityIdentity: string | null;
    independence: 'resolved' | 'unknown';
    lapSource: string | null;
    sourceLapIndexes: number[] | null;
    inputRevision: string | null;
  }>;
  exclusions: Array<{ workoutId: string; reason: string; producer: string }>;
  limitations: string[];
};
```

Precisering: metricId/unit/formule uit het bestaande register. Ontbrekende register-
dekking niet invullen met een andere metric; markeer als contractgap. Bestaande IDs
zijn geen hash van alle inputs: correctie van dezelfde workout kan een nieuwe
inputRevision vereisen. Maak geen provenance die de huidige helper niet levert.

Voorgesteld klein module: `data/structureEvidenceAudit.js`, export
`getStructureEvidenceAudit(selectedWorkout, loadedWorkouts, options)`.
Pure functie, geen netwerk/opslag. Gebruik bestaande summary voor endpointkeuze,
dezelfde period-helpers voor sessieleden en `getWorkoutPerformanceEvidence()` voor
metricmetadata. Geen gemiddelde opnieuw berekenen. Bereken geen nieuwe selectie.

Een volledige uitsluitingsledger vereist transparante debugvelden in de bestaande
selectiehelpers; reconstrueer hun regels niet in de adapter. Alleen als zulke velden
zonder gedragswijziging kunnen worden toegevoegd. Anders `selection_trace_unavailable`
rapporteren en die uitbreiding expliciet apart plannen. Dit geldt ook voor blokindexes.

## I. Test strategy

Voor de audit-adapter: exacte gelijkheid met bestaande summary/periodwaarden;
inputs blijven onveranderd; deterministisch resultaat met vaste asOfDate en volgorde.
Geen tests die een nieuwe fitnessconclusie verwachten.

Minimaal:
1. VO2 400 en 1000 en threshold tijd/afstand blijven afzonderlijk; geen familypooling.
2. Eén sessie, ontbrekende metric, echte nul en NaN blijven onderscheidbaar.
3. Pace/HR met verschillende sampleleden tonen die afzonderlijke leden.
4. Dubbel stable ID telt eenmaal; onbekende cross-provider-identiteit blijft onzeker.
5. Overlappende windows en pace/speed-evidence verhogen onafhankelijke counts niet.
6. Partial/poor/unknown worden niet good; geen inferentie uit ontbrekende HR.
7. Sneller plus hogere HR en tegengestelde structuurrichtingen blijven zichtbaar.
8. AsOfDate en bestaand 183-dagenvenster: geen toekomstige activiteiten; UTC/Brussels.
9. Race/CS/over-under en unsupported routes worden niet stilletjes trainingsprogressie.
10. Correctie van brondata/formuleversie blijft herleidbaar, geen stale snapshothergebruik.

Voor latere inference: recoveryverschillen, incomplete workdata, sensorwissels,
repvolume versus snelheid, eenmalige uitschieter en gekwalificeerde test versus
training expliciet testen nadat de beslispolicy is vastgesteld.

Huidige suite opnieuw uitgevoerd voor deze diagnose: 47 pass, 4 fail (51 runner-
entries, deels file-level tests). Bestaande failures:
- `tests/analysisClassification.test.js:39`: ontbrekende verwachte reason.
- `tests/analysisLapRoles.test.js:85`: 5 in plaats van 6 recovery-laps.
- `tests/historicalComparableWorkouts.test.js:100`: datumverwachting buiten 183 dagen.
- `tests/thresholdMetrics.test.js:211`: recoverywijziging verandert work pace.

Geen daarvan in deze documentatiestap opgelost. Eerst bepalen of verwachting of
implementatie onjuist is; geen tests verzwakken om groen te krijgen.

## J. Exacte aanbevolen volgende bouwopdracht

**Structure Evidence Audit v1, zonder domainconclusies.**

1. Maak de kleine pure adapter uit H bovenop bestaande endpoint/period/evidence-
   functies. Bewaar bestaande outputs exact; markeer bekende beperkingen.
2. Geef per metric baseline/recent-ID's, bronmetadata, quality en ontbrekende trace.
   Geen nieuwe detectie, comparability, confidence-score of aggregatieformule.
3. Voeg alleen noodzakelijke passieve observabilityvelden in bestaande helpers toe;
   stop wanneer daarvoor selectie- of metricgedrag moet veranderen.
4. Voeg de tests uit I toe. Geen UI, API, database, externe estimate of coaching.
5. Leg een expliciete `not_assessed` inference-status vast. Dit voorkomt dat een
   domain-heading door consumers als een bewezen fitnessverandering wordt gelezen.

Dependencies: huidige lokale centrale modules en hun contracts moeten eerst in een
reviewbare baseline worden vastgelegd. Los de vier bestaande testfouten in afzonderlijk
begrensde opdrachten op voordat de nieuwe laag als betrouwbaar wordt vrijgegeven.
Onderzoek met name threshold-workselectie voordat nieuwe conclusies daarop steunen.

Acceptance criteria: geen runtimegedragsverandering in bestaande analyses; alle
metricwaarden identiek; elke gerapporteerde sample herleidbaar; onbekende herkomst
expliciet; geen dubbele zelfstandige stemmen; geen nieuwe claims; relevante regressies
groen. Pas daarna een aparte opdracht voor canonieke UI-wiring en versioned quality/
recoverybeleid. Vervolgens pas daadwerkelijke domain-progress inference.

## K. Open vragen voor menselijke besluitvorming

1. Akkoord met centrale helpers als enige toekomstige progressiebron, en geplande
   vervanging van legacy kaarten/coachberekeningen zonder nieuwe formules?
2. Zijn de voorzichtige namen threshold-training en high-aerobic interval performance
   gewenst, zodat labels geen fysiologisch gemeten drempel/VO2max impliceren?
3. Welke herstelverschillen zijn acceptabel voor directe performancevergelijking;
   hoe behandelen we ontbrekende recovery, actieve recovery en sets?
4. Welke work-coverage en HR-bron/coverage gelden als voldoende? Wie valideert die
   policy, en hoe blijven handmatige uitsluitingen gezaghebbend zonder stale snapshots?
5. Welke minimale herhaling/meetruismarge rechtvaardigt waarschijnlijk of duidelijk?
   Zonder besluit blijven dit niet-geimplementeerde conclusies.
6. Eerst laatste structuur per familie, of later volledige structuurdekking? De huidige
   summary biedt het eerste; het tweede vereist afzonderlijke scope en overlapbeleid.
7. Welke cross-provider activity-identiteit is aantoonbaar beschikbaar? Zonder die
   garantie geen onafhankelijkheidsclaim op basis van providerrecords.

Dit rapport introduceert geen empirisch gevalideerde wetenschappelijke drempels.
Voor vaststelling daarvan is apart inhoudelijk onderzoek/validatie nodig. De veilige
volgende stap is aantoonbare herkomst en begrenzing van bestaand bewijs, niet een
nieuw fitnessgetal bovenop nog onzekere progressie-input.
