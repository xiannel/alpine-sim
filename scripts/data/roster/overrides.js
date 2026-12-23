import { CURATED_GROUPS, CURATED_RETIRED } from './curated/index.js';

/**
 * alpine-sim — Step 4B.3: Oct 1, 2026 Roster Exclusions & Sparse Marquee Overrides
 *
 * - RETIRED_OR_EXCLUDED_NAMES: Pre-Oct-1-2026 retirees still present in the Oct 1 CSV.
 * - MARQUEE_OVERRIDES: Optional verified bio & signature Alpine Nature flavor for
 *   ~36 top World Cup headliners (all start healthy with injury.active = null).
 */

export function normalizeSkierName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

// Pre-Oct 1, 2026 retirees / non-starters still listed on List 466
export const BASE_RETIRED_OR_EXCLUDED_NAMES = new Set([
  'PINTURAULT ALEXIS',
  'HINTERMANN NIELS',
  'BRIGNONE FEDERICA',
  'STUHEC ILKA',
  'HAEHLEN JOANA',
  'DIREZ CLARA',
  'BUCIK JOGAN ANA',
  'RYDING DAVE',
]);

// Sparse marquee headliner overrides keyed by normalized "LASTNAME FIRSTNAME"
export const MARQUEE_OVERRIDES = Object.freeze({
  // Non-WC Step 2 bio trim (active SUI speed skier; Wikidata height-only rolled heavy)
  'JENAL STEPHANIE': { heightM: 1.68, massKg: 64.5, frame: 'medium' },
  // --- MEN ---
  'ODERMATT MARCO': {
    heightM: 1.83, massKg: 83.0, frame: 'medium',
    nature: 'clutch', natureTier: 3, agingCurve: 'normal',
    careerDna: { workEthic: 92, bigStageNerve: 97, mentalResilience: 94, ambition: 96 },
  },
  'PINHEIRO BRAATHEN LUCAS': {
    heightM: 1.80, massKg: 77.0, frame: 'medium',
    nature: 'fierce', natureTier: 3, agingCurve: 'early_bloomer',
    careerDna: { workEthic: 86, bigStageNerve: 90, mentalResilience: 84, ambition: 95 },
  },
  'MEILLARD LOIC': {
    heightM: 1.82, massKg: 82.0, frame: 'medium',
    nature: 'calculated', natureTier: 2, agingCurve: 'normal',
    careerDna: { workEthic: 89, bigStageNerve: 88, mentalResilience: 88, ambition: 90 },
  },
  'KRISTOFFERSEN HENRIK': {
    heightM: 1.79, massKg: 79.0, frame: 'medium',
    nature: 'obsessive', natureTier: 3, agingCurve: 'normal',
    careerDna: { workEthic: 96, bigStageNerve: 91, mentalResilience: 82, ambition: 97 },
  },
  'MCGRATH ATLE LIE': {
    heightM: 1.82, massKg: 78.0, frame: 'medium',
    nature: 'fierce', natureTier: 2, agingCurve: 'early_bloomer',
    careerDna: { workEthic: 88, bigStageNerve: 85, mentalResilience: 83, ambition: 92 },
  },
  'HAUGAN TIMON': {
    heightM: 1.80, massKg: 80.0, frame: 'medium',
    nature: 'clinical', natureTier: 2, agingCurve: 'late_bloomer',
    careerDna: { workEthic: 90, bigStageNerve: 86, mentalResilience: 88, ambition: 88 },
  },
  'STEEN OLSEN ALEXANDER': {
    heightM: 1.82, massKg: 81.0, frame: 'medium',
    nature: 'fierce', natureTier: 2, agingCurve: 'early_bloomer',
    careerDna: { workEthic: 87, bigStageNerve: 85, mentalResilience: 82, ambition: 91 },
  },
  'NOEL CLEMENT': {
    heightM: 1.91, massKg: 85.0, frame: 'medium',
    nature: 'clinical', natureTier: 3, agingCurve: 'normal',
    careerDna: { workEthic: 89, bigStageNerve: 92, mentalResilience: 86, ambition: 93 },
  },
  'VON ALLMEN FRANJO': {
    heightM: 1.84, massKg: 89.0, frame: 'heavy',
    nature: 'fearless', natureTier: 3, agingCurve: 'early_bloomer',
    careerDna: { workEthic: 86, bigStageNerve: 92, mentalResilience: 89, ambition: 93 },
  },
  'SARRAZIN CYPRIEN': {
    heightM: 1.83, massKg: 86.0, frame: 'medium',
    nature: 'fearless', natureTier: 3, agingCurve: 'late_bloomer',
    careerDna: { workEthic: 88, bigStageNerve: 91, mentalResilience: 84, ambition: 94 },
  },
  'KRIECHMAYR VINCENT': {
    heightM: 1.89, massKg: 92.0, frame: 'heavy',
    nature: 'steadfast', natureTier: 2, agingCurve: 'normal',
    careerDna: { workEthic: 90, bigStageNerve: 90, mentalResilience: 91, ambition: 88 },
  },
  'PARIS DOMINIK': {
    heightM: 1.82, massKg: 99.0, frame: 'heavy',
    nature: 'fearless', natureTier: 2, agingCurve: 'late_bloomer',
    careerDna: { workEthic: 87, bigStageNerve: 92, mentalResilience: 93, ambition: 88 },
  },
  'MONNEY ALEXIS': {
    heightM: 1.85, massKg: 88.0, frame: 'heavy',
    nature: 'fearless', natureTier: 2, agingCurve: 'normal',
  },
  'FELLER MANUEL': {
    heightM: 1.79, massKg: 78.0, frame: 'medium',
    nature: 'wild', natureTier: 2, agingCurve: 'normal',
  },
  'BRENNSTEINER STEFAN': {
    heightM: 1.81, massKg: 85.0, frame: 'medium',
    nature: 'grinder', natureTier: 2, agingCurve: 'late_bloomer',
  },
  'STRASSER LINUS': {
    heightM: 1.90, massKg: 86.0, frame: 'medium',
    nature: 'clinical', natureTier: 2, agingCurve: 'late_bloomer',
  },
  'ZUBCIC FILIP': {
    heightM: 1.79, massKg: 83.0, frame: 'medium',
    nature: 'relentless', natureTier: 2, agingCurve: 'normal',
  },
  'SCHWARZ MARCO': {
    heightM: 1.82, massKg: 82.0, frame: 'medium',
    nature: 'steadfast', natureTier: 2, agingCurve: 'normal',
  },

  // --- WOMEN ---
  'SHIFFRIN MIKAELA': {
    heightM: 1.70, massKg: 66.0, frame: 'medium',
    nature: 'clinical', natureTier: 3, agingCurve: 'early_bloomer',
    careerDna: { workEthic: 98, bigStageNerve: 95, mentalResilience: 91, ambition: 98 },
  },
  'GOGGIA SOFIA': {
    heightM: 1.69, massKg: 68.0, frame: 'medium',
    nature: 'fearless', natureTier: 3, agingCurve: 'normal',
    careerDna: { workEthic: 88, bigStageNerve: 93, mentalResilience: 90, ambition: 94 },
  },
  'RAST CAMILLE': {
    heightM: 1.72, massKg: 65.0, frame: 'medium',
    nature: 'fierce', natureTier: 2, agingCurve: 'normal',
    careerDna: { workEthic: 90, bigStageNerve: 91, mentalResilience: 90, ambition: 92 },
  },
  'SCHEIB JULIA': {
    heightM: 1.74, massKg: 69.0, frame: 'medium',
    nature: 'relentless', natureTier: 2, agingCurve: 'late_bloomer',
  },
  'ROBINSON ALICE': {
    heightM: 1.73, massKg: 71.0, frame: 'medium',
    nature: 'fierce', natureTier: 3, agingCurve: 'early_bloomer',
  },
  'HECTOR SARA': {
    heightM: 1.74, massKg: 72.0, frame: 'medium',
    nature: 'grinder', natureTier: 2, agingCurve: 'late_bloomer',
  },
  'AICHER EMMA': {
    heightM: 1.74, massKg: 68.0, frame: 'medium',
    nature: 'clutch', natureTier: 2, agingCurve: 'early_bloomer',
  },
  'PIROVANO LAURA': {
    heightM: 1.67, massKg: 65.0, frame: 'medium',
    nature: 'steadfast', natureTier: 2, agingCurve: 'normal',
  },
  'LJUTIC ZRINKA': {
    heightM: 1.68, massKg: 63.0, frame: 'compact',
    nature: 'fierce', natureTier: 2, agingCurve: 'early_bloomer',
  },
  'HOLDENER WENDY': {
    heightM: 1.67, massKg: 62.0, frame: 'compact',
    nature: 'steadfast', natureTier: 2, agingCurve: 'normal',
  },
  'HUETTER CORNELIA': {
    heightM: 1.72, massKg: 68.0, frame: 'medium',
    nature: 'fearless', natureTier: 2, agingCurve: 'late_bloomer',
  },
  'SUTER CORINNE': {
    heightM: 1.74, massKg: 68.0, frame: 'medium',
    nature: 'steadfast', natureTier: 2, agingCurve: 'normal',
  },
  'VLHOVA PETRA': {
    heightM: 1.80, massKg: 73.0, frame: 'medium',
    nature: 'obsessive', natureTier: 3, agingCurve: 'normal',
  },
  'LIENSBERGER KATHARINA': {
    heightM: 1.65, massKg: 60.0, frame: 'compact',
    nature: 'calculated', natureTier: 2, agingCurve: 'normal',
  },
  'MACUGA LAUREN': {
    heightM: 1.75, massKg: 70.0, frame: 'medium',
    nature: 'fearless', natureTier: 2, agingCurve: 'early_bloomer',
  },
  'MOLTZAN PAULA': {
    heightM: 1.65, massKg: 62.0, frame: 'compact',
    nature: 'relentless', natureTier: 2, agingCurve: 'late_bloomer',
  },
  'LIE KAJSA VICKHOFF': {
    heightM: 1.72, massKg: 68.0, frame: 'medium',
    nature: 'fearless', natureTier: 2, agingCurve: 'normal',
  },
});


function deepMergeOverride(base, patch) {
  if (!base) return patch;
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    intrinsic: (base.intrinsic || patch.intrinsic)
      ? { ...(base.intrinsic || {}), ...(patch.intrinsic || {}) }
      : undefined,
    careerDna: (base.careerDna || patch.careerDna)
      ? { ...(base.careerDna || {}), ...(patch.careerDna || {}) }
      : undefined,
    extrinsic: (base.extrinsic || patch.extrinsic)
      ? { ...(base.extrinsic || {}), ...(patch.extrinsic || {}) }
      : undefined,
    disciplineCraft: (base.disciplineCraft || patch.disciplineCraft)
      ? { ...(base.disciplineCraft || {}), ...(patch.disciplineCraft || {}) }
      : undefined,
    wear: (base.wear || patch.wear)
      ? { ...(base.wear || {}), ...(patch.wear || {}) }
      : undefined,
  };
}

export const RETIRED_OR_EXCLUDED_NAMES = new Set([
  ...BASE_RETIRED_OR_EXCLUDED_NAMES,
  ...CURATED_RETIRED.map(normalizeSkierName),
  // Non-WC Step 2 surgical scan pre-Oct 1, 2026 retirees (12 EC + 4 Entry + 8 FIS)
  'WINDINGSTAD RASMUS',
  'ST GERMAIN WILLIAM',
  'MOWINCKEL RAGNHILD',
  'TVIBERG MARIA THERESE',
  'FOSS SOLEVAAG SEBASTIAN',
  'LAIDLAW HARRY',
  'SETTE DANIELE',
  'CHABLOZ YANNICK',
  'KOLLY NOEMIE',
  'HROVAT META',
  'SCHMIDHOFER NICOLE',
  'ELLENBERGER ANDREA',
  'HAVER LOESETH NINA',
  'NORDBOTTEN JONATHAN',
  'ROBNIK TINA',
  'MUKOGAWA SAKURAKO',
  'KLINE BOSTJAN',
  'NOGER CEDRIC',
  'FAIVRE MATHIEU',
  'NESTVOLD HAUGEN LEIF KRISTIAN',
  'SCHILD BERNADETTE',
  'FERK SAIONI MARUSA',
  'TORSTI SAMU',
  'ROEA HENRIK',
]);

const merged = {};
for (const [k, v] of Object.entries(MARQUEE_OVERRIDES)) {
  merged[normalizeSkierName(k)] = v;
}
export const CURATED_NAMES = new Set();
for (const grp of CURATED_GROUPS) {
  const entries = grp?.GROUP_OVERRIDES || grp || {};
  for (const [k, v] of Object.entries(entries)) {
    const nk = normalizeSkierName(k);
    CURATED_NAMES.add(nk);
    merged[nk] = deepMergeOverride(merged[nk], v);
  }
  if (grp?.GROUP_RETIRED) {
    for (const r of grp.GROUP_RETIRED) RETIRED_OR_EXCLUDED_NAMES.add(normalizeSkierName(r));
  }
}

export const ALL_OVERRIDES = Object.freeze(merged);
