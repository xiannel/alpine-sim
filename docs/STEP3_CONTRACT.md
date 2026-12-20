# Step 3 Contract: Official 2026+ FIS Race Rules, Race Weekend State Machine, Calibrated Macro Solver & Mobile UI

All Step 3 race logic in www/js/engine/race/ is 100% pure headless ES Modules (zero DOM calls), re-exported through www/js/engine/index.js, and built strictly on top of Step 1 (simulateRun) and Step 2 (athlete/equipment/weather/skierAdapter) contracts.

## 1. FIS Points, Penalty & Economy (www/js/engine/race/fisPoints.js)
- Discipline F-factors: SL 730, GS 1010, SG 1190, DH 1250; max caps: SL 165, GS 220, SG 270, DH 330.
- Exact race points: P = ((Tx / To) - 1) * F.
- Official field-strength penalty: (A + B - C) / 10 with tie-aware Top-10 finisher lookup, DNS exclusion from A, tier floors (WC/WSC/OWG: 0 fixed Cat-0 with rawPenalty exposed; COC: 15; FIS: 23; ENL: 60), and optional subCategory/adder hooks.
- Cup scoring & money: Top-30 WC/COC points table (100 down to 1), full tie points, strict 8% WC time-limit cutoff, EUR entry/tuning fees, and tie-split prize pools.

## 2. FIS Start Lists & Run 2 Flip (www/js/engine/race/startList.js)
- Seeded deterministic draws via Step 1 createRng():
  - WC/WSC/OWG Tech (SL/GS): Top 7 draw 1-7, 8-15 draw 8-15, 16-30 WCSL order.
  - WC/WSC/OWG Speed (DH/SG): Top 10 draw 6-15, 11-20 draw 1-5 & 16-20, 21-30 WCSL order.
  - 500-pt Overall WCSL hook places qualifying skiers at Bib 31+ ahead of regular FIS order.
  - COC/FIS/ENL: Top 15 FIS draw 1-15, 16+ sorted by FIS points asc.
- buildRun2StartList(): SL/GS Reverse-30 flip with 30th-place tie expansion and official Run 1 bib tie-break (lower Run 1 bib starts later in Run 2).

## 3. FIS Weather Jury & Reserve Start (www/js/engine/race/jury.js)
- Evaluates wind, visibility, snow/air temperature, and discipline safety thresholds across GREEN_LIGHT, DELAYED, LOWERED_RESERVE_START, and CANCELLED outcomes.
- Supports deterministic test overrides (skipJuryCancel, forceJuryDecision) while preserving realistic weather variability for Career Mode.

## 4. Full Race Weekend Engine (www/js/engine/race/raceWeekend.js)
- State machine exports: createRaceWeekend, runDhTrainingSession, prepareRun1, stepRun1Next, prepareRun2, stepRun2Next, finalizeRaceWeekend, replayRunFromState, simulateFullRaceWeekend.
- Features: mandatory DH Training eligibility & familiarity bonus, Reserve Start terrain slicing, sequential bib-by-bib snow/rut degradation, Run 1 -> Run 2 weather evolution & course reset, post-run ski wear/fatigue/injury/finance settlement.
- Zero-RAM replay architecture: stores deterministic replay specs instead of 60 live traces; replayRunFromState() reconstructs any skier's exact 5 Hz trace on demand.

## 5. Physics-Calibrated Fast Macro Solver (www/js/engine/race/macroSolver.js)
- solveMacroRace(): mirrors raceWeekend.js rules (draws, DH training, Jury, Reverse-30, FIS points, economy, wear/injury) without 50 Hz stepping so off-screen career calendar races resolve in milliseconds per 60-skier field.

## 6. Mobile Race Weekend UI (www/js/ui/weekendApp.js + www/css/weekend.css + www/index.html)
- Top mode switcher between Race Weekend (Step 3) and 1v1 Sandbox (Step 2 preserved intact).
- Guided mobile flow: Venue/Tier/Field/Preset/Weather controls, FIS Jury bulletin, mandatory DH Training gate, Wax & Tech Advisor, async chunked pacing (+1, +5, To My Bib, Ski My Run, To Final 5, Finish Run), Instant Macro Sim button, tabbed Leaderboard/Start List/FIS & Money center, and on-demand 2D Canvas replay with Leader Ghost overlay.

## 7. Known Calibration Note for Step 4
- Synthetic WC specialist fields currently show ~2.5s (SL) to ~3.9s (DH) gap from 1st to 10th (vs real-world WC ~1.0-1.5s). Re-tune WC rating variance and skill-to-physics scaling once real 2026-27 athlete rosters and venues are loaded in Step 4.

## 8. Verification Commands
- npm run test:engine
- npm run test:physics
- npm run test:models
- npm run test:race
- npm run dev
