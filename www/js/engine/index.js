export const ENGINE_INFO = Object.freeze({
  name: 'alpine-sim-engine',
  version: '0.1.0',
  eraSpan: '2026+',
  headless: true,
});

export function getEngineStatus() {
  return {
    ...ENGINE_INFO,
    ready: true,
    runtime: typeof process !== 'undefined' && process.versions?.node ? 'node' : 'browser',
  };
}

export * from './physics/constants.js';
export * from './physics/prng.js';
export * from './physics/terrain.js';
export * from './physics/courseGenerator.js';
export * from './physics/forces.js';
export * from './physics/runSim.js';

// Step 2: Athlete, Equipment, Weather & Physics Adapter Models
export * from "./models/athlete.js";
export * from "./models/equipment.js";
export * from "./models/weather.js";
export * from "./models/skierAdapter.js";

// Step 3: Official FIS Race Weekend Engine, Jury & Macro Solver
export * from "./race/fisPoints.js";
export * from "./race/startList.js";
export * from "./race/jury.js";
export * from "./race/raceWeekend.js";
export * from "./race/macroSolver.js";

// Step 4A: Global 2026-27 Unified Tier-1 Venue & Course Library
export * from "./data/venueRegistry.js";

// Step 4B: Oct 1, 2026 Real FIS 5,000-Skier Roster Loader
export * from "./data/rosterLoader.js";

export * from "./race/replaySynthesizer.js";
