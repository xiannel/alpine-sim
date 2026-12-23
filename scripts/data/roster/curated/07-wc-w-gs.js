/**
 * Group 07: World Cup Women's Giant Slalom (WC / W / GS)
 * Curated Oct 1, 2026 baseline — marquee stubs, pre-Oct injury comebacks,
 * verified bios, tech/SL stars & anomaly cleanup.
 */

export const GROUP_RETIRED = [];

export const GROUP_OVERRIDES = {
  // --- MARQUEE STUBS ---
  'HECTOR SARA': {
    nature: 'relentless', natureTier: 3,
    intrinsic: { speedNerve: 88, riskAppetite: 70, structuralResilience: 84 },
    careerDna: { workEthic: 94, bigStageNerve: 95, ambition: 94 },
    wear: { knees: 80 },
  },
  'RAST CAMILLE': {
    nature: 'fierce', natureTier: 3,
    intrinsic: { riskAppetite: 72, structuralResilience: 82 },
    careerDna: { bigStageNerve: 94, mentalResilience: 92 },
    wear: { knees: 78 },
  },
  'MOLTZAN PAULA': {
    intrinsic: { riskAppetite: 76 },
    careerDna: { workEthic: 93, bigStageNerve: 92, ambition: 93 },
    wear: { knees: 82, upper: 84 },
  },
  'LJUTIC ZRINKA': {
    intrinsic: { speedNerve: 88 },
    careerDna: { workEthic: 92, mentalResilience: 88, ambition: 94 },
  },
  'LIENSBERGER KATHARINA': {
    intrinsic: { riskAppetite: 60, structuralResilience: 78 },
    careerDna: { workEthic: 86, mentalResilience: 84, ambition: 92 },
    wear: { knees: 70 },
  },

  // --- TOP UNCURATED GS/SL STARS & PRE-OCT COMEBACKS ---
  'DELLA MEA LARA': {
    nature: 'fierce', natureTier: 2,
    intrinsic: { riskAppetite: 68 },
    careerDna: { bigStageNerve: 86 },
  },
  'HOLTMANN MINA FUERST': {
    nature: 'relentless', natureTier: 2,
    intrinsic: { riskAppetite: 74 },
    careerDna: { mentalResilience: 90 },
    wear: { knees: 80 },
  },
  'O BRIEN NINA': {
    intrinsic: { structuralResilience: 76 },
    careerDna: { workEthic: 91, bigStageNerve: 88, mentalResilience: 88 },
    wear: { knees: 72 },
  },
  'RICHARDSON BRITT': {
    heightM: 1.70, massKg: 64.0, frame: 'medium',
    nature: 'fierce', natureTier: 2,
    intrinsic: { riskAppetite: 68 },
    careerDna: { ambition: 92 },
  },
  'HURT A J': {
    intrinsic: { fiberBias: 64, riskAppetite: 68 },
    careerDna: { workEthic: 88, ambition: 86 },
    wear: { back: 82 },
  },
  'ASTNER NINA': {
    intrinsic: { riskAppetite: 64 },
    careerDna: { bigStageNerve: 80, ambition: 88 },
  },
  'PILLER SUE': {
    heightM: 1.73, massKg: 65.0, frame: 'medium',
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 64 },
    careerDna: { bigStageNerve: 84, mentalResilience: 86 },
  },
  'SYLVESTER DAVIK MADELEINE': {
    careerDna: { bigStageNerve: 84 },
  },
  'LOEVBLOM HILMA': {
    agingCurve: 'normal',
  },
  'TROCKER ANNA': {
    heightM: 1.70, massKg: 62.0, frame: 'medium',
    nature: 'fearless', natureTier: 2, agingCurve: 'early_bloomer',
    intrinsic: { riskAppetite: 70 },
    careerDna: { workEthic: 88, bigStageNerve: 86, mentalResilience: 82, ambition: 92 },
  },
  'ARONSSON ELFMAN HANNA': {
    nature: 'fearless', natureTier: 2, agingCurve: 'early_bloomer',
    intrinsic: { riskAppetite: 68 },
    careerDna: { workEthic: 88 },
  },
  'HENSIEN KATIE': {
    heightM: 1.71, massKg: 64.0, frame: 'medium',
    nature: 'grinder', natureTier: 2,
    intrinsic: { structuralResilience: 72 },
    careerDna: { workEthic: 86, bigStageNerve: 84, ambition: 88 },
    wear: { knees: 68 },
  },
  'NYBERG SOPHIE': {
    agingCurve: 'normal',
  },
  'PAZZAGLIA ALICE': {
    intrinsic: { riskAppetite: 64 },
    careerDna: { bigStageNerve: 76 },
  },
  'HOERHAGER LISA': {
    careerDna: { bigStageNerve: 84, mentalResilience: 86, ambition: 88 },
  },
  'COLLOMB GIORGIA': {
    agingCurve: 'early_bloomer',
    intrinsic: { riskAppetite: 64 },
    careerDna: { workEthic: 80 },
  },
  'WILD SIMONE': {
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 60 },
  },
  'FRITZ JANA': {
    agingCurve: 'normal',
    careerDna: { bigStageNerve: 74, ambition: 86 },
  },
  'DVORNIK NEJA': {
    heightM: 1.66, massKg: 60.0, frame: 'medium',
    nature: 'steadfast', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 62, structuralResilience: 76 },
    careerDna: { workEthic: 88, bigStageNerve: 82 },
    wear: { knees: 70 },
  },
  'LAMONTAGNE JUSTINE': {
    agingCurve: 'normal',
  },

  // --- MID-PACK, SL CROSSOVERS & ANOMALY CLEANUP ---
  'MATHIOU SOPHIE': {
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 60 },
  },
  'STEINMAIR LAURA': {
    intrinsic: { riskAppetite: 60 },
    careerDna: { ambition: 86 },
  },
  'PLATINO ELISA': {
    agingCurve: 'normal',
  },
  'POMARE AMBRA': {
    careerDna: { mentalResilience: 84 },
  },
  'GIM SOHUI': {
    careerDna: { workEthic: 78, ambition: 76 },
  },
  'JELLUM THEA EMILIE BENTH': {
    agingCurve: 'normal',
    careerDna: { mentalResilience: 76 },
  },
  'MORITZ KJERSTI': {
    intrinsic: { riskAppetite: 62 },
  },
  'LINGG CHARLOTTE': {
    heightM: 1.70, massKg: 63.0, frame: 'medium',
    intrinsic: { riskAppetite: 60 },
  },
  'JANCOVA REBEKA': {
    agingCurve: 'normal',
  },
  'FANTI FRANCESCA': {
    agingCurve: 'normal',
    intrinsic: { structuralResilience: 76 },
    careerDna: { ambition: 76 },
  },
  'HILZINGER JESSICA': {
    intrinsic: { riskAppetite: 60 },
  },
  'AGNELLI CAROLE': {
    careerDna: { bigStageNerve: 74 },
  },
  'BRECHE CLARISSE': {
    intrinsic: { riskAppetite: 62, structuralResilience: 76 },
    careerDna: { mentalResilience: 78 },
    wear: { knees: 72 },
  },
  'ILLIG LAILA': {
    heightM: 1.72, massKg: 63.0, frame: 'medium',
  },
  'GREIBROKK MATHILDE': {
    intrinsic: { riskAppetite: 60 },
    careerDna: { bigStageNerve: 72 },
  },
  'EGLOFF SELINA': {
    heightM: 1.69, massKg: 63.0, frame: 'medium',
    careerDna: { workEthic: 82 },
  },
  'LUCZAK MAGDALENA': {
    intrinsic: { riskAppetite: 62 },
  },
  'SLOKAR ANDREJA': {
    heightM: 1.63, massKg: 58.0, frame: 'compact',
    nature: 'fierce', natureTier: 2,
    intrinsic: { riskAppetite: 74, structuralResilience: 70 },
    careerDna: { ambition: 88 },
    wear: { knees: 64 },
  },
  'WAROSCHITZ MAJA': {
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 62 },
  },
  'MAECHLER JANINE': {
    heightM: 1.71, massKg: 62.0, frame: 'medium',
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 62 },
  },
  'RAICH LEONIE': {
    intrinsic: { riskAppetite: 62 },
    careerDna: { workEthic: 78, bigStageNerve: 82 },
  },
  'WESTHOFF BIANCA BAKKE': {
    nature: 'clinical', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 60 },
  },
  'KUFAAS MARIEL': {
    heightM: 1.67, massKg: 60.0, frame: 'medium',
    intrinsic: { riskAppetite: 60 },
  },
  'ROSSETTI MARTA': {
    nature: 'fearless', natureTier: 2, agingCurve: 'normal',
    intrinsic: { riskAppetite: 66, structuralResilience: 76 },
    careerDna: { bigStageNerve: 80 },
    wear: { knees: 70 },
  },
  'FALCH NATALIE': {
    agingCurve: 'normal',
  },
  'BOSTROEM MUSSENER MOA': {
    agingCurve: 'normal',
  },
  'OEHLUND CORNELIA': {
    nature: 'fearless', natureTier: 2, agingCurve: 'early_bloomer',
    intrinsic: { riskAppetite: 72 },
  },
  'CHEVRIER MARION': {
    heightM: 1.65, massKg: 59.0, frame: 'compact',
    nature: 'fearless', natureTier: 2,
    intrinsic: { riskAppetite: 70 },
    careerDna: { mentalResilience: 88 },
  },
  'TOMSIC NIKA': {
    heightM: 1.66, massKg: 60.0, frame: 'medium',
    intrinsic: { riskAppetite: 60 },
  },
  'ZAYTSEVA VIKTORIA': {
    agingCurve: 'normal',
    careerDna: { bigStageNerve: 74 },
  },
  'TRUPPE KATHARINA': {
    heightM: 1.62, massKg: 60.0, frame: 'medium',
    nature: 'relentless', natureTier: 2,
    intrinsic: { speedNerve: 88 },
    careerDna: { workEthic: 92, bigStageNerve: 90 },
  },
  'SOLA BEATRICE': {
    agingCurve: 'normal',
  },
  'BUTLER MOLLY': {
    agingCurve: 'late_bloomer',
  },
  'SZOLLOS NOA': {
    intrinsic: { riskAppetite: 60 },
    careerDna: { ambition: 86 },
  },
  'MORITZ LIV': {
    heightM: 1.64, massKg: 57.0, frame: 'compact',
  },
  'LANDSTROEM MOA': {
    agingCurve: 'normal',
    intrinsic: { riskAppetite: 62 },
    careerDna: { ambition: 86 },
  },
  'HOFFMAN MADISON': {
    heightM: 1.65, massKg: 58.0, frame: 'compact',
    intrinsic: { fiberBias: 84 },
  },
  'HOEPLI ALINE': {
    heightM: 1.66, massKg: 59.0, frame: 'compact',
    intrinsic: { structuralResilience: 78 },
  },
  'BRAENDLI ANUK': {
    intrinsic: { riskAppetite: 62 },
    careerDna: { mentalResilience: 84 },
  },
  'MONDINELLI EMILIA': {
    intrinsic: { speedNerve: 84, structuralResilience: 84 },
  },
  'HEAYDON PHOEBE': {
    heightM: 1.67, massKg: 60.0, frame: 'medium',
  },
  'POGNEAUX CHIARA': {
    heightM: 1.72, massKg: 63.0, frame: 'medium',
    intrinsic: { fiberBias: 84, riskAppetite: 62 },
    careerDna: { ambition: 86 },
  },
  'GALLHUBER KATHARINA': {
    nature: 'clutch', natureTier: 2, agingCurve: 'normal',
    intrinsic: { fiberBias: 84, riskAppetite: 64, structuralResilience: 72 },
    careerDna: { bigStageNerve: 90 },
    wear: { knees: 68 },
  },
  'VALLERIANI GIULIA': {
    intrinsic: { riskAppetite: 62, structuralResilience: 78 },
    careerDna: { ambition: 86 },
  },
  'PETERLINI MARTINA': {
    agingCurve: 'normal',
  },
  'HUNT MIA': {
    agingCurve: 'normal',
  },
  'SMART ELERI': {
    heightM: 1.67, massKg: 60.0, frame: 'medium',
  },
  'WAKATSUKI ARATA': {
    heightM: 1.58, massKg: 54.0, frame: 'compact',
    careerDna: { workEthic: 78 },
  },
  'KOSKINEN SILJA': {
    intrinsic: { structuralResilience: 78 },
  },
  'MCFARLANE CAITLIN': {
    heightM: 1.69, massKg: 60.0, frame: 'medium',
  },
  'MEILLARD MELANIE': {
    heightM: 1.71, massKg: 63.0, frame: 'medium',
    nature: 'fierce', natureTier: 2, agingCurve: 'early_bloomer',
    intrinsic: { riskAppetite: 68, structuralResilience: 76 },
    careerDna: { bigStageNerve: 85 },
    wear: { knees: 72 },
  },
};
