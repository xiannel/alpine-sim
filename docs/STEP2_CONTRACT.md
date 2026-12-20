# Step 2 Contract: Curated Athlete Schema, Fog of War, Equipment/Wax/Weather Models, Physics Adapter & 2D Viewer

All Step 2 engine models in `www/js/engine/models/` are 100% pure headless ES Modules (zero DOM dependencies), re-exported through `www/js/engine/index.js`, and strictly honor Step 1's locked `simulateRun` / `physicalSkier` / `raceConditions` contract (`docs/STEP1_CONTRACT.md`).

## 1. Curated Athlete Schema (`www/js/engine/models/athlete.js`)
- **Intrinsic Genetics (Fixed — cannot be trained):**
  - Body genetics: `adultHeightM`, `currentHeightM` (growth curve ages 15–19 via `computeCurrentHeight`), `skeletalFrame` (`'compact'|'medium'|'heavy'`, bounds via `getHealthyMassBounds`), `temperament` (`'calculated'|'aggressive'|'ice_cold'|'volatile'|'grinder'|'daredevil'`).
  - 7 fixed 1–99 ratings (`INTRINSIC_RATING_KEYS`): `fastTwitch`, `slowTwitch`, `reflexProprioception`, `structuralResilience`, `fearThreshold`, `trainability`, `riskAppetite`.
- **Extrinsic Skills (Trainable, 16 attributes — `massKg` + 15 ratings on `1–99`):**
  - Physical: `massKg`, `legStrength`, `coreStability`, `stamina`
  - Technical: `carvingEdgeFeel`, `glidingAero`, `quickFeetRhythm`, `startPush`, `jumpTerrainTech`, `recoverySave`
  - Snow Mastery: `iceGrip`, `softSlushFeel`, `rutRoughHandling`
  - Mental/Racecraft: `courseLineIQ`, `raceComposure`, `consistency`
- **Career State Placeholders:** `condition` (`fatigue`, `form`, `morale`, `sharpness`), `injury` (`active`, `bodyPart`, `severity`, `recoveryDays`, `history[]`), `finances` (`balanceEur`, `monthlyExpenseEur`, `fundingTier`, `sponsors[]`), `fis` (`fisCode`, `points`, `wcslPoints`, `wcPoints`, career stats), `equipmentSlots`.
- **Fairness vs Player Freedom:**
  - `generateAiAthlete({ seed, tier, gender, age, archetype })`: enforces hard genetic ceilings (`computeExtrinsicCeilings`) across `'entry' | 'fis' | 'ec' | 'wc'`.
  - `createPlayerAthlete({ ... })`: unrestricted customization (any 1–99 Intrinsic/Extrinsic value).
  - `createPresetAthlete(presetId)`: 7 curated presets (`PRESET_ATHLETE_IDS`).
- **Fog of War Scouting:**
  - `getPublicProfile(athlete, { revealAll })`: hides exact intrinsic numbers behind confidence-gated tags & intervals (`unknown -> rumor -> scouted -> high_confidence -> confirmed`) unless `revealAll: true`.
  - `recordScoutingEvent(athlete, eventType, detail)` & `revealScoutingIntel(athlete, traitDeltas, note)`.

## 2. Equipment, 2026+ Fluoro-Free Wax & Ski Tech (`www/js/engine/models/equipment.js`)
- **Gear Quality Tiers (`GEAR_TIER_SPECS`):** `'used_club'`, `'retail_race'`, `'fis_race_stock'`, `'wc_service_course'` with real EUR prices, stiffness, edge sharpness caps, base glide factor, wear rate, and DIN limits.
- **Ski Helpers:** `createSkiPair`, `createStarterQuiver`, `tuneSki(ski, skiTechTier)`, `applyRunWear(ski, { surface, discipline })`, `getRecommendedDin`, `validateSki`.
- **Fluoro-Free Wax (`FLUORO_FREE_WAX_CATALOG`):** 7 modern NF waxes from €6 club bulk to €125 WC top-powder; `computeWaxMatch(waxOrId, snowConditions, { skiTechTier, ski }) -> { waxMatch, tempFit, moistureFit, surfaceFit, costEur, diagnosis }`.
- **Ski Tech Tiers (`SKI_TECH_SPECS`):** `'self_tuned'` (€0/mo), `'club_tech'` (€450/mo), `'national_pool_tech'` (€1650/mo), `'dedicated_wc_serviceman'` (€4800/mo).
- **Pre-Run Advisor:** `suggestRaceSetup({ skiTechTier, forecast, discipline, athlete, ski, budgetEur, seed })` simulates realistic thermometer/hygrometer error by tech tier.

## 3. Seeded Venue Weather & Run Evolution (`www/js/engine/models/weather.js`)
- `generateRaceWeather({ terrain, venueClimate, discipline, bibNumber, seed, weatherPreset, isWorldCup, forceSurfaceOverride })`: returns `{ runNumber, weatherType, snowMoisture, dominantSurface, actual, forecast }`.
- `evolveWeatherToRun2(run1Weather, { seed, hoursLater, discipline, isNightRace })`: evolves thermal warming/night refreezing and elevated Run 2 `rutMultiplier`.
- `buildRaceConditionsForBib(weatherBundle, bibNumber)`: clones exact Step 1 `raceConditions`.

## 4. Autonomous Physics Adapter & Injury Model (`www/js/engine/models/skierAdapter.js`)
- `buildPhysicalSkier({ athlete, discipline, ski, suit, waxId, skiTechTier, raceConditions, weatherMeta, preRunTactics, raceContext, seed })`: maps all 8 Intrinsic + 16 Extrinsic attributes into Step 1's `physicalSkier` (`[0.10, 1.00]`), computes snow-mastery deltas, daily consistency variance, and autonomous tactical overrides (`autonomyReport`).
- `evaluatePostRunInjury(simResult, athlete, { ski, discipline, seed })`: evaluates post-crash injury severity & recovery days modulated by `structuralResilience` and binding DIN overload.

## 5. Downward 2D Canvas Race Debug Viewer (`www/js/ui/raceViewer2D.js` + `www/js/app.js`)
- Portrait mobile sandbox with downward scrolling (skier at ~30% Y, ~70% look-ahead), piste bounds, off-camber cues, snow zones, jumps/compressions, bib-scaled ruts, FIS red/blue gates, carve-vs-skid ribbon trail, airborne badge, side elevation strip, Ghost Comparison mode, Fog of War toggle, and playback controls (`0.5x`–`4x`, pause/replay/scrub).

## 6. Verification Commands
- `npm run test:engine`
- `npm run test:physics`
- `npm run test:models`
- `npm run dev` (live mobile browser preview)
