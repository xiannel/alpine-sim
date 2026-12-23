/**
 * Group 03: World Cup Men's Giant Slalom (WC / M / GS)
 * Curated Oct 1, 2026 baseline — retirees, verified bios, tech stars & injury wear.
 */

export const GROUP_RETIRED = [
  'STEFFEY GEORGE',
  'FORD TOMMY',
];

export const GROUP_OVERRIDES = {
  // --- MARQUEE TECH STARS ---
  'BRENNSTEINER STEFAN': {
    heightM: 1.84, massKg: 85.0, frame: 'medium',
    intrinsic: { riskAppetite: 64, structuralResilience: 76 },
    wear: { knees: 68 },
  },
  'KRISTOFFERSEN HENRIK': {
    intrinsic: { riskAppetite: 68 },
    careerDna: { mentalResilience: 86 },
  },
  'HAUGAN TIMON': {
    heightM: 1.78, massKg: 78.0, frame: 'medium',
    intrinsic: { riskAppetite: 62 },
    careerDna: { bigStageNerve: 91 },
  },
  'ZUBCIC FILIP': {
    careerDna: { bigStageNerve: 86 },
    extrinsic: { carvingEdgeFeel: 90 },
  },
  'STEEN OLSEN ALEXANDER': {
    intrinsic: { structuralResilience: 76 },
    wear: { knees: 74 },
  },
  'FELLER MANUEL': {
    intrinsic: { riskAppetite: 80 },
    careerDna: { bigStageNerve: 84 },
    wear: { back: 68, knees: 80 },
  },
  'STRASSER LINUS': {
    intrinsic: { riskAppetite: 66 },
    careerDna: { bigStageNerve: 94, ambition: 88 },
  },

  // --- TOP GS CONTENDERS & RISING STARS ---
  'VINATZER ALEX': {
    heightM: 1.89, massKg: 81.0, frame: 'compact',
    nature: 'fierce', natureTier: 2,
    intrinsic: { riskAppetite: 74 },
    careerDna: { bigStageNerve: 86 },
    extrinsic: { consistency: 79 },
  },
  'ANGUENOT LEO': {
    heightM: 1.82, massKg: 79.0, frame: 'medium',
    nature: 'fearless', natureTier: 2,
    intrinsic: { riskAppetite: 72 },
    careerDna: { bigStageNerve: 85 },
    extrinsic: { carvingEdgeFeel: 90 },
  },
  'GRATZ FABIAN': {
    nature: 'steadfast', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 64 },
  },
  'KRANJEC ZAN': {
    heightM: 1.76, massKg: 77.0, frame: 'medium',
    careerDna: { bigStageNerve: 88 },
    extrinsic: { carvingEdgeFeel: 93, consistency: 89 },
  },
  'MAES SAM': {
    intrinsic: { riskAppetite: 64 },
    careerDna: { bigStageNerve: 86, mentalResilience: 88 },
  },
  'AERNI LUCA': {
    nature: 'steadfast', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 64 },
    careerDna: { bigStageNerve: 88 },
    wear: { back: 78 },
  },
  'TUMLER THOMAS': {
    nature: 'steadfast', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 62 },
    careerDna: { bigStageNerve: 91 },
    wear: { back: 72 },
  },
  'FAVROT THIBAUT': {
    intrinsic: { riskAppetite: 62, structuralResilience: 82 },
    careerDna: { bigStageNerve: 84 },
    wear: { knees: 78 },
  },
  'STURM JOSHUA': {
    intrinsic: { riskAppetite: 64 },
    careerDna: { bigStageNerve: 83 },
  },
  'VERDU JOAN': {
    nature: 'fierce', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 74, structuralResilience: 74 },
    careerDna: { bigStageNerve: 86 },
    wear: { knees: 66 },
  },
  'SCHMID ALEXANDER': {
    nature: 'grinder', natureTier: 2, agingCurve: 'normal',
    intrinsic: { structuralResilience: 78 },
    careerDna: { bigStageNerve: 84, ambition: 82 },
    wear: { knees: 72 },
  },
  'SOLBERG EIRIK HYSTAD': {
    nature: 'fearless', natureTier: 2, agingCurve: 'early_bloomer',
    intrinsic: { fiberBias: 76, riskAppetite: 70 },
    careerDna: { bigStageNerve: 86 },
  },
  'BORSOTTI GIOVANNI': {
    nature: 'steadfast', natureTier: 1, agingCurve: 'late_bloomer',
    wear: { knees: 76 },
  },
  'SARCHETT RYDER': {
    intrinsic: { riskAppetite: 62 },
  },
  'DELLA VITE FILIPPO': {
    careerDna: { bigStageNerve: 78, mentalResilience: 75 },
  },
  'PARAND LOEVAN': {
    agingCurve: 'normal',
    intrinsic: { structuralResilience: 86 },
    careerDna: { bigStageNerve: 80 },
  },
  'AX SWARTZ FABIAN': {
    careerDna: { bigStageNerve: 78 },
  },

  // --- TECH & SLALOM CROSSOVERS + OUTLIER CLEANUP ---
  'READ ERIK': {
    intrinsic: { riskAppetite: 58 },
    careerDna: { bigStageNerve: 82, mentalResilience: 78 },
  },
  'GRAHL MADSEN HANS': {
    intrinsic: { speedNerve: 84 },
    careerDna: { mentalResilience: 76 },
  },
  'PALAMARAS NICKCO': {
    intrinsic: { riskAppetite: 58 },
    careerDna: { bigStageNerve: 78 },
  },
  'ROENNGREN MATTIAS': {
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 60 },
  },
  'MUHLEN SCHULTE LOUIS': {
    nature: 'stoic', natureTier: 2,
    intrinsic: { riskAppetite: 58 },
  },
  'BRAEKKEN THEODOR': {
    heightM: 1.79, massKg: 77.0, frame: 'medium',
  },
  'HALLBERG EDUARD': {
    heightM: 1.81, massKg: 78.0, frame: 'medium',
    nature: 'fierce', natureTier: 2, agingCurve: 'early_bloomer',
    careerDna: { mentalResilience: 88, ambition: 92 },
  },
  'GARAY FERNANDEZ AINGERU': {
    intrinsic: { fiberBias: 76, structuralResilience: 72 },
  },
  'AULNETTE AUGUSTE': {
    intrinsic: { riskAppetite: 58 },
  },
  'GSTREIN FABIO': {
    nature: 'calculated', natureTier: 2,
    intrinsic: { riskAppetite: 64 },
    careerDna: { mentalResilience: 88, ambition: 88 },
  },
  'MEISSL CHRISTOPH': {
    heightM: 1.79, massKg: 75.0, frame: 'compact',
    intrinsic: { fiberBias: 82 },
  },
  'AIHARA SHIRO': {
    intrinsic: { riskAppetite: 58 },
  },
  'KOLEGA SAMUEL': {
    heightM: 1.90, massKg: 80.0, frame: 'compact',
    nature: 'steadfast', natureTier: 2,
    intrinsic: { riskAppetite: 62 },
    careerDna: { workEthic: 90, bigStageNerve: 82 },
  },
  'MUFFAT JEANDET VICTOR': {
    nature: 'steadfast', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { structuralResilience: 78 },
    wear: { knees: 70 },
  },
  'SALA TOMMASO': {
    nature: 'grinder', natureTier: 2,
    intrinsic: { riskAppetite: 60, structuralResilience: 80 },
    careerDna: { mentalResilience: 86 },
    wear: { knees: 76 },
  },
  'GREBER JAKOB': {
    intrinsic: { riskAppetite: 58 },
  },
  'ROESLE FELIX': {
    heightM: 1.80, massKg: 84.0, frame: 'medium',
    careerDna: { bigStageNerve: 80 },
  },
  'RASCHNER DOMINIK': {
    intrinsic: { riskAppetite: 62 },
    extrinsic: { softSlushFeel: 88, rutRoughHandling: 88 },
  },
  'DESGRIPPES HUGO': {
    intrinsic: { riskAppetite: 60 },
  },
  'DEL CAMPO HERNANDEZ JUAN': {
    nature: 'grinder', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 58 },
  },
  'RODES ISTOK': {
    intrinsic: { fiberBias: 78 },
  },
  'NEF TANGUY': {
    heightM: 1.87, massKg: 82.0, frame: 'compact',
    nature: 'calculated', natureTier: 2,
    intrinsic: { riskAppetite: 66 },
    careerDna: { bigStageNerve: 91, ambition: 90 },
  },
};
