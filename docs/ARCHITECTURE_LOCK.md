# alpine-sim — Architecture Lock (Steps 0–4B+, Pre-Step 5)

## Core Decision: Macro-First Single Race Engine
All official races — both background (`solveMacroRace`) and interactive (`raceWeekend.js` / mobile Race Weekend UI) — run through **one single engine** (`www/js/engine/race/macroSolver.js` v2.1).

- **100% Parity:** Watching a race, stepping bib-by-bib, and simming an entire season in the background use identical math (`evaluateMacroBibRun` / `simSingleFast`).
- **2D Replays Preserved (`replaySynthesizer.js`):** Tapping any skier in `RaceViewer2D` synthesizes a smooth 5 Hz gate-to-gate carving spline down the real course's terrain & rollers, timed to match Macro's exact finish time, sector splits, and DNF gate to `0.01s`.
- **Legacy 50 Hz Physics (`runSim.js` / `forces.js`):** Frozen strictly for `npm run test:physics` and the Step 2 Sandbox tab. Never invoked by Race Weekend or Step 5 Career Mode.

## What Is Locked IN (Deep, Bounded & Maintainable)
1. **Unified Content Pipeline:** 106 real venues / 246 FIS-homologated courses + Oct 1, 2026 5,000-skier FIS roster (`men.json`, `women.json`, `index.json`) with Wikidata bios and official 2025–26 WCSL.
2. **Authentic FIS Race Rules:** WCSL/FIS bib draws, Reverse-30 Run 2 flip, `(A + B - C) / 10` FIS penalties, 8% WC points cutoff, mandatory DH training eligibility & familiarity bonus, Jury weather/Reserve Start/cancellation decisions, and bib-by-bib rut wear.
3. **Bounded Macro Formula (`macroSolver.js` v2.1):**
   - Discipline skills + `38%` `disciplineCraft` blend + sex-normalized `massKg` (DH full, SG `0.32x`).
   - Snow Mastery (`iceGrip`, `softSlushFeel`, `rutRoughHandling`), setter profiles, and deterministic **Mid-Run Weather Wave** (multi-bib headwind/tailwind gusts, fog/sun visibility windows, and Bib 1 → 60 snow temp/drag drift).
   - Gear Tier (`wc_service_course` → `used_club`), Ski Tech Tier, Fluoro-Free Wax Match (`computeWaxMatch`).
   - Full 4-axis Alpine Nature (`attack`, `composure`, `nerve`, `drive`) + autonomous tactical overrides ("Your Character, Their Decision").
   - Condition (`acuteFatigue`, `form`, `sharpness`, `morale`, `crashYips`), bounded hidden `bigStageNerve` (`±0.24%` max on Classics / Run 2 Top-5 / WSC / OWG), and post-crash injury evaluation (`structuralResilience`).
4. **Automated Solo-Dev Guardrail (`npm run test:realism`):** Runs 15 WC races across all 8 M/W disciplines in <2s to catch balance drift before it ever ships.

## Intentionally Pruned from the Official Race Loop
To prevent invisible bugs and solo-dev maintenance fatigue across 5,000 skiers and 246 courses, these mechanics are **not** applied to official Macro race times:
- 50 Hz differential-equation physics (`forces.js` / `runSim.js`) and 3D ridge-wind/off-camber vectors.
- Body-to-Ski stiffness mismatch penalties.
- Serviceman / Gear Feel second-order ROI scaling.
- 4-zone permanent body wear speed penalties (kept strictly for career longevity/injury risk in Step 5).
- Niche career-loop stats (`adultHeightM`, `skeletalFrame`, `aerobicCeiling`, `trainability`, `agingCurve`, `workEthic`, `mentalResilience`, `ambition`) remain off-snow Step 5 progression/career drivers rather than direct race-time swings.
