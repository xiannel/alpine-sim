// Pure SI units throughout: meters (m), kilograms (kg), seconds (s), radians (rad), Kelvin/Celsius.

export const GRAVITY = 9.80665;          // m/s^2
export const DT = 0.02;                  // 50 Hz fixed physics timestep (s)
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

// Standard atmosphere constants for altitude-adjusted aerodynamic drag
export const SEA_LEVEL_PRESSURE_PA = 101325;
export const SEA_LEVEL_TEMP_K = 288.15;
export const TEMP_LAPSE_RATE = 0.0065;   // K/m
export const AIR_GAS_CONSTANT = 287.058; // J/(kg*K)
export const BAROMETRIC_EXP = GRAVITY / (AIR_GAS_CONSTANT * TEMP_LAPSE_RATE);

/**
 * Computes air density rho (kg/m^3) at a given altitude (m) and air temperature (C).
 * High-altitude venues (e.g., Beaver Creek ~3400m) have noticeably thinner air than sea level.
 */
export function computeAirDensity(altitudeM, airTempC = -5) {
  const clampedAlt = Math.max(-500, Math.min(6000, altitudeM));
  const pressurePa =
    SEA_LEVEL_PRESSURE_PA *
    Math.pow(1 - (TEMP_LAPSE_RATE * clampedAlt) / SEA_LEVEL_TEMP_K, BAROMETRIC_EXP);
  const tempK = Math.max(210, airTempC + 273.15);
  return pressurePa / (AIR_GAS_CONSTANT * tempK);
}

// Strictly 4 Alpine Disciplines (Modern 2026+ FIS)
export const DISCIPLINES = Object.freeze(['DH', 'SG', 'GS', 'SL']);

/**
 * Modern 2026+ FIS Homologation, Gate & Equipment Rules.
 * Vertical drops cover the full career ladder from Entry League / local FIS hills up to World Cup.
 */
export const DISCIPLINE_RULES = Object.freeze({
  DH: Object.freeze({
    code: 'DH',
    name: 'Downhill',
    category: 'speed',
    runs: 1,
    verticalDropByGenderM: {
      M: { WC: { min: 800, max: 1100 }, EC: { min: 500, max: 1100 }, FIS: { min: 450, max: 1100 }, ENTRY: { min: 350, max: 650 } },
      W: { WC: { min: 450, max: 800 }, EC: { min: 450, max: 800 }, FIS: { min: 450, max: 800 }, ENTRY: { min: 350, max: 650 } },
    },
    verticalDropM: {
      WC: { min: 800, max: 1100 },
      EC: { min: 500, max: 1100 },
      FIS: { min: 450, max: 1100 },
      ENTRY: { min: 350, max: 650 },
    },
    gateSpacingM: { min: 45, max: 155 },
    gateWidthM: { min: 8, max: 12 },
    typicalSpeedKmh: { min: 95, max: 148 },
    skiRegulations: {
      M: { minLengthM: 2.18, minRadiusM: 50 },
      W: { minLengthM: 2.10, minRadiusM: 50 },
    },
  }),
  SG: Object.freeze({
    code: 'SG',
    name: 'Super-G',
    category: 'speed',
    runs: 1,
    verticalDropByGenderM: {
      M: { WC: { min: 400, max: 650 }, EC: { min: 350, max: 650 }, FIS: { min: 350, max: 650 }, ENTRY: { min: 250, max: 500 } },
      W: { WC: { min: 400, max: 600 }, EC: { min: 350, max: 600 }, FIS: { min: 350, max: 600 }, ENTRY: { min: 250, max: 500 } },
    },
    verticalDropM: {
      WC: { min: 400, max: 650 },
      EC: { min: 350, max: 650 },
      FIS: { min: 350, max: 650 },
      ENTRY: { min: 250, max: 500 },
    },
    gateSpacingM: { min: 25, max: 72 },
    gateWidthM: { min: 6, max: 8 },
    typicalSpeedKmh: { min: 75, max: 122 },
    skiRegulations: {
      M: { minLengthM: 2.10, minRadiusM: 45 },
      W: { minLengthM: 2.05, minRadiusM: 40 },
    },
  }),
  GS: Object.freeze({
    code: 'GS',
    name: 'Giant Slalom',
    category: 'tech',
    runs: 2,
    verticalDropByGenderM: {
      M: { WC: { min: 250, max: 450 }, EC: { min: 250, max: 450 }, FIS: { min: 250, max: 450 }, ENTRY: { min: 180, max: 350 } },
      W: { WC: { min: 250, max: 400 }, EC: { min: 250, max: 400 }, FIS: { min: 250, max: 400 }, ENTRY: { min: 180, max: 350 } },
    },
    verticalDropM: {
      WC: { min: 250, max: 450 },
      EC: { min: 250, max: 450 },
      FIS: { min: 250, max: 450 },
      ENTRY: { min: 180, max: 350 },
    },
    gateSpacingM: { min: 18, max: 34 },
    gateWidthM: { min: 4, max: 8 },
    typicalSpeedKmh: { min: 52, max: 88 },
    skiRegulations: {
      M: { minLengthM: 1.93, minRadiusM: 30 },
      W: { minLengthM: 1.88, minRadiusM: 30 },
    },
  }),
  SL: Object.freeze({
    code: 'SL',
    name: 'Slalom',
    category: 'tech',
    runs: 2,
    verticalDropByGenderM: {
      M: { WC: { min: 180, max: 220 }, EC: { min: 140, max: 220 }, FIS: { min: 140, max: 220 }, ENTRY: { min: 100, max: 180 } },
      W: { WC: { min: 140, max: 220 }, EC: { min: 140, max: 220 }, FIS: { min: 140, max: 220 }, ENTRY: { min: 100, max: 180 } },
    },
    verticalDropM: {
      WC: { min: 180, max: 220 },
      EC: { min: 140, max: 220 },
      FIS: { min: 140, max: 220 },
      ENTRY: { min: 100, max: 180 },
    },
    gateSpacingM: { min: 6, max: 13 }, // Hairpins/flushes use 4.5-6m internal spacing
    gateWidthM: { min: 4, max: 6 },
    typicalSpeedKmh: { min: 34, max: 62 },
    skiRegulations: {
      M: { minLengthM: 1.65, minRadiusM: 12.5 },
      W: { minLengthM: 1.55, minRadiusM: 11.5 },
    },
  }),
});

/**
 * Snow surface physical profiles.
 * - baseMu: kinetic glide friction coefficient at ideal wax match
 * - edgeGrip: max lateral grip multiplier before skidding/washout
 * - wearRate: how rapidly bibs carve ruts into this surface
 * - hardness: 0 (slush) to 1 (water-injected World Cup ice)
 */
export const SNOW_SURFACES = Object.freeze({
  injected_ice: Object.freeze({
    baseMu: 0.024,
    edgeGrip: 0.92,
    wearRate: 0.22,
    hardness: 0.98,
  }),
  hard_packed: Object.freeze({
    baseMu: 0.032,
    edgeGrip: 1.08,
    wearRate: 0.50,
    hardness: 0.80,
  }),
  packed_powder: Object.freeze({
    baseMu: 0.044,
    edgeGrip: 1.15,
    wearRate: 0.85,
    hardness: 0.55,
  }),
  granular_salted: Object.freeze({
    baseMu: 0.038,
    edgeGrip: 1.02,
    wearRate: 0.72,
    hardness: 0.68,
  }),
  spring_slush: Object.freeze({
    baseMu: 0.068,
    edgeGrip: 0.86,
    wearRate: 1.35,
    hardness: 0.30,
  }),
});
