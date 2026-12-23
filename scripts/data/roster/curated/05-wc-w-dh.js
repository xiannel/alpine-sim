/**
 * Group 05: World Cup Women's Downhill (WC / W / DH)
 * Curated Oct 1, 2026 baseline — retirees, verified bios, speed stars & injury wear.
 */

export const GROUP_RETIRED = [
  'GUT BEHRAMI LARA',
  'VENIER STEPHANIE',
  'GISIN MICHELLE',
  'VONN LINDSEY',
];

export const GROUP_OVERRIDES = {
  // --- MARQUEE STARS ---
  'PIROVANO LAURA': {
    agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 68, structuralResilience: 84 },
    careerDna: { workEthic: 92, mentalResilience: 92 },
    wear: { knees: 76 },
  },
  'AICHER EMMA': {
    intrinsic: { riskAppetite: 74, structuralResilience: 90 },
    careerDna: { workEthic: 91, bigStageNerve: 93, mentalResilience: 92, ambition: 95 },
  },
  'HUETTER CORNELIA': {
    intrinsic: { structuralResilience: 76 },
    careerDna: { bigStageNerve: 88 },
    wear: { knees: 68, head: 84 },
  },
  'GOGGIA SOFIA': {
    intrinsic: { riskAppetite: 92, structuralResilience: 74 },
    extrinsic: { consistency: 81 },
    wear: { knees: 66 },
  },
  'LIE KAJSA VICKHOFF': {
    heightM: 1.67, massKg: 66.0, frame: 'medium',
    nature: 'fearless', natureTier: 2,
    intrinsic: { riskAppetite: 76, structuralResilience: 78 },
    careerDna: { bigStageNerve: 88 },
    wear: { knees: 72 },
  },
  'SUTER CORINNE': {
    intrinsic: { riskAppetite: 68, structuralResilience: 78 },
    careerDna: { ambition: 88 },
    wear: { knees: 72 },
  },
  'ROBINSON ALICE': {
    intrinsic: { riskAppetite: 78 },
    careerDna: { mentalResilience: 86 },
  },
  'SHIFFRIN MIKAELA': {
    intrinsic: { riskAppetite: 58, structuralResilience: 86 },
    wear: { knees: 82, back: 84 },
  },
  'MACUGA LAUREN': {
    intrinsic: { structuralResilience: 78 },
    careerDna: { mentalResilience: 84 },
    wear: { knees: 76 },
  },
  'VLHOVA PETRA': {
    intrinsic: { riskAppetite: 68, structuralResilience: 76 },
    careerDna: { bigStageNerve: 90, mentalResilience: 88 },
    wear: { knees: 66 },
  },
  'SCHEIB JULIA': {
    intrinsic: { riskAppetite: 74, structuralResilience: 78 },
    careerDna: { workEthic: 90, mentalResilience: 88, ambition: 92 },
    wear: { knees: 74 },
  },

  // --- TOP SPEED CONTENDERS ---
  'JOHNSON BREEZY': {
    heightM: 1.73, massKg: 70.0, frame: 'medium',
    nature: 'clutch', natureTier: 3, agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 74, structuralResilience: 74 },
    careerDna: { bigStageNerve: 96, mentalResilience: 92, ambition: 94 },
    wear: { knees: 66 },
  },
  'WEIDLE WINKELMANN KIRA': {
    heightM: 1.72, massKg: 67.0, frame: 'medium',
    intrinsic: { riskAppetite: 66 },
    careerDna: { bigStageNerve: 86, ambition: 90 },
  },
  'DELAGO NICOL': {
    nature: 'fierce', natureTier: 2,
    intrinsic: { riskAppetite: 82 },
    careerDna: { workEthic: 88, mentalResilience: 84 },
    wear: { knees: 78, upper: 82 },
  },
  'RAEDLER ARIANE': {
    heightM: 1.65, massKg: 58.0, frame: 'compact',
    intrinsic: { fiberBias: 50, riskAppetite: 66, structuralResilience: 76 },
    careerDna: { workEthic: 86, ambition: 88 },
    wear: { knees: 70 },
  },
  'WILES JACQUELINE': {
    nature: 'grinder', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { fiberBias: 50, riskAppetite: 68, structuralResilience: 74 },
    careerDna: { mentalResilience: 92 },
    wear: { knees: 64 },
  },
  'ORTLIEB NINA': {
    heightM: 1.78, massKg: 64.0, frame: 'compact',
    intrinsic: { riskAppetite: 74, structuralResilience: 62 },
    careerDna: { bigStageNerve: 89, mentalResilience: 94 },
    wear: { knees: 62, upper: 76 },
  },
  'LEDECKA ESTER': {
    intrinsic: { riskAppetite: 76 },
    careerDna: { bigStageNerve: 94, mentalResilience: 88 },
  },
  'MIRADOLI ROMANE': {
    nature: 'fearless', natureTier: 2,
    intrinsic: { riskAppetite: 76, structuralResilience: 78 },
    careerDna: { bigStageNerve: 88 },
    wear: { knees: 74 },
  },
  'EGGER MAGDALENA': {
    nature: 'steadfast', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 64 },
    careerDna: { bigStageNerve: 82, ambition: 86 },
  },
  'MONSEN MARTE': {
    nature: 'relentless', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 78 },
    careerDna: { workEthic: 84 },
    wear: { knees: 80 },
  },
  'DELAGO NADIA': {
    heightM: 1.73, massKg: 70.0, frame: 'medium',
    nature: 'clutch', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 68 },
    careerDna: { workEthic: 86, ambition: 88 },
  },
  'CURTONI ELENA': {
    intrinsic: { structuralResilience: 80 },
    careerDna: { workEthic: 90, bigStageNerve: 88, mentalResilience: 90 },
    wear: { knees: 76, back: 74 },
  },
  'MOLLIN ALLISON': {
    nature: 'fearless', natureTier: 2,
    intrinsic: { fiberBias: 48, riskAppetite: 68, structuralResilience: 82 },
    careerDna: { bigStageNerve: 82, ambition: 88 },
  },
  'BLANC MALORIE': {
    heightM: 1.78, massKg: 65.0, frame: 'compact',
    nature: 'fearless', natureTier: 2, agingCurve: 'early_bloomer',
    intrinsic: { riskAppetite: 74, structuralResilience: 80 },
    careerDna: { bigStageNerve: 88, ambition: 92 },
    wear: { knees: 78 },
  },
  'SCHMITT JANINE': {
    intrinsic: { riskAppetite: 64, structuralResilience: 84 },
    careerDna: { bigStageNerve: 76 },
  },
  'FLURY JASMINE': {
    nature: 'clutch', natureTier: 2,
    intrinsic: { riskAppetite: 66, structuralResilience: 70 },
    careerDna: { bigStageNerve: 91 },
    wear: { knees: 62 },
  },
  'WRIGHT ISABELLA': {
    heightM: 1.73, massKg: 69.0, frame: 'medium',
  },
  'CASHMAN KEELY': {
    heightM: 1.80, massKg: 73.0, frame: 'medium',
    nature: 'steadfast', natureTier: 2, agingCurve: 'normal',
    careerDna: { workEthic: 86 },
  },
  'GAUCHE LAURA': {
    intrinsic: { riskAppetite: 64 },
  },
  'MELESI ROBERTA': {
    nature: 'calculated', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 60, structuralResilience: 84 },
    careerDna: { workEthic: 88, ambition: 86 },
  },
  'FEST NADINE': {
    intrinsic: { riskAppetite: 74, structuralResilience: 80 },
  },
  'DURRER DELIA': {
    careerDna: { bigStageNerve: 76 },
  },
  'CERUTTI CAMILLE': {
    nature: 'clutch', natureTier: 2, agingCurve: 'normal',
    careerDna: { workEthic: 82, ambition: 88 },
    wear: { knees: 74 },
  },

  // --- MID-PACK COMEBACKS, BIOS & OUTLIER CLEANUP ---
  'CUTLER HALEY': {
    heightM: 1.71, massKg: 67.0, frame: 'medium',
    nature: 'steadfast', natureTier: 2,
    intrinsic: { riskAppetite: 60 },
    careerDna: { mentalResilience: 76 },
  },
  'GROB STEFANIE': {
    careerDna: { bigStageNerve: 78, mentalResilience: 76, ambition: 88 },
  },
  'HAASER RICARDA': {
    nature: 'steadfast', natureTier: 2,
    intrinsic: { riskAppetite: 62, structuralResilience: 76 },
    wear: { knees: 68 },
  },
  'MING NUFER PRISKA': {
    intrinsic: { structuralResilience: 82 },
    wear: { knees: 78 },
  },
  'SUTER JASMINA': {
    intrinsic: { fiberBias: 48 },
    careerDna: { bigStageNerve: 76 },
  },
  'THALER SARA': {
    heightM: 1.74, massKg: 68.0, frame: 'medium',
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 62 },
    careerDna: { mentalResilience: 74 },
  },
  'MATHIS JASMIN': {
    heightM: 1.68, massKg: 64.0, frame: 'medium',
  },
  'GRENIER VALERIE': {
    intrinsic: { riskAppetite: 68, structuralResilience: 78 },
    careerDna: { mentalResilience: 88, ambition: 90 },
    wear: { knees: 74, upper: 78 },
  },
  'BOCOCK MARY': {
    intrinsic: { fiberBias: 52, riskAppetite: 62 },
  },
  'SCHOEPF EMILY': {
    careerDna: { workEthic: 84, bigStageNerve: 74 },
  },
  'MORENO CANDE': {
    heightM: 1.70, massKg: 66.0, frame: 'medium',
    intrinsic: { riskAppetite: 62, structuralResilience: 80 },
    wear: { knees: 76 },
  },
  'WEMBSTAD INNI HOLM': {
    intrinsic: { fiberBias: 48 },
    careerDna: { mentalResilience: 74 },
  },
  'SPIELBERGER CARMEN': {
    nature: 'stoic', natureTier: 2,
    careerDna: { workEthic: 78 },
  },
  'MANGAN TRICIA': {
    nature: 'stoic', natureTier: 2,
    intrinsic: { riskAppetite: 60 },
    careerDna: { workEthic: 78 },
  },
  'ZENERE ASJA': {
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 62 },
    careerDna: { bigStageNerve: 84, ambition: 86 },
  },
  'BASSINO MARTA': {
    nature: 'calculated', natureTier: 2,
    intrinsic: { riskAppetite: 64, structuralResilience: 78 },
    careerDna: { bigStageNerve: 88, mentalResilience: 84 },
    wear: { knees: 70 },
  },
  'SCHILCHER ANNA': {
    careerDna: { workEthic: 76 },
  },
  'GRILL LISA': {
    intrinsic: { structuralResilience: 72 },
    careerDna: { bigStageNerve: 74, mentalResilience: 80 },
    wear: { knees: 72 },
  },
  'PLESHKOVA JULIA': {
    intrinsic: { riskAppetite: 60 },
    careerDna: { bigStageNerve: 80, ambition: 84 },
  },
  'DORIGO FABIANA': {
    intrinsic: { riskAppetite: 60 },
    careerDna: { mentalResilience: 76 },
  },
  'MEYER GARANCE': {
    heightM: 1.71, massKg: 66.0, frame: 'medium',
  },
  'ALLEMAND SARA': {
    heightM: 1.72, massKg: 66.0, frame: 'medium',
    agingCurve: 'normal',
    careerDna: { workEthic: 86 },
  },
  'MUZAFERIJA ELVEDINA': {
    intrinsic: { structuralResilience: 84 },
    careerDna: { bigStageNerve: 76 },
  },
  'GHISALBERTI ILARIA': {
    intrinsic: { riskAppetite: 60 },
    careerDna: { workEthic: 78 },
  },
  'ALLENBACH DANIA': {
    heightM: 1.72, massKg: 64.0, frame: 'medium',
    careerDna: { bigStageNerve: 80 },
  },
  'GRAY CASSIDY': {
    careerDna: { ambition: 86 },
  },
  'ESCANE DORIANE': {
    intrinsic: { riskAppetite: 60 },
    careerDna: { bigStageNerve: 74 },
  },
  'BUERGLER VIKTORIA': {
    nature: 'obsessive', natureTier: 2, agingCurve: 'normal',
  },
  'ALPHAND ESTELLE': {
    intrinsic: { structuralResilience: 84 },
    careerDna: { bigStageNerve: 82 },
  },
  'BRUNNER STEPHANIE': {
    nature: 'fierce', natureTier: 2,
    intrinsic: { structuralResilience: 74 },
    wear: { knees: 64 },
  },
};
