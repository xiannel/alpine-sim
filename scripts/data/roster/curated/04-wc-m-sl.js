/**
 * Group 04: World Cup Men's Slalom (WC / M / SL)
 * Curated Oct 1, 2026 baseline — retiree, verified bios, slalom stars & injury wear.
 */

export const GROUP_RETIRED = [
  'ROCHAT MARC',
];

export const GROUP_OVERRIDES = {
  // --- MARQUEE SLALOM STAR ---
  'NOEL CLEMENT': {
    intrinsic: { riskAppetite: 68 },
    extrinsic: { quickFeetRhythm: 96 },
  },

  // --- TOP SLALOM CONTENDERS ---
  'RASSAT PACO': {
    heightM: 1.77, massKg: 75.0, frame: 'medium',
    nature: 'fearless', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 76 },
    careerDna: { workEthic: 91, bigStageNerve: 84, mentalResilience: 88 },
  },
  'MATT MICHAEL': {
    nature: 'clutch', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 66 },
    careerDna: { bigStageNerve: 91, mentalResilience: 89 },
  },
  'MARCHANT ARMAND': {
    nature: 'steadfast', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 66, structuralResilience: 72 },
    careerDna: { bigStageNerve: 89, mentalResilience: 92 },
    wear: { knees: 64 },
  },
  'AMIEZ STEVEN': {
    heightM: 1.79, massKg: 78.0, frame: 'medium',
    nature: 'clinical', natureTier: 2,
    careerDna: { bigStageNerve: 82, mentalResilience: 86 },
  },
  'YULE DANIEL': {
    nature: 'calculated', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 66 },
    careerDna: { bigStageNerve: 88 },
  },
  'TAYLOR LAURIE': {
    heightM: 1.80, massKg: 76.0, frame: 'medium',
    nature: 'steadfast', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { fiberBias: 82, speedNerve: 86, riskAppetite: 64 },
    careerDna: { workEthic: 90, bigStageNerve: 86 },
  },
  'POPOV ALBERT': {
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 74 },
  },
  'SANDVIK OSCAR ANDREAS': {
    nature: 'fearless', natureTier: 2, agingCurve: 'early_bloomer',
    careerDna: { ambition: 90 },
  },
  'ITEN MATTHIAS': {
    nature: 'steadfast', natureTier: 1,
    intrinsic: { riskAppetite: 62 },
  },
  'RITCHIE BENJAMIN': {
    heightM: 1.90, massKg: 86.0, frame: 'medium',
    nature: 'fierce', natureTier: 2,
    intrinsic: { fiberBias: 80, structuralResilience: 80, riskAppetite: 68 },
    careerDna: { workEthic: 78 },
  },
  'MAJOR BILLY': {
    heightM: 1.80, massKg: 77.0, frame: 'medium',
    intrinsic: { fiberBias: 74 },
    careerDna: { ambition: 84 },
  },
  'ZENHAEUSERN RAMON': {
    nature: 'steadfast', natureTier: 2,
    intrinsic: { riskAppetite: 62 },
    careerDna: { ambition: 92 },
  },

  // --- MID-PACK SPECIALISTS & OUTLIER CLEANUP ---
  'SACCARDI TOMMASO': {
    intrinsic: { structuralResilience: 78 },
    careerDna: { workEthic: 76, ambition: 86 },
  },
  'KASTLUNGER TOBIAS': {
    careerDna: { ambition: 86 },
  },
  'SALARICH BAUCELLS JOAQUIM': {
    careerDna: { mentalResilience: 84 },
  },
  'JAKOBSEN KRISTOFFER': {
    heightM: 1.75, massKg: 80.0, frame: 'medium',
    nature: 'wild', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 84 },
    careerDna: { bigStageNerve: 82, ambition: 84 },
    extrinsic: { quickFeetRhythm: 85, consistency: 68 },
  },
  'PERTL ADRIAN': {
    nature: 'clutch', natureTier: 2,
    intrinsic: { fiberBias: 74, riskAppetite: 62 },
    careerDna: { ambition: 78 },
    wear: { knees: 74 },
  },
  'SEYMOUR JETT': {
    heightM: 1.73, massKg: 73.0, frame: 'medium',
    intrinsic: { riskAppetite: 66 },
    careerDna: { bigStageNerve: 80 },
  },
  'PUCKETT COOPER': {
    intrinsic: { structuralResilience: 78, riskAppetite: 60 },
    careerDna: { workEthic: 76 },
  },
  'WISSTING GUSTAV': {
    intrinsic: { riskAppetite: 62 },
  },
  'BARBERA CORRADO': {
    intrinsic: { fiberBias: 82 },
  },
  'HERLAND JOHS BRAATHEN': {
    intrinsic: { riskAppetite: 58 },
    careerDna: { ambition: 86 },
  },
  'HANSSON WILLIAM': {
    intrinsic: { fiberBias: 70 },
    careerDna: { workEthic: 76 },
  },
  'SIMONET SANDRO': {
    careerDna: { bigStageNerve: 76, ambition: 76 },
  },
  'HIMMELSBACH FABIAN': {
    careerDna: { ambition: 82 },
  },
  'MCADAM HUGH': {
    intrinsic: { riskAppetite: 60 },
  },
  'CARRICK SMITH FREDDY': {
    agingCurve: 'early_bloomer',
  },
  'LESSARD RAPHAEL': {
    careerDna: { workEthic: 72 },
  },
  'LINBERG HERMANN FJELDAVLIE': {
    careerDna: { workEthic: 74 },
  },
  'DRUKAROV ANDREJ': {
    intrinsic: { structuralResilience: 84 },
  },
};
