/**
 * Group 01: World Cup Men's Downhill (WC / M / DH)
 * Curated Oct 1, 2026 baseline — bio, Alpine Nature, intrinsic/extrinsic flavor & injury wear.
 */

export const GROUP_RETIRED = [
  'THEAUX ADRIEN',
  'FRANZ MAX',
  'GOLDBERG JARED',
  'WINTERS LUKE',
  'SEGER RILEY',
];

export const GROUP_OVERRIDES = {
  // --- MARQUEE HEADLINERS (refined) ---
  'ODERMATT MARCO': {
    intrinsic: { riskAppetite: 74 },
    extrinsic: { legStrength: 93 },
  },
  'VON ALLMEN FRANJO': {
    intrinsic: { riskAppetite: 84 },
    careerDna: { bigStageNerve: 96 },
  },
  'PARIS DOMINIK': {
    heightM: 1.83, massKg: 100.0, frame: 'heavy',
    intrinsic: { riskAppetite: 72 },
    wear: { knees: 74 },
  },
  'KRIECHMAYR VINCENT': {
    heightM: 1.85, massKg: 90.0, frame: 'heavy',
    intrinsic: { riskAppetite: 62 },
    extrinsic: { iceGrip: 93, softSlushFeel: 91 },
  },
  'MONNEY ALEXIS': {
    intrinsic: { riskAppetite: 78 },
    extrinsic: { iceGrip: 93 },
  },
  'SCHWARZ MARCO': {
    heightM: 1.84, massKg: 88.0, frame: 'medium',
    intrinsic: { riskAppetite: 54 },
    wear: { knees: 74, back: 80 },
  },
  'SARRAZIN CYPRIEN': {
    intrinsic: { riskAppetite: 86 },
    extrinsic: { iceGrip: 95, softSlushFeel: 84 },
    wear: { head: 65 },
  },

  // --- TOP CONTENDERS & FULL WC DH FIELD ---
  'FRANZONI GIOVANNI': {
    heightM: 1.83, massKg: 85.0, frame: 'medium',
    nature: 'fearless', natureTier: 2, agingCurve: 'early_bloomer',
    intrinsic: { riskAppetite: 78 },
    careerDna: { bigStageNerve: 93, workEthic: 86 },
    extrinsic: { glidingAero: 92, carvingEdgeFeel: 88 },
  },
  'SCHIEDER FLORIAN': {
    heightM: 1.80, massKg: 92.0, frame: 'heavy',
    nature: 'clutch', natureTier: 2,
    careerDna: { ambition: 86 },
    extrinsic: { iceGrip: 92 },
  },
  'ALLEGRE NILS': {
    heightM: 1.80, massKg: 85.0, frame: 'medium',
    nature: 'steadfast', natureTier: 2, agingCurve: 'late_bloomer',
    extrinsic: { glidingAero: 90 },
  },
  'COCHRAN SIEGLE RYAN': {
    nature: 'calculated', natureTier: 2,
    extrinsic: { carvingEdgeFeel: 88 },
    wear: { knees: 76, upperBody: 78 },
  },
  'ROGENTIN STEFAN': {
    heightM: 1.84, massKg: 80.0, frame: 'compact',
  },
  'HEMETSBERGER DANIEL': {
    heightM: 1.85, massKg: 90.0, frame: 'heavy',
  },
  'CASSE MATTIA': {
    nature: 'grinder', natureTier: 2, agingCurve: 'late_bloomer',
    extrinsic: { glidingAero: 91, iceGrip: 90, softSlushFeel: 83 },
  },
  'HROBAT MIHA': {
    nature: 'fearless', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { riskAppetite: 80 },
  },
  'ALEXANDER CAMERON': {
    heightM: 1.80, massKg: 84.0, frame: 'medium',
    nature: 'clutch', natureTier: 2,
    intrinsic: { riskAppetite: 74 },
    wear: { knees: 72 },
  },
  'MUZATON MAXENCE': {
    heightM: 1.79, massKg: 81.0, frame: 'medium',
    nature: 'fearless', natureTier: 2, agingCurve: 'late_bloomer',
    extrinsic: { recoverySave: 95 },
  },
  'ALLIOD BENJAMIN JACQUES': {
    heightM: 1.84, massKg: 86.0, frame: 'medium',
  },
  'SEJERSTED ADRIAN SMISETH': {
    heightM: 1.85, massKg: 89.0, frame: 'medium',
    nature: 'wild', natureTier: 2,
    intrinsic: { riskAppetite: 84 },
    extrinsic: { consistency: 77 },
    wear: { knees: 74 },
  },
  'MURISIER JUSTIN': {
    nature: 'grinder', natureTier: 2, agingCurve: 'late_bloomer',
    extrinsic: { carvingEdgeFeel: 86 },
    wear: { knees: 68 },
  },
  'HAASER RAPHAEL': {
    heightM: 1.83, massKg: 84.0, frame: 'medium',
  },
  'MIGGIANO ALESSIO': {
    intrinsic: { riskAppetite: 62 },
  },
  'ALPHAND NILS': {
    heightM: 1.82, massKg: 83.0, frame: 'medium',
    intrinsic: { riskAppetite: 64 },
  },
  'INNERHOFER CHRISTOF': {
    nature: 'fearless', natureTier: 2, agingCurve: 'late_bloomer',
    intrinsic: { fiberBias: 48, speedNerve: 92 },
    extrinsic: { iceGrip: 90, softSlushFeel: 82 },
    wear: { knees: 70 },
  },
  'LEHTO ELIAN': {
    heightM: 1.85, massKg: 87.0, frame: 'medium',
    nature: 'fearless', natureTier: 2,
  },
  'NEGOMIR KYLE': {
    nature: 'grinder', natureTier: 1,
  },
  'CRAWFORD JAMES': {
    heightM: 1.75, massKg: 82.0, frame: 'heavy',
    careerDna: { bigStageNerve: 94 },
    extrinsic: { legStrength: 88, iceGrip: 91 },
  },
  'VOGT LUIS': {
    heightM: 1.84, massKg: 86.0, frame: 'medium',
  },
  'MONSEN FELIX': {
    heightM: 1.92, massKg: 95.0, frame: 'medium',
  },
  'BENNETT BRYCE': {
    heightM: 2.00, massKg: 98.0, frame: 'medium',
    nature: 'stoic', natureTier: 2,
    careerDna: { workEthic: 82 },
    extrinsic: { glidingAero: 92, jumpTerrainTech: 89, carvingEdgeFeel: 69 },
  },
  'JOCHER SIMON': {
    heightM: 1.85, massKg: 88.0, frame: 'medium',
    intrinsic: { riskAppetite: 64 },
  },
  'EICHBERGER STEFAN': {
    heightM: 1.85, massKg: 86.0, frame: 'medium',
  },
  'PLOIER ANDREAS': {
    heightM: 1.84, massKg: 86.0, frame: 'medium',
  },
  'MAPLE WILEY': {
    wear: { back: 64 },
  },
  'KILDE ALEKSANDER AAMODT': {
    nature: 'fierce', natureTier: 2,
    intrinsic: { fiberBias: 54 },
    careerDna: { bigStageNerve: 88 },
    extrinsic: { legStrength: 95, glidingAero: 90 },
    wear: { knees: 72, upperBody: 68 },
  },
  'HILTBRAND LIVIO': {
    heightM: 1.70, massKg: 76.0, frame: 'medium',
    nature: 'fierce', natureTier: 2,
    intrinsic: { riskAppetite: 68 },
  },
  'BOISSET ARNAUD': {
    wear: { head: 76 },
  },
  'GAMEL SEIGNEUR CHARLES': {
    heightM: 1.83, massKg: 85.0, frame: 'medium',
  },
  'BAILET MATTHIEU': {
    heightM: 1.83, massKg: 85.0, frame: 'medium',
  },
  'BOSCA GUGLIELMO': {
    wear: { knees: 74 },
  },
  'ALPHAND SAM': {
    intrinsic: { riskAppetite: 66 },
  },
  'WIESER VINCENT': {
    heightM: 1.87, massKg: 80.0, frame: 'compact',
  },
  'ZABYSTRAN JAN': {
    nature: 'fearless', natureTier: 2,
  },
  'READ JEFFREY': {
    nature: 'steadfast', natureTier: 1,
  },
  'MOELLER FREDRIK': {
    nature: 'fearless', natureTier: 2,
    intrinsic: { riskAppetite: 76 },
  },
  'CAILLOT KEN': {
    heightM: 1.84, massKg: 86.0, frame: 'medium',
  },
  'PERATHONER MAX': {
    heightM: 1.82, massKg: 84.0, frame: 'medium',
  },
  'ZAZZI PIETRO': {
    wear: { knees: 70 },
  },
  'BRANDIS BENNO': {
    nature: 'composed', natureTier: 1,
  },
  'CAVIEZEL GINO': {
    heightM: 1.73, massKg: 78.0, frame: 'medium',
  },
  'STROLZ JOHANNES': {
    heightM: 1.86, massKg: 90.0, frame: 'medium',
  },
};
