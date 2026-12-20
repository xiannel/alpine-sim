# Step 1 Physics Engine Contract (for Step 2 Integration)

Pure headless ES Module engine in www/js/engine/ (re-exported via www/js/engine/index.js).
- Units: Strict SI (m, kg, s, rad, C).
- Timestep: Fixed 50 Hz (DT = 0.02s).
- PRNG: Seeded deterministic mulberry32 (createRng(seed)).
- Disciplines: Strictly 'DH' | 'SG' | 'GS' | 'SL' (Modern 2026+ FIS).

## 1. Unified Tier-1 Venue JSON
Same full-detail schema from age-15 Entry League up to World Cup:
- venue: { schemaVersion, id, name, country, baseAltitudeM, climate: { typicalAirTempC, typicalSnowSurface, windRisk, flatLightRisk }, courses[] }
- course: { id, name, disciplines[], gender, homologationTier ('WC'|'EC'|'FIS'|'ENTRY'), defaultSurface, sectors[], features[], snowZones[], waypoints[] }
- waypoint: { s, elevationM, headingDeg, widthLeftM, widthRightM, camberDeg }
- feature: { id, name, type ('jump'|'roller'|'compression'), centerS, lengthM, heightM }
- Load: const terrain = loadCourseTerrain(venueJson, courseId);
- Methods: terrain.sample(s, d), terrain.trackToWorld(s, d), terrain.worldToTrack(x, y, hintS)

## 2. Procedural FIS Gate Generator
- Call: const coursePlan = generateCourse(terrain, { discipline, seed, setterProfile, runNumber });
- setterProfile: 'classic' | 'turny' | 'fast' | 'rhythmic_trap'
- Returns: { seed, discipline, setterProfile, runNumber, startS, finishS, gates[], combos, stats }

## 3. physicalSkier Input Contract (Step 2 Adapter Target)
All skills & equipment ratings normalized 0.10 - 1.00:
- id, name, gender ('M'|'W'), massKg (45-115), heightM (1.45-2.08)
- skills: { carving, gliding, agility, strength, endurance, balance, airSense, lineIQ, composure, startExplosiveness }
- equipment: { skiLengthM?, skiRadiusM?, stiffness, edgeSharpness, waxMatch, suitAero, dinSetting? }
- tactics: { riskLevel (0-1), lineChoice ('tight'|'balanced'|'round'), tuckAggression (0-1), jumpAbsorption (0-1) }

## 4. raceConditions Input Contract
- { bibNumber, airTempC, snowTempC, windSpeedMs, windHeadingDeg, visibility (0.25-1), surfaceOverride, rutMultiplier }

## 5. simulateRun Output Contract
- Call: simulateRun({ terrain, coursePlan, physicalSkier, raceConditions, seed, recordTrace, traceHz })
- Returns: { status ('FINISHED'|'DNF'), discipline, venueId, courseId, skierId, bibNumber, timeSec, dnf, splits[], telemetrySummary, trace }
- dnf: null | { reason ('CRASH'|'MISSED_GATE'|'STRADDLE'|'BINDING_PRERELEASE'|'STALLED'), crashType, gateIndex, s, d, speedKmh, bindingReleased, impactG, injury: { injured, severity, bodyPart, recoveryDays } }
- telemetrySummary: { avgSpeedKmh, maxSpeedKmh, maxGLoad, avgSkidRatio, gatesCleared, totalGates, jumpsCount, longestJumpM, totalAirTimeSec, minStability, endFatigue, avgRutDepth }
