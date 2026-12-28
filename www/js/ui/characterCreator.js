// Step 6A Full Landscape Split Character Creator (Deep Custom Build + Color Wheel + DOB)
// Supports Custom Skier (Realistic Roll vs Deep Custom Build) + Take Over Real Oct 1, 2026 Skier

import {
  ALPINE_NATURES,
  NATURE_SPECS,
  NATURE_TIERS,
  NATURE_TIER_MAGNITUDES,
  AGING_CURVES,
  SKELETAL_FRAMES,
  INTRINSIC_RATING_KEYS,
  CAREER_DNA_KEYS,
  EXTRINSIC_RATING_KEYS,
  createPlayerAthlete,
  computeDisciplineRatings,
  computeExtrinsicCeilings,
  computeCurrentHeight,
  getHealthyMassBounds,
  getNatureModifiers,
  formatNatureLabel,
  loadRosterSex,
  loadVenueIndex,
} from '../engine/index.js';
import { createNewCareer } from '../engine/career/careerState.js';
import { getDefaultSaveStore } from '../engine/career/saveStore.js';
import {
  escapeHtml,
  flagImgHtml,
  formatAthleteNameHtml,
} from './fisFormat.js';
import {
  getNationInfo,
  searchNations,
  describeNationQuota,
} from './nationCatalog.js';
import { audioHaptics } from './audioHaptics.js';

export const HELMET_SWATCHES = Object.freeze([
  { id: 'alpine', label: 'Alpine Blue', hex: '#0072CE' },
  { id: 'crimson', label: 'Red Bib', hex: '#D91E2A' },
  { id: 'emerald', label: 'Split Green', hex: '#00B853' },
  { id: 'gold', label: 'Sunburst', hex: '#F59E0B' },
  { id: 'cyan', label: 'Glacier', hex: '#06B6D4' },
  { id: 'violet', label: 'Night Slalom', hex: '#7C3AED' },
  { id: 'orange', label: 'Gate Orange', hex: '#EA580C' },
  { id: 'silver', label: 'Titanium', hex: '#64748B' },
]);

const TIER_OPTIONS = [
  { id: 'entry', label: 'Entry League (ENL)', desc: 'Fresh FIS rookie (~90-145 pts)' },
  { id: 'fis', label: 'FIS Open', desc: 'Regional circuit racer (~50-90 pts)' },
  { id: 'ec', label: 'Continental Cup (COC)', desc: 'Europa / Nor-Am contender (~22-45 pts)' },
  { id: 'wc', label: 'World Cup (WC)', desc: 'Top-30 tour starter (<20 pts)' },
];

const BIAS_OPTIONS = [
  { id: 'all_round', label: 'All-Round' },
  { id: 'tech', label: 'Tech (SL/GS)' },
  { id: 'speed', label: 'Speed (SG/DH)' },
  { id: 'sl', label: 'SL Spec' },
  { id: 'gs', label: 'GS Spec' },
  { id: 'sg', label: 'SG Spec' },
  { id: 'dh', label: 'DH Spec' },
];

const VISIBILITY_OPTIONS = [
  { id: 'authentic', label: 'Authentic Fog', hint: 'Hidden intrinsic DNA; fuzzy scouting ranges until proven on snow' },
  { id: 'balanced', label: 'Balanced', hint: 'Shows broad scouting grades and progressive intel unlocks' },
  { id: 'open_sheet', label: 'Open Sheet', hint: 'Full 1-99 numerical transparency across all ratings' },
];

const FRAME_LABELS = {
  compact: 'Compact (Agile SL/Tech)',
  medium: 'Medium (Balanced All-Round)',
  heavy: 'Heavy (DH Power & Glide)',
};

const AGING_LABELS = {
  early_bloomer: 'Early Bloomer (Peaks ~2.5 yrs earlier)',
  normal: 'Normal Curve (Standard peak window)',
  late_bloomer: 'Late Bloomer (Peaks ~2.5 yrs later)',
};

const NATURE_AXIS_INFO = {
  attack: { label: 'Attack', affects: 'Risk Appetite + autonomous race-day line & risk push' },
  composure: { label: 'Composure', affects: 'Race Composure & Consistency (cleaner runs, fewer DNF errors)' },
  drive: { label: 'Drive', affects: 'Work Ethic (stronger training gains & slower post-30 decay)' },
  nerve: { label: 'Nerve', affects: 'Speed Nerve, Big-Stage Nerve & Mental Resilience (140 km/h jumps, Run 2 pressure, yips recovery)' },
};

const STAT_NATURE_AXIS = {
  riskAppetite: 'attack',
  raceComposure: 'composure',
  consistency: 'composure',
  workEthic: 'drive',
  speedNerve: 'nerve',
  bigStageNerve: 'nerve',
  mentalResilience: 'nerve',
};

const ATTR_TABS = [
  { id: 'body', label: 'Body' },
  { id: 'genetics', label: 'Genetics (7)' },
  { id: 'dna', label: 'DNA (4)' },
  { id: 'phystech', label: 'Phys/Tech (8)' },
  { id: 'snowiq', label: 'Snow/IQ (6)' },
  { id: 'craft', label: 'Craft (4)' },
];

const ATTR_META = {
  // Body & Lifecycle
  skeletalFrame: {
    label: 'Skeletal Frame',
    short: 'Sets your healthy weight range & ski-flex leverage.',
    detail: 'Determines healthy body-mass bounds (BMI band) for your height. Compact frames excel in nimble Slalom transitions; Heavy frames carry more momentum for Downhill gliding and bend stiffer race skis cleanly.',
  },
  adultHeightM: {
    label: 'Adult Height',
    short: 'Final adult stature (ages 15-19 grow toward this each season).',
    detail: 'Your fixed adult height in meters. Young skiers (15-18) start slightly shorter and grow naturally each off-season until age 19. Taller frames gain leverage and healthy mass capacity, with slightly higher aero frontal area.',
  },
  massKg: {
    label: 'Race Mass (kg)',
    short: 'Power & DH glide momentum vs. SL quickness; paired with ski stiffness.',
    detail: 'Directly drives gravity acceleration on gliding flats and combines with Leg Strength to flex stiff World Cup skis. Staying inside your Healthy Frame Band avoids stamina/injury penalties.',
  },
  agingCurve: {
    label: 'Biological Aging Curve',
    short: 'Shifts your 3 biological peak windows by +/- 2.5 years.',
    detail: 'Symmetrical lifecycle timing without changing max ceilings. Early Bloomers develop faster as teens and taper earlier; Late Bloomers mature slower early on but hold peak speed and quickness well into their 30s.',
  },

  // Intrinsic Genetics (7)
  fiberBias: {
    label: 'Muscle Fiber Bias',
    short: '0 = Slow-Twitch Endurance <-> 100 = Fast-Twitch Explosiveness.',
    detail: 'Controls explosive start-gate pop, Slalom/GS turn snap, and Strength ceilings (high values) versus late-course Stamina retention and long 2-minute Downhill endurance (low values).',
  },
  aerobicCeiling: {
    label: 'Aerobic Ceiling',
    short: 'Genetic cap for Stamina & season-long fatigue recovery.',
    detail: 'Sets your upper genetic ceiling for Stamina and governs how well your body resists leg burn in the final sectors of long DH/GS runs and multi-race January gauntlets.',
  },
  reflexProprioception: {
    label: 'Reflex & Proprioception',
    short: 'Innate balance, gate timing, SL quickness & crash saves.',
    detail: 'Your nervous-system wiring. Directly feeds Slalom OVR, sets genetic caps for Quick Feet, Recovery Save, and Rut Handling, and reduces straddle/edge-catch DNF odds.',
  },
  structuralResilience: {
    label: 'Structural Resilience',
    short: 'Joint/ligament durability against high-G loads & ACL injuries.',
    detail: 'Protects knees, back, upper body, and head during heavy compressions and crashes. High resilience sharply lowers severe injury odds, recovery days, and permanent 4-zone scar wear.',
  },
  speedNerve: {
    label: 'Speed Nerve',
    short: 'Involuntary flinch threshold at 120-145 km/h & blind jumps.',
    detail: 'Crucial for Downhill and Super-G. Low Speed Nerve makes a skier subtly scrub speed before blind jumps and icy compressions. Modified by the Nerve axis of your Alpine Nature.',
  },
  riskAppetite: {
    label: 'Risk Appetite',
    short: 'Instinct to charge tighter lines & push higher race-day risk.',
    detail: 'Drives how aggressively your skier attacks gates and overrides conservative pre-run plans. High values unlock blistering green splits at higher DNF risk. Modified by the Attack Nature axis.',
  },
  trainability: {
    label: 'Trainability',
    short: 'Raw skill-gain multiplier in every summer & mid-season training block.',
    detail: 'Fixed birth talent for absorbing coaching. Multiplies every training session alongside your biological age curve and Work Ethic to determine how quickly you climb toward your genetic ceilings.',
  },

  // Career DNA (4)
  workEthic: {
    label: 'Work Ethic',
    short: 'Boosts training gains & slows physical decline after age 30.',
    detail: 'Determines training consistency, off-season conditioning returns, and how fiercely your athlete fights post-30 aging decay. Modified by the Drive axis of your Alpine Nature.',
  },
  bigStageNerve: {
    label: 'Big-Stage Nerve',
    short: 'Performance under Run 2 Top-5 leads, Classics, Worlds & Olympics.',
    detail: 'Activates under high stakes pressure (protecting a Run 1 lead, Kitzbuhel/Wengen/Schladming, World Championships). Prevents choking and unlocks clutch splits. Modified by the Nerve Nature axis.',
  },
  mentalResilience: {
    label: 'Mental Resilience',
    short: 'Morale rebound after DNFs & speed of clearing post-crash yips.',
    detail: 'Controls how quickly confidence bounces back after bad runs and how few clean finishes it takes to shake off post-crash Speed Nerve yips. Modified by the Nerve Nature axis.',
  },
  ambition: {
    label: 'Ambition',
    short: 'Drive for Overall Globes, sponsor hunger & career longevity.',
    detail: 'Kept outside the Nature matrix so there is no dump-stat loophole. Shapes sponsor negotiation hunger, media storyline intensity, and late-career motivation.',
  },

  // Extrinsic: Physical & Technical (8)
  legStrength: {
    label: 'Leg Strength',
    short: 'High-G GS/DH turn power, start push & flexing stiff race skis.',
    detail: 'Combines with Race Mass to bend stiff race skis into clean carved arcs and absorbs brutal compression forces in GS and Downhill without washing out.',
  },
  coreStability: {
    label: 'Core Stability',
    short: 'Upper-body stillness over choppy snow, rollers & jump landings.',
    detail: 'Keeps weight centered over the outside ski through rough terrain, transitions, and off-camber turns. Essential across all four disciplines.',
  },
  stamina: {
    label: 'Stamina',
    short: 'Prevents late-run speed fade & acute fatigue buildup.',
    detail: 'Limits muscular fade in Sectors 3-4 of two-minute Downhills and steep Giant Slaloms, and lowers acute fatigue carried into back-to-back race weekends.',
  },
  carvingEdgeFeel: {
    label: 'Carving Edge Feel',
    short: 'Clean arc grip, minimal skidding & serviceman ski-tuning ROI.',
    detail: 'Primary driver of GS/SG/SL turn speed and lateral edge grip. Also scales how much extra speed you extract from high-tier World Cup servicemen and razor-sharp edges.',
  },
  glidingAero: {
    label: 'Gliding & Aero',
    short: 'Low-drag tuck aerodynamics & flat-section ski glide.',
    detail: 'The king stat for Downhill and Super-G flats. Reduces aerodynamic drag coefficient in the speed tuck and minimizes snow-base kinetic friction.',
  },
  quickFeetRhythm: {
    label: 'Quick Feet & Rhythm',
    short: 'Rapid edge-to-edge transitions in tight Slalom & GS hairpins.',
    detail: 'Top-weighted skill for Slalom and tight technical combos. Controls how fast your skier snaps from edge to edge through flushes, delays, and tempo changes.',
  },
  jumpTerrainTech: {
    label: 'Jump & Terrain Tech',
    short: 'Pre-jumping rollers, flight balance & clean landing absorption.',
    detail: 'Controls aerodynamic stability in the air and landing absorption on iconic DH/SG jumps like the Mausefalle and Hundschopf so you carry speed instead of losing stability.',
  },
  recoverySave: {
    label: 'Recovery Save',
    short: 'Catching back-seat errors & inside-ski slips before they become DNFs.',
    detail: 'Your emergency-save reflex when stability drops on an icy hook or rut. High Recovery Save turns potential crashes into minor time losses instead of a trip into the B-net.',
  },

  // Extrinsic: Snow Mastery & Racecraft (6)
  iceGrip: {
    label: 'Ice Grip',
    short: 'Surface retention on water-injected World Cup ice & bulletproof hardpack.',
    detail: 'Acts as a surface-retention multiplier on injected ice and cold hardpack. Elite Ice Grip specialists carve cleanly where others chatter and skid wide.',
  },
  softSlushFeel: {
    label: 'Soft / Slush Feel',
    short: 'Light-footed touch on warm spring slush & fresh snow.',
    detail: 'Prevents digging edges too deep and bogging down in warm, moist, or spring-race snow conditions (e.g. March finals and warm coastal venues).',
  },
  rutRoughHandling: {
    label: 'Rut & Rough Handling',
    short: 'Surviving chewed-up late-bib tracks & deep Run 2 ruts.',
    detail: 'Huge lifesaver when starting Bib 35-65 or charging Run 2 on deteriorating courses. Cuts rut friction penalties and stabilizes skis through broken trenches.',
  },
  courseLineIQ: {
    label: 'Course Line IQ',
    short: 'Reading gate inspection, picking optimal apexes & setup feel.',
    detail: 'Translates course inspection into fast, clean tactical lines through blind rolls and tricky gate combinations. Also assists gear-tuning feel alongside Carving Edge Feel.',
  },
  raceComposure: {
    label: 'Race Composure',
    short: 'Staying calm under speed, limiting frantic over-braking & mistakes.',
    detail: 'Keeps execution smooth when pushing hard or recovering from a bobble, lowering DNF risk and run-to-run variance. Modified by the Composure axis of your Alpine Nature.',
  },
  consistency: {
    label: 'Consistency',
    short: 'Tightens run-to-run time spread & protects against off-days.',
    detail: 'Narrows random execution variance across Run 1 and Run 2, making reliable top-10 finishes and Cup point accumulation far steadier. Modified by the Composure Nature axis.',
  },

  // Discipline Craft (4)
  sl: {
    label: 'Slalom (SL) Craft',
    short: 'Specialized SL gate-clearing instincts & short-radius mastery.',
    detail: 'Represents dedicated race reps and intuition in Slalom (blended directly into SL OVR and race pace). Improves via SL racing and discipline-focused training blocks.',
  },
  gs: {
    label: 'Giant Slalom (GS) Craft',
    short: 'Specialized GS arc timing, line rhythm & 30m-radius ski mastery.',
    detail: 'Represents dedicated race reps and intuition in Giant Slalom (blended directly into GS OVR and race pace). The foundation discipline connecting Tech and Speed.',
  },
  sg: {
    label: 'Super-G (SG) Craft',
    short: 'Specialized SG single-inspection instinct & high-speed arc judgment.',
    detail: 'Represents dedicated Super-G craft with no training runs (blended directly into SG OVR and race pace). Rewards reading blind terrain on a single inspection.',
  },
  dh: {
    label: 'Downhill (DH) Craft',
    short: 'Specialized DH speed lines, tuck discipline & training-run adaptation.',
    detail: 'Represents dedicated Downhill mastery on 218cm+ skis (blended directly into DH OVR and race pace). Amplifies speed-line commitment across classic tracks.',
  },
};

const TAB_KEYS = {
  genetics: ['fiberBias', 'aerobicCeiling', 'reflexProprioception', 'structuralResilience', 'speedNerve', 'riskAppetite', 'trainability'],
  dna: ['workEthic', 'bigStageNerve', 'mentalResilience', 'ambition'],
  phystech: ['legStrength', 'coreStability', 'stamina', 'carvingEdgeFeel', 'glidingAero', 'quickFeetRhythm', 'jumpTerrainTech', 'recoverySave'],
  snowiq: ['iceGrip', 'softSlushFeel', 'rutRoughHandling', 'courseLineIQ', 'raceComposure', 'consistency'],
  craft: ['sl', 'gs', 'sg', 'dh'],
};

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function clampNum(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function computeAgeOnSeasonStart(birthDateStr) {
  if (!birthDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(birthDateStr)) return 17;
  const parts = birthDateStr.split('-').map(Number);
  const y = parts[0];
  const m = parts[1];
  const d = parts[2];
  let age = 2026 - y;
  if (m > 10 || (m === 10 && d > 1)) age -= 1;
  return clampNum(age, 15, 32);
}

function shiftBirthDateToAge(birthDateStr, targetAge) {
  const age = clampNum(Math.round(Number(targetAge) || 17), 15, 32);
  let m = 2;
  let d = 14;
  if (birthDateStr && /^\d{4}-\d{2}-\d{2}$/.test(birthDateStr)) {
    const p = birthDateStr.split('-').map(Number);
    m = clampNum(p[1] || 2, 1, 12);
    d = clampNum(p[2] || 14, 1, 28);
  }
  const afterOct1 = m > 10 || (m === 10 && d > 1);
  const y = 2026 - age - (afterOct1 ? 1 : 0);
  return String(y) + '-' + pad2(m) + '-' + pad2(d);
}

function formatBirthDatePretty(birthDateStr) {
  if (!birthDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(birthDateStr)) return '';
  const p = birthDateStr.split('-').map(Number);
  const mon = MONTH_SHORT[(p[1] || 1) - 1] || MONTH_SHORT[0];
  return mon + ' ' + p[2] + ', ' + p[0];
}

function hslToRgb(h, s, l) {
  const hn = ((h % 360) + 360) % 360;
  const sn = clampNum(s, 0, 100) / 100;
  const ln = clampNum(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0, g = 0, b = 0;
  if (hn < 60) { r = c; g = x; }
  else if (hn < 120) { r = x; g = c; }
  else if (hn < 180) { g = c; b = x; }
  else if (hn < 240) { g = x; b = c; }
  else if (hn < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function rgbToHex(r, g, b) {
  const toHex = (n) => clampNum(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return ('#' + toHex(r) + toHex(g) + toHex(b)).toUpperCase();
}

function hslToHex(h, s, l) {
  const rgb = hslToRgb(h, s, l);
  return rgbToHex(rgb[0], rgb[1], rgb[2]);
}

function hexToHsl(hex) {
  const clean = String(hex || '#0072CE').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { h: 207, s: 100, l: 40 };
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function randomSeedToken() {
  return 'fis-' + Math.random().toString(36).slice(2, 8);
}

function fmtFis(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n >= 999) return '999.0';
  return n.toFixed(2);
}

function bestFisOf(athlete) {
  const pts = (athlete && athlete.fis && athlete.fis.points) ? athlete.fis.points : {};
  const vals = ['DH', 'SG', 'GS', 'SL'].map((d) => Number(pts[d] ?? 999.99));
  return Math.min(...vals);
}

function defaultSlotId(name) {
  const slug = String(name || 'career')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 18) || 'career';
  return 'slot_' + slug + '_' + Date.now().toString(36).slice(-4);
}

export class CharacterCreator {
  constructor(rootEl, { onCancel, onCareerCreated, onToast, onBusy } = {}) {
    this.rootEl = rootEl;
    this.onCancel = onCancel || (() => {});
    this.onCareerCreated = onCareerCreated || (() => {});
    this.onToast = onToast || (() => {});
    this.onBusy = onBusy || (() => {});
    this.store = getDefaultSaveStore();

    this.rosterCache = { M: null, W: null };
    this.rosterLoading = false;
    this.nationOpen = false;
    this.nationQuery = '';
    this.wheelOpen = false;
    this.activeAttrTab = 'body';
    this.activeInfoKey = 'skeletalFrame';

    this.reset();
  }

  reset() {
    this.mode = 'custom';
    this.visibilityMode = 'authentic';
    this.helmetColor = HELMET_SWATCHES[0].hex;
    this.helmetHsl = hexToHsl(this.helmetColor);
    this.wheelOpen = false;
    this.activeAttrTab = 'body';
    this.activeInfoKey = 'skeletalFrame';

    this.custom = {
      name: 'Lukas Brenner',
      gender: 'M',
      nationality: 'AUT',
      birthDate: '2009-02-14',
      age: 17,
      disciplineBias: 'all_round',
      tier: 'entry',
      buildMode: 'roll',
      seed: randomSeedToken(),
      overrides: null,
    };

    this.real = {
      gender: 'M',
      tierFilter: 'ALL',
      query: '',
      selectedId: null,
      selectedAthlete: null,
    };

    this.nationOpen = false;
    this.nationQuery = '';
  }

  async open() {
    this.reset();
    this.renderShell();
    this.renderPreview();
  }

  _buildPreviewAthlete() {
    if (this.mode === 'real' && this.real.selectedAthlete) {
      return this.real.selectedAthlete;
    }

    const c = this.custom;
    const useCustom = c.buildMode === 'custom' && c.overrides;
    return createPlayerAthlete({
      id: 'player_preview',
      name: c.name.trim() || 'Unnamed Racer',
      gender: c.gender,
      nationality: c.nationality,
      age: c.age,
      birthDate: c.birthDate,
      seasonYear: 2026,
      tier: c.tier,
      disciplineBias: c.disciplineBias,
      seed: c.seed,
      intrinsic: useCustom ? { ...c.overrides.intrinsic } : {},
      careerDna: useCustom ? { ...c.overrides.careerDna } : {},
      extrinsic: useCustom ? { ...c.overrides.extrinsic } : {},
      disciplineCraft: useCustom ? { ...c.overrides.disciplineCraft } : null,
      revealAll: true,
    });
  }

  _seedCustomOverridesFromCurrentRoll() {
    const c = this.custom;
    const rolled = createPlayerAthlete({
      id: 'player_preview',
      name: c.name.trim() || 'Unnamed Racer',
      gender: c.gender,
      nationality: c.nationality,
      age: c.age,
      birthDate: c.birthDate,
      seasonYear: 2026,
      tier: c.tier,
      disciplineBias: c.disciplineBias,
      seed: c.seed,
      revealAll: true,
    });
    const intr = {
      adultHeightM: Number(rolled.intrinsic.adultHeightM || 1.78),
      skeletalFrame: rolled.intrinsic.skeletalFrame || 'medium',
      agingCurve: rolled.intrinsic.agingCurve || 'normal',
      nature: rolled.intrinsic.nature || 'composed',
      natureTier: Number(rolled.intrinsic.natureTier || 1),
    };
    for (const k of INTRINSIC_RATING_KEYS) {
      intr[k] = Math.round(Number(rolled.intrinsic[k] ?? 55));
    }
    const dna = {};
    for (const k of CAREER_DNA_KEYS) {
      dna[k] = Math.round(Number(rolled.intrinsic.careerDna?.[k] ?? 55));
    }
    const ext = {
      massKg: Number(rolled.extrinsic.massKg || 74),
    };
    for (const k of EXTRINSIC_RATING_KEYS) {
      ext[k] = Math.round(Number(rolled.extrinsic[k] ?? 55));
    }
    const craft = {
      sl: Math.round(Number(rolled.extrinsic.disciplineCraft?.sl ?? 40)),
      gs: Math.round(Number(rolled.extrinsic.disciplineCraft?.gs ?? 40)),
      sg: Math.round(Number(rolled.extrinsic.disciplineCraft?.sg ?? 40)),
      dh: Math.round(Number(rolled.extrinsic.disciplineCraft?.dh ?? 40)),
    };
    this.custom.overrides = { intrinsic: intr, careerDna: dna, extrinsic: ext, disciplineCraft: craft };
  }
  async _ensureRosterLoaded(gender) {
    const g = gender === 'W' ? 'W' : 'M';
    if (this.rosterCache[g]) return this.rosterCache[g];
    this.rosterLoading = true;
    this.renderRosterList();
    try {
      const list = await loadRosterSex(g, './data/roster');
      this.rosterCache[g] = list;
      if (!this.real.selectedAthlete || this.real.selectedAthlete.gender !== g) {
        const sorted = [...list].sort((a, b) => bestFisOf(a) - bestFisOf(b));
        this.real.selectedAthlete = sorted[0] || null;
        this.real.selectedId = this.real.selectedAthlete?.id || null;
      }
      return list;
    } catch (err) {
      this.onToast(`Roster load error: ${err.message}`, true);
      return [];
    } finally {
      this.rosterLoading = false;
      this.renderRosterList();
      this.renderPreview();
    }
  }

  renderShell() {
    this.rootEl.innerHTML = `
      <div class="creator-shell">
        <!-- Top Broadcast Bar -->
        <header class="creator-topbar fis-navy-bar">
          <div class="creator-topbar-left">
            <button type="button" id="ccBtnBack" class="fis-btn fis-btn-ghost fis-btn-sm">← Title</button>
            <h1 class="creator-title">FIS Athlete Registration · 2026/27</h1>
          </div>
          <div class="creator-mode-tabs" role="tablist">
            <button type="button" class="creator-mode-tab ${this.mode === 'custom' ? 'active' : ''}" data-cc-mode="custom">
              Custom Skier
            </button>
            <button type="button" class="creator-mode-tab ${this.mode === 'real' ? 'active' : ''}" data-cc-mode="real">
              Real Oct 2026 Skier (5,001)
            </button>
          </div>
        </header>

        <!-- Split Landscape Workspace -->
        <div class="creator-split">
          <!-- LEFT PANE: Configuration Form -->
          <section class="creator-pane fis-panel-strong">
            <div id="ccLeftScroll" class="creator-scroll"></div>
          </section>

          <!-- RIGHT PANE: Live Preview & Confirm -->
          <aside class="creator-pane fis-panel-strong fis-panel-dual">
            <div id="ccPreviewHeader" class="preview-id-banner fis-navy-bar"></div>
            <div id="ccPreviewScroll" class="creator-scroll"></div>
            <div class="creator-footer-cta">
              <div style="font-size:11px; color:var(--fis-ink-muted);">
                Season Start: <strong class="fis-mono" style="color:var(--fis-ink-navy);">2026-10-01</strong> · List 466
              </div>
              <button type="button" id="ccBtnConfirm" class="fis-btn fis-btn-green">
                ✓ Launch Career
              </button>
            </div>
          </aside>
        </div>
      </div>
    `;

    this.rootEl.querySelector('#ccBtnBack')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this.onCancel();
    });

    this.rootEl.querySelectorAll('[data-cc-mode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextMode = btn.getAttribute('data-cc-mode');
        if (nextMode === this.mode) return;
        audioHaptics.playClick();
        this.mode = nextMode;
        this.renderShell();
        if (this.mode === 'real') {
          await this._ensureRosterLoaded(this.real.gender);
        } else {
          this.renderPreview();
        }
      });
    });

    this.rootEl.querySelector('#ccBtnConfirm')?.addEventListener('click', () => {
      audioHaptics.playClick();
      this._handleConfirmLaunch();
    });

    this.renderLeftPane();
  }

  renderLeftPane() {
    const container = this.rootEl.querySelector('#ccLeftScroll');
    if (!container) return;

    if (this.mode === 'custom') {
      this._renderCustomForm(container);
    } else {
      this._renderRealTakeoverForm(container);
    }
  }

  _applyHelmetColor(hex, container, syncWheel) {
    const norm = String(hex || HELMET_SWATCHES[0].hex).toUpperCase();
    this.helmetColor = norm;
    if (syncWheel) this.helmetHsl = hexToHsl(norm);
    const shell = document.querySelector('.alpine-shell');
    if (shell) shell.style.setProperty('--player-accent', norm);
    if (container) {
      container.querySelectorAll('[data-cc-swatch]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-cc-swatch').toUpperCase() === norm);
      });
      const chip = container.querySelector('#ccWheelChip');
      if (chip) chip.style.background = norm;
      const hexInp = container.querySelector('#ccHexInput');
      if (hexInp && document.activeElement !== hexInp) hexInp.value = norm;
      const lInp = container.querySelector('#ccLightSlider');
      if (lInp && syncWheel) lInp.value = String(this.helmetHsl.l);
      const lVal = container.querySelector('#ccLightVal');
      if (lVal) lVal.textContent = String(this.helmetHsl.l) + '%';
      const canvas = container.querySelector('#ccColorWheel');
      if (canvas && this.wheelOpen) this._drawColorWheel(canvas);
    }
    this.renderPreview();
  }

  _drawColorWheel(canvas) {
    if (!canvas) return;
    const size = canvas.width;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 5;
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const light = clampNum(this.helmetHsl.l, 18, 82);

    for (let y = 0; y < size; y += 1) {
      const dy = y - cy;
      for (let x = 0; x < size; x += 1) {
        const dx = x - cx;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) * 4;
        if (dist <= r + 1) {
          const hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
          const sat = clampNum((dist / r) * 100, 0, 100);
          const rgb = hslToRgb(hue, sat, light);
          const alpha = dist > r ? Math.max(0, Math.round((1 - (dist - r)) * 255)) : 255;
          data[idx] = rgb[0];
          data[idx + 1] = rgb[1];
          data[idx + 2] = rgb[2];
          data[idx + 3] = alpha;
        } else {
          data[idx + 3] = 0;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    // Subtle rim
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(10, 22, 40, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Active reticle
    const ang = (this.helmetHsl.h * Math.PI) / 180;
    const rad = (clampNum(this.helmetHsl.s, 0, 100) / 100) * r;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    ctx.beginPath();
    ctx.arc(px, py, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = this.helmetColor;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, py, 7.6, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(10, 22, 40, 0.65)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  _renderSharedOptionsHtml() {
    const visObj = VISIBILITY_OPTIONS.find((v) => v.id === this.visibilityMode);
    const visHint = visObj ? visObj.hint : '';
    const visButtons = VISIBILITY_OPTIONS.map((v) => {
      const cls = this.visibilityMode === v.id ? 'fis-seg-btn active' : 'fis-seg-btn';
      return '<button type="button" class="' + cls + '" data-cc-vis="' + v.id + '">' + v.label.split(' ')[0] + '</button>';
    }).join('');
    const swatchButtons = HELMET_SWATCHES.map((s) => {
      const active = this.helmetColor.toUpperCase() === s.hex.toUpperCase() ? ' active' : '';
      return '<button type="button" class="swatch-btn' + active + '" data-cc-swatch="' + s.hex + '" title="' + escapeHtml(s.label) + '" style="background:' + s.hex + ';"></button>';
    }).join('');
    const wheelHide = this.wheelOpen ? '' : ' hidden';
    const wheelBtnLabel = this.wheelOpen ? 'Hide Wheel' : 'Color Wheel';

    return '<div>' +
      '<div class="creator-section-title"><span>Broadcast Identity &amp; Fog-of-War</span></div>' +
      '<div class="form-grid-2" style="align-items:start;">' +
        '<div>' +
          '<label class="fis-label">Fog-of-War Scouting Mode</label>' +
          '<div class="fis-seg">' + visButtons + '</div>' +
          '<div id="ccVisHint" style="margin-top:3px; font-size:11px; color:var(--fis-ink-muted);">' + escapeHtml(visHint) + '</div>' +
        '</div>' +
        '<div>' +
          '<div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:4px;">' +
            '<label class="fis-label" style="margin:0;">Helmet / Broadcast Accent</label>' +
            '<button type="button" id="ccWheelToggle" class="fis-btn fis-btn-sm cc-wheel-toggle">' +
              '<span id="ccWheelChip" class="cc-wheel-chip" style="background:' + this.helmetColor + ';"></span>' +
              '<span>' + wheelBtnLabel + '</span>' +
            '</button>' +
          '</div>' +
          '<div class="swatch-row">' + swatchButtons + '</div>' +
          '<div id="ccWheelDrawer" class="cc-wheel-drawer' + wheelHide + '">' +
            '<canvas id="ccColorWheel" class="cc-wheel-canvas" width="136" height="136"></canvas>' +
            '<div class="cc-wheel-controls">' +
              '<div class="cc-wheel-row">' +
                '<span class="fis-label" style="margin:0;">Lightness</span>' +
                '<strong id="ccLightVal" class="fis-mono" style="font-size:11px;">' + this.helmetHsl.l + '%</strong>' +
              '</div>' +
              '<input id="ccLightSlider" type="range" min="22" max="76" value="' + this.helmetHsl.l + '" style="width:100%; accent-color:var(--fis-alpine-blue);" />' +
              '<div class="cc-wheel-row" style="margin-top:4px;">' +
                '<input id="ccHexInput" class="fis-input fis-mono" type="text" maxlength="7" value="' + escapeHtml(this.helmetColor) + '" style="height:28px; font-size:11.5px; padding:2px 7px;" />' +
                '<button type="button" id="ccWheelRandom" class="fis-btn fis-btn-sm" title="Random Accent">Mix</button>' +
              '</div>' +
              '<div style="font-size:10px; color:var(--fis-ink-muted); line-height:1.3;">Drag the wheel for any custom helmet finish &amp; broadcast stripe.</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  _bindSharedOptionEvents(container) {
    container.querySelectorAll('[data-cc-vis]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.visibilityMode = btn.getAttribute('data-cc-vis');
        container.querySelectorAll('[data-cc-vis]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-cc-vis') === this.visibilityMode);
        });
        const found = VISIBILITY_OPTIONS.find((v) => v.id === this.visibilityMode);
        const hintEl = container.querySelector('#ccVisHint');
        if (hintEl) hintEl.textContent = found ? found.hint : '';
        this.renderPreview();
      });
    });

    container.querySelectorAll('[data-cc-swatch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this._applyHelmetColor(btn.getAttribute('data-cc-swatch'), container, true);
      });
    });

    const toggleBtn = container.querySelector('#ccWheelToggle');
    const drawer = container.querySelector('#ccWheelDrawer');
    const canvas = container.querySelector('#ccColorWheel');
    const lightSlider = container.querySelector('#ccLightSlider');
    const hexInput = container.querySelector('#ccHexInput');
    const randBtn = container.querySelector('#ccWheelRandom');

    if (toggleBtn && drawer) {
      toggleBtn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.wheelOpen = !this.wheelOpen;
        drawer.classList.toggle('hidden', !this.wheelOpen);
        const span = toggleBtn.querySelector('span:last-child');
        if (span) span.textContent = this.wheelOpen ? 'Hide Wheel' : 'Color Wheel';
        if (this.wheelOpen && canvas) this._drawColorWheel(canvas);
      });
    }

    if (canvas) {
      if (this.wheelOpen) this._drawColorWheel(canvas);
      let dragging = false;
      const pickAt = (evt) => {
        const rect = canvas.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const r = Math.max(10, rect.width / 2 - 5);
        const dx = evt.clientX - rect.left - cx;
        const dy = evt.clientY - rect.top - cy;
        const dist = Math.min(r, Math.sqrt(dx * dx + dy * dy));
        const hue = Math.round((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360);
        const sat = Math.round((dist / r) * 100);
        this.helmetHsl = { h: hue, s: sat, l: this.helmetHsl.l };
        const hex = hslToHex(this.helmetHsl.h, this.helmetHsl.s, this.helmetHsl.l);
        this._applyHelmetColor(hex, container, false);
      };
      canvas.addEventListener('pointerdown', (evt) => {
        dragging = true;
        try { canvas.setPointerCapture(evt.pointerId); } catch {}
        pickAt(evt);
      });
      canvas.addEventListener('pointermove', (evt) => {
        if (!dragging) return;
        pickAt(evt);
      });
      const stopDrag = () => { dragging = false; };
      canvas.addEventListener('pointerup', stopDrag);
      canvas.addEventListener('pointercancel', stopDrag);
    }

    if (lightSlider) {
      lightSlider.addEventListener('input', (e) => {
        this.helmetHsl = { h: this.helmetHsl.h, s: this.helmetHsl.s, l: Number(e.target.value) };
        const hex = hslToHex(this.helmetHsl.h, this.helmetHsl.s, this.helmetHsl.l);
        this._applyHelmetColor(hex, container, false);
      });
    }

    if (hexInput) {
      hexInput.addEventListener('input', (e) => {
        const raw = e.target.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
          this._applyHelmetColor(raw, container, true);
        }
      });
    }

    if (randBtn) {
      randBtn.addEventListener('click', () => {
        audioHaptics.playClick();
        const h = Math.floor(Math.random() * 360);
        const s = 68 + Math.floor(Math.random() * 28);
        const l = 38 + Math.floor(Math.random() * 18);
        this.helmetHsl = { h, s, l };
        this._applyHelmetColor(hslToHex(h, s, l), container, true);
      });
    }
  }

  _renderCustomForm(container) {
    const c = this.custom;
    const nat = getNationInfo(c.nationality);
    const tierOpts = TIER_OPTIONS.map((t) => {
      const sel = c.tier === t.id ? ' selected' : '';
      return '<option value="' + t.id + '"' + sel + '>' + escapeHtml(t.label) + '</option>';
    }).join('');
    const biasOpts = BIAS_OPTIONS.map((b) => {
      const sel = c.disciplineBias === b.id ? ' selected' : '';
      return '<option value="' + b.id + '"' + sel + '>' + escapeHtml(b.label) + '</option>';
    }).join('');

    container.innerHTML = '<div>' +
      '<div class="creator-section-title">' +
        '<span>Athlete Identity</span>' +
        '<span class="fis-badge fis-badge-soft">Custom Career</span>' +
      '</div>' +
      '<div class="form-grid-2">' +
        '<div>' +
          '<label class="fis-label" for="ccNameInput">Full Name</label>' +
          '<input id="ccNameInput" class="fis-input" type="text" maxlength="38" value="' + escapeHtml(c.name) + '" placeholder="e.g. Lukas Brenner" />' +
        '</div>' +
        '<div>' +
          '<label class="fis-label">Category</label>' +
          '<div class="fis-seg">' +
            '<button type="button" class="fis-seg-btn ' + (c.gender === 'M' ? 'active' : '') + '" data-cc-gender="M">&#9794; Men</button>' +
            '<button type="button" class="fis-seg-btn ' + (c.gender === 'W' ? 'active' : '') + '" data-cc-gender="W">&#9792; Women</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="form-grid-2 cc-dob-row" style="margin-top:7px;">' +
        '<div>' +
          '<label class="fis-label" for="ccDobInput">Date of Birth <span style="color:var(--fis-ink-muted); font-weight:500;">(Season Oct 1, 2026)</span></label>' +
          '<input id="ccDobInput" class="fis-input fis-mono" type="date" min="1993-10-02" max="2011-10-01" value="' + escapeHtml(c.birthDate) + '" />' +
        '</div>' +
        '<div>' +
          '<label class="fis-label" for="ccAgeInput">Starting Age: <strong id="ccAgeVal" class="fis-mono">' + c.age + '</strong> <span id="ccDobPretty" style="color:var(--fis-ink-muted); font-weight:500;">(' + escapeHtml(formatBirthDatePretty(c.birthDate)) + ')</span></label>' +
          '<input id="ccAgeInput" type="range" min="15" max="32" value="' + c.age + '" style="width:100%; margin-top:7px; accent-color:var(--fis-alpine-blue);" />' +
        '</div>' +
      '</div>' +
      '<div class="nation-picker" style="margin-top:8px;">' +
        '<label class="fis-label">FIS Nation (95+ Active Federations)</label>' +
        '<button type="button" id="ccNationToggle" class="nation-selected-btn">' +
          flagImgHtml(nat.code, 'fis-flag') +
          '<span id="ccNationName">' + escapeHtml(nat.name) + '</span>' +
          '<span id="ccNationCode" class="nation-code">' + escapeHtml(nat.code) + ' &middot; ' + escapeHtml(nat.tierShort) + '</span>' +
          '<span class="nation-caret">&#9660;</span>' +
        '</button>' +
        '<div id="ccNationDropdown" class="nation-dropdown ' + (this.nationOpen ? '' : 'hidden') + '">' +
          '<input id="ccNationSearch" class="fis-input" type="search" value="' + escapeHtml(this.nationQuery) + '" placeholder="Search nation, code (AUT, SUI, USA, BRA, JPN)..." />' +
          '<div id="ccNationList" class="nation-list"></div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div>' +
      '<div class="creator-section-title"><span>Discipline Profile &amp; Starting Tier</span></div>' +
      '<div class="form-grid-2">' +
        '<div>' +
          '<label class="fis-label" for="ccTierSelect">Starting Competitive Tier</label>' +
          '<select id="ccTierSelect" class="fis-select">' + tierOpts + '</select>' +
        '</div>' +
        '<div>' +
          '<label class="fis-label" for="ccBiasSelect">Discipline Bias</label>' +
          '<select id="ccBiasSelect" class="fis-select">' + biasOpts + '</select>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div>' +
      '<div class="creator-section-title">' +
        '<span>Attribute &amp; Nature Builder</span>' +
        '<button type="button" id="ccBtnReroll" class="fis-btn fis-btn-sm">Re-roll DNA</button>' +
      '</div>' +
      '<div class="fis-seg" style="margin-bottom:6px;">' +
        '<button type="button" class="fis-seg-btn ' + (c.buildMode === 'roll' ? 'active' : '') + '" data-cc-bmode="roll">Realistic Roll (DNA Seed)</button>' +
        '<button type="button" class="fis-seg-btn ' + (c.buildMode === 'custom' ? 'active' : '') + '" data-cc-bmode="custom">Deep Custom Build</button>' +
      '</div>' +
      '<div id="ccCustomSlidersWrap" class="' + (c.buildMode === 'custom' ? '' : 'hidden') + '"></div>' +
    '</div>' +
    this._renderSharedOptionsHtml();

    // Bind Identity
    const nameInput = container.querySelector('#ccNameInput');
    if (nameInput) {
      nameInput.addEventListener('input', (e) => {
        this.custom.name = e.target.value;
        this.renderPreview();
      });
    }

    container.querySelectorAll('[data-cc-gender]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.custom.gender = btn.getAttribute('data-cc-gender');
        container.querySelectorAll('[data-cc-gender]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-cc-gender') === this.custom.gender);
        });
        if (this.custom.buildMode === 'custom') this._seedCustomOverridesFromCurrentRoll();
        this.renderCustomSliders();
        this.renderPreview();
      });
    });

    const dobInput = container.querySelector('#ccDobInput');
    const dobPretty = container.querySelector('#ccDobPretty');
    const ageInput = container.querySelector('#ccAgeInput');
    const ageVal = container.querySelector('#ccAgeVal');

    const syncAgeUi = () => {
      if (ageVal) ageVal.textContent = String(this.custom.age);
      if (ageInput) ageInput.value = String(this.custom.age);
      if (dobInput) dobInput.value = this.custom.birthDate;
      if (dobPretty) dobPretty.textContent = '(' + formatBirthDatePretty(this.custom.birthDate) + ')';
      if (this.custom.buildMode === 'custom' && this.activeAttrTab === 'body') {
        this.renderCustomSliders();
      }
      this.renderPreview();
    };

    if (dobInput) {
      dobInput.addEventListener('change', (e) => {
        const val = e.target.value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          this.custom.birthDate = val;
          this.custom.age = computeAgeOnSeasonStart(val);
          syncAgeUi();
        }
      });
    }

    if (ageInput) {
      ageInput.addEventListener('input', (e) => {
        this.custom.age = Number(e.target.value);
        this.custom.birthDate = shiftBirthDateToAge(this.custom.birthDate, this.custom.age);
        syncAgeUi();
      });
    }

    // Bind Nation Picker
    const natToggle = container.querySelector('#ccNationToggle');
    const natDrop = container.querySelector('#ccNationDropdown');
    const natSearch = container.querySelector('#ccNationSearch');
    if (natToggle) {
      natToggle.addEventListener('click', () => {
        audioHaptics.playClick();
        this.nationOpen = !this.nationOpen;
        if (natDrop) natDrop.classList.toggle('hidden', !this.nationOpen);
        if (this.nationOpen) {
          this.renderNationList();
          if (natSearch) natSearch.focus();
        }
      });
    }
    if (natSearch) {
      natSearch.addEventListener('input', (e) => {
        this.nationQuery = e.target.value;
        this.renderNationList();
      });
    }

    // Tier & Bias
    const tierSel = container.querySelector('#ccTierSelect');
    if (tierSel) {
      tierSel.addEventListener('change', (e) => {
        audioHaptics.playClick();
        this.custom.tier = e.target.value;
        if (this.custom.buildMode === 'custom') {
          this._seedCustomOverridesFromCurrentRoll();
          this.renderCustomSliders();
        }
        this.renderPreview();
      });
    }

    const biasSel = container.querySelector('#ccBiasSelect');
    if (biasSel) {
      biasSel.addEventListener('change', (e) => {
        audioHaptics.playClick();
        this.custom.disciplineBias = e.target.value;
        if (this.custom.buildMode === 'custom') {
          this._seedCustomOverridesFromCurrentRoll();
          this.renderCustomSliders();
        }
        this.renderPreview();
      });
    }

    // Build Mode & Reroll
    const rerollBtn = container.querySelector('#ccBtnReroll');
    if (rerollBtn) {
      rerollBtn.addEventListener('click', () => {
        audioHaptics.playClick();
        this.custom.seed = randomSeedToken();
        if (this.custom.buildMode === 'custom') {
          this._seedCustomOverridesFromCurrentRoll();
          this.renderCustomSliders();
        }
        this.renderPreview();
      });
    }

    container.querySelectorAll('[data-cc-bmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const bm = btn.getAttribute('data-cc-bmode');
        this.custom.buildMode = bm;
        if (bm === 'custom' && !this.custom.overrides) {
          this._seedCustomOverridesFromCurrentRoll();
        }
        container.querySelectorAll('[data-cc-bmode]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-cc-bmode') === bm);
        });
        const wrap = container.querySelector('#ccCustomSlidersWrap');
        if (wrap) wrap.classList.toggle('hidden', bm !== 'custom');
        this.renderCustomSliders();
        this.renderPreview();
      });
    });

    this._bindSharedOptionEvents(container);
    this.renderNationList();
    this.renderCustomSliders();
  }
  renderNationList() {
    const listEl = this.rootEl.querySelector('#ccNationList');
    if (!listEl) return;
    const matches = searchNations(this.nationQuery);
    if (matches.length === 0) {
      listEl.innerHTML = `<div style="padding:8px; font-size:12px; color:var(--fis-ink-muted);">No matching FIS nation.</div>`;
      return;
    }

    listEl.innerHTML = matches.map((n) => `
      <button type="button" class="nation-item ${n.code === this.custom.nationality ? 'active' : ''}" data-nat-code="${n.code}">
        ${flagImgHtml(n.code, 'fis-flag fis-flag-sm')}
        <span><strong>${escapeHtml(n.code)}</strong> · ${escapeHtml(n.name)}</span>
        <span class="nation-tier-tag">${escapeHtml(n.tierShort)}</span>
      </button>
    `).join('');

    listEl.querySelectorAll('[data-nat-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const code = btn.getAttribute('data-nat-code');
        this.custom.nationality = code;
        this.nationOpen = false;
        const nat = getNationInfo(code);
        const toggleBtn = this.rootEl.querySelector('#ccNationToggle');
        if (toggleBtn) {
          toggleBtn.innerHTML = `
            ${flagImgHtml(nat.code, 'fis-flag')}
            <span id="ccNationName">${escapeHtml(nat.name)}</span>
            <span id="ccNationCode" class="nation-code">${escapeHtml(nat.code)} · ${escapeHtml(nat.tierShort)}</span>
            <span class="nation-caret">▼</span>
          `;
        }
        this.rootEl.querySelector('#ccNationDropdown')?.classList.add('hidden');
        this.renderPreview();
      });
    });
  }

  _computeEffBadgeHtml(statKey, baseVal, natureDeltas) {
    const axis = STAT_NATURE_AXIS[statKey];
    if (!axis || !natureDeltas) return '';
    const delta = Number(natureDeltas[axis] || 0);
    if (delta === 0) return '';
    const eff = clampNum(Math.round(baseVal * (1 + delta)), 1, 99);
    const pct = Math.round(delta * 100);
    const sign = pct > 0 ? '+' : '';
    const cls = pct > 0 ? 'cc-eff-badge pos' : 'cc-eff-badge neg';
    return '<span class="' + cls + '" data-eff-for="' + statKey + '">Eff ' + eff + ' (' + sign + pct + '%)</span>';
  }

  _renderInfoBoxHtml(key) {
    const info = ATTR_META[key];
    if (!info) return '';
    return '<div id="ccAttrInfoBox" class="cc-info-box">' +
      '<div class="cc-info-title">' + escapeHtml(info.label) + '</div>' +
      '<div class="cc-info-body">' + escapeHtml(info.detail) + '</div>' +
    '</div>';
  }

  renderCustomSliders() {
    const wrap = this.rootEl.querySelector('#ccCustomSlidersWrap');
    if (!wrap || this.custom.buildMode !== 'custom') return;
    if (!this.custom.overrides) this._seedCustomOverridesFromCurrentRoll();

    const ov = this.custom.overrides;
    const intr = ov.intrinsic;
    const dna = ov.careerDna;
    const ext = ov.extrinsic;
    const craft = ov.disciplineCraft;
    const nId = intr.nature || 'composed';
    const nTier = nId === 'composed' ? 1 : clampNum(Number(intr.natureTier || 2), 1, 3);
    const nSpec = NATURE_SPECS[nId] || NATURE_SPECS.composed;
    const nMods = getNatureModifiers(nId, nTier);
    const nDeltas = nMods.deltas || { attack: 0, composure: 0, drive: 0, nerve: 0 };
    const ceilings = computeExtrinsicCeilings(intr, this.custom.gender);
    const curH = computeCurrentHeight(intr.adultHeightM, this.custom.age, this.custom.gender);
    const massBounds = getHealthyMassBounds(curH, intr.skeletalFrame, this.custom.gender);

    // Nature picker options
    const natureOpts = ALPINE_NATURES.map((id) => {
      const sp = NATURE_SPECS[id];
      const suffix = sp.boost && sp.penalty
        ? ' (+' + NATURE_AXIS_INFO[sp.boost].label + ' / -' + NATURE_AXIS_INFO[sp.penalty].label + ')'
        : ' (Balanced / Neutral 0%)';
      const sel = id === nId ? ' selected' : '';
      return '<option value="' + id + '"' + sel + '>' + escapeHtml(sp.label + suffix) + '</option>';
    }).join('');

    const tierBtns = NATURE_TIERS.map((t) => {
      const pct = Math.round((NATURE_TIER_MAGNITUDES[t] || 0.05) * 100);
      const roman = t === 1 ? 'I' : t === 2 ? 'II' : 'III';
      const disabled = nId === 'composed' ? ' disabled' : '';
      const active = nId !== 'composed' && nTier === t ? ' active' : '';
      return '<button type="button" class="fis-seg-btn' + active + '" data-cc-ntier="' + t + '"' + disabled + '>Tier ' + roman + ' (&plusmn;' + pct + '%)</button>';
    }).join('');

    let natureSummaryHtml;
    if (nSpec.boost && nSpec.penalty) {
      const pct = Math.round((NATURE_TIER_MAGNITUDES[nTier] || 0.10) * 100);
      const bInfo = NATURE_AXIS_INFO[nSpec.boost];
      const pInfo = NATURE_AXIS_INFO[nSpec.penalty];
      natureSummaryHtml = '<div class="cc-nature-summary">' +
        '<div><span class="cc-eff-badge pos">+' + pct + '% ' + escapeHtml(bInfo.label) + '</span> ' + escapeHtml(bInfo.affects) + '</div>' +
        '<div><span class="cc-eff-badge neg">-' + pct + '% ' + escapeHtml(pInfo.label) + '</span> ' + escapeHtml(pInfo.affects) + '</div>' +
      '</div>';
    } else {
      natureSummaryHtml = '<div class="cc-nature-summary"><div><span class="fis-badge fis-badge-soft">Neutral 0%</span> Balanced mental profile with zero stat trade-offs and steady adherence to your tactical plan.</div></div>';
    }

    // Category tabs
    const tabsHtml = ATTR_TABS.map((t) => {
      const cls = this.activeAttrTab === t.id ? 'cc-attr-tab active' : 'cc-attr-tab';
      return '<button type="button" class="' + cls + '" data-cc-atab="' + t.id + '">' + escapeHtml(t.label) + '</button>';
    }).join('');

    // Build active tab content
    let tabBodyHtml = '';
    if (this.activeAttrTab === 'body') {
      const frameOpts = SKELETAL_FRAMES.map((f) => {
        const sel = intr.skeletalFrame === f ? ' selected' : '';
        return '<option value="' + f + '"' + sel + '>' + escapeHtml(FRAME_LABELS[f] || f) + '</option>';
      }).join('');
      const agingOpts = AGING_CURVES.map((a) => {
        const sel = intr.agingCurve === a ? ' selected' : '';
        return '<option value="' + a + '"' + sel + '>' + escapeHtml(AGING_LABELS[a] || a) + '</option>';
      }).join('');
      const adultCm = Math.round(intr.adultHeightM * 100);
      const curCm = Math.round(curH * 100);
      const massVal = Number(ext.massKg || massBounds.idealKg).toFixed(1);
      const inBounds = ext.massKg >= massBounds.minKg && ext.massKg <= massBounds.maxKg;
      const bandCls = inBounds ? 'cc-cap-badge ok' : 'cc-cap-badge warn';
      const growthNote = this.custom.age < 19 ? ' (Now ' + curCm + ' cm at Age ' + this.custom.age + ')' : '';

      tabBodyHtml = '<div class="cc-body-grid">' +
        '<div class="cc-attr-card" data-info-key="skeletalFrame">' +
          '<div class="cc-attr-head"><label class="fis-label" style="margin:0;" for="ccFrameSel">Skeletal Frame</label><button type="button" class="cc-info-btn" data-cc-info="skeletalFrame">?</button></div>' +
          '<select id="ccFrameSel" class="fis-select" style="margin-top:4px;">' + frameOpts + '</select>' +
          '<div class="cc-attr-hint">' + escapeHtml(ATTR_META.skeletalFrame.short) + '</div>' +
        '</div>' +
        '<div class="cc-attr-card" data-info-key="agingCurve">' +
          '<div class="cc-attr-head"><label class="fis-label" style="margin:0;" for="ccAgingSel">Biological Aging Curve</label><button type="button" class="cc-info-btn" data-cc-info="agingCurve">?</button></div>' +
          '<select id="ccAgingSel" class="fis-select" style="margin-top:4px;">' + agingOpts + '</select>' +
          '<div class="cc-attr-hint">' + escapeHtml(ATTR_META.agingCurve.short) + '</div>' +
        '</div>' +
        '<div class="cc-attr-card" data-info-key="adultHeightM">' +
          '<div class="cc-attr-head">' +
            '<span class="cc-attr-name">Adult Height <strong id="ccHeightVal" class="fis-mono">' + adultCm + ' cm</strong><span id="ccCurHeightNote" style="font-size:10px; color:var(--fis-ink-muted);">' + escapeHtml(growthNote) + '</span></span>' +
            '<button type="button" class="cc-info-btn" data-cc-info="adultHeightM">?</button>' +
          '</div>' +
          '<input id="ccHeightSlider" type="range" min="150" max="202" step="1" value="' + adultCm + '" class="cc-range" />' +
          '<div class="cc-attr-hint">' + escapeHtml(ATTR_META.adultHeightM.short) + '</div>' +
        '</div>' +
        '<div class="cc-attr-card" data-info-key="massKg">' +
          '<div class="cc-attr-head">' +
            '<span class="cc-attr-name">Race Mass <strong id="ccMassVal" class="fis-mono">' + massVal + ' kg</strong> <span id="ccMassBand" class="' + bandCls + '">Healthy ' + massBounds.minKg.toFixed(0) + '-' + massBounds.maxKg.toFixed(0) + ' kg</span></span>' +
            '<div style="display:flex; gap:4px; align-items:center;">' +
              '<button type="button" id="ccBtnIdealMass" class="fis-btn fis-btn-sm" style="padding:1px 6px; font-size:10px;">Ideal</button>' +
              '<button type="button" class="cc-info-btn" data-cc-info="massKg">?</button>' +
            '</div>' +
          '</div>' +
          '<input id="ccMassSlider" type="range" min="45" max="115" step="0.5" value="' + massVal + '" class="cc-range" />' +
          '<div class="cc-attr-hint">' + escapeHtml(ATTR_META.massKg.short) + '</div>' +
        '</div>' +
      '</div>';
    } else {
      const keys = TAB_KEYS[this.activeAttrTab] || [];
      const isExtTab = this.activeAttrTab === 'phystech' || this.activeAttrTab === 'snowiq';
      const toolbar = isExtTab
        ? '<div class="cc-tab-toolbar"><span>Caps reflect your Genetics tab (unrestricted in Custom Build).</span><button type="button" id="ccBtnMatchCaps" class="fis-btn fis-btn-sm">Snap to Genetic Caps</button></div>'
        : '';
      const rowsHtml = keys.map((key) => {
        const meta = ATTR_META[key] || { label: key, short: '', detail: '' };
        let val = 55;
        let min = 15;
        let max = 99;
        let bucket = 'extrinsic';
        if (this.activeAttrTab === 'genetics') {
          val = intr[key] ?? 55;
          min = key === 'fiberBias' ? 0 : 15;
          max = key === 'fiberBias' ? 100 : 99;
          bucket = 'intrinsic';
        } else if (this.activeAttrTab === 'dna') {
          val = dna[key] ?? 55;
          bucket = 'careerDna';
        } else if (this.activeAttrTab === 'craft') {
          val = craft[key] ?? 40;
          min = 5;
          bucket = 'disciplineCraft';
        } else {
          val = ext[key] ?? 55;
          bucket = 'extrinsic';
        }
        const effHtml = this._computeEffBadgeHtml(key, val, nDeltas);
        let capHtml = '';
        if (isExtTab && ceilings && ceilings[key] != null) {
          const cap = Math.round(ceilings[key]);
          const cCls = val > cap ? 'cc-cap-badge warn' : 'cc-cap-badge ok';
          capHtml = '<span class="' + cCls + '" data-cap-for="' + key + '">Cap ' + cap + '</span>';
        }
        const fiberNote = key === 'fiberBias'
          ? '<span class="cc-cap-badge ok" id="ccFiberTag">' + (val >= 65 ? 'Fast-Twitch' : val <= 35 ? 'Slow-Twitch' : 'Balanced') + '</span>'
          : '';
        return '<div class="cc-slider-card" data-info-key="' + key + '">' +
          '<div class="cc-attr-head">' +
            '<span class="cc-attr-name">' + escapeHtml(meta.label) + ' ' + effHtml + ' ' + capHtml + ' ' + fiberNote + '</span>' +
            '<div style="display:flex; align-items:center; gap:5px;">' +
              '<strong class="fis-mono cc-slider-num" data-slider-val="' + key + '">' + val + '</strong>' +
              '<button type="button" class="cc-info-btn" data-cc-info="' + key + '">?</button>' +
            '</div>' +
          '</div>' +
          '<input type="range" class="cc-range" min="' + min + '" max="' + max + '" value="' + val + '" data-slider-bucket="' + bucket + '" data-slider-key="' + key + '" />' +
          '<div class="cc-attr-hint">' + escapeHtml(meta.short) + '</div>' +
        '</div>';
      }).join('');
      tabBodyHtml = toolbar + '<div class="cc-sliders-list">' + rowsHtml + '</div>';
    }

    wrap.innerHTML = '<div class="cc-custom-shell">' +
      '<div class="cc-nature-card">' +
        '<div class="form-grid-2" style="align-items:end;">' +
          '<div>' +
            '<label class="fis-label" for="ccNatureSelect">Alpine Nature (13 Hard-Locked Traits)</label>' +
            '<select id="ccNatureSelect" class="fis-select">' + natureOpts + '</select>' +
          '</div>' +
          '<div>' +
            '<label class="fis-label">Intensity Tier</label>' +
            '<div class="fis-seg">' + tierBtns + '</div>' +
          '</div>' +
        '</div>' +
        natureSummaryHtml +
      '</div>' +
      '<div class="cc-attr-tabs">' + tabsHtml + '</div>' +
      this._renderInfoBoxHtml(this.activeInfoKey) +
      tabBodyHtml +
    '</div>';

    // Bind Nature & Intensity
    const natSel = wrap.querySelector('#ccNatureSelect');
    if (natSel) {
      natSel.addEventListener('change', (e) => {
        audioHaptics.playClick();
        intr.nature = e.target.value;
        if (intr.nature === 'composed') intr.natureTier = 1;
        else if (!NATURE_TIERS.includes(Number(intr.natureTier))) intr.natureTier = 2;
        this.renderCustomSliders();
        this.renderPreview();
      });
    }
    wrap.querySelectorAll('[data-cc-ntier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (intr.nature === 'composed') return;
        audioHaptics.playClick();
        intr.natureTier = Number(btn.getAttribute('data-cc-ntier'));
        this.renderCustomSliders();
        this.renderPreview();
      });
    });

    // Bind Category Tabs
    wrap.querySelectorAll('[data-cc-atab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const nextTab = btn.getAttribute('data-cc-atab');
        this.activeAttrTab = nextTab;
        if (nextTab === 'body') this.activeInfoKey = 'skeletalFrame';
        else if (TAB_KEYS[nextTab] && TAB_KEYS[nextTab][0]) this.activeInfoKey = TAB_KEYS[nextTab][0];
        this.renderCustomSliders();
      });
    });

    // Bind Info Buttons
    const setActiveInfo = (k) => {
      if (!ATTR_META[k]) return;
      this.activeInfoKey = k;
      const box = wrap.querySelector('#ccAttrInfoBox');
      if (box) {
        const tEl = box.querySelector('.cc-info-title');
        const bEl = box.querySelector('.cc-info-body');
        if (tEl) tEl.textContent = ATTR_META[k].label;
        if (bEl) bEl.textContent = ATTR_META[k].detail;
      }
    };
    wrap.querySelectorAll('[data-cc-info]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        audioHaptics.playClick();
        setActiveInfo(btn.getAttribute('data-cc-info'));
      });
    });

    // Bind Body Tab controls
    const frameSel = wrap.querySelector('#ccFrameSel');
    if (frameSel) {
      frameSel.addEventListener('change', (e) => {
        audioHaptics.playClick();
        intr.skeletalFrame = e.target.value;
        setActiveInfo('skeletalFrame');
        this.renderCustomSliders();
        this.renderPreview();
      });
    }
    const agingSel = wrap.querySelector('#ccAgingSel');
    if (agingSel) {
      agingSel.addEventListener('change', (e) => {
        audioHaptics.playClick();
        intr.agingCurve = e.target.value;
        setActiveInfo('agingCurve');
        this.renderPreview();
      });
    }
    const heightSlider = wrap.querySelector('#ccHeightSlider');
    if (heightSlider) {
      heightSlider.addEventListener('input', (e) => {
        const cm = Number(e.target.value);
        intr.adultHeightM = Math.round(cm) / 100;
        setActiveInfo('adultHeightM');
        const hVal = wrap.querySelector('#ccHeightVal');
        if (hVal) hVal.textContent = cm + ' cm';
        const liveCurH = computeCurrentHeight(intr.adultHeightM, this.custom.age, this.custom.gender);
        const curNote = wrap.querySelector('#ccCurHeightNote');
        if (curNote) {
          curNote.textContent = this.custom.age < 19 ? ' (Now ' + Math.round(liveCurH * 100) + ' cm at Age ' + this.custom.age + ')' : '';
        }
        const mb = getHealthyMassBounds(liveCurH, intr.skeletalFrame, this.custom.gender);
        const bandEl = wrap.querySelector('#ccMassBand');
        if (bandEl) {
          bandEl.textContent = 'Healthy ' + mb.minKg.toFixed(0) + '-' + mb.maxKg.toFixed(0) + ' kg';
          bandEl.className = ext.massKg >= mb.minKg && ext.massKg <= mb.maxKg ? 'cc-cap-badge ok' : 'cc-cap-badge warn';
        }
        this.renderPreview();
      });
    }
    const massSlider = wrap.querySelector('#ccMassSlider');
    if (massSlider) {
      massSlider.addEventListener('input', (e) => {
        const kg = Number(e.target.value);
        ext.massKg = kg;
        setActiveInfo('massKg');
        const mVal = wrap.querySelector('#ccMassVal');
        if (mVal) mVal.textContent = kg.toFixed(1) + ' kg';
        const liveCurH = computeCurrentHeight(intr.adultHeightM, this.custom.age, this.custom.gender);
        const mb = getHealthyMassBounds(liveCurH, intr.skeletalFrame, this.custom.gender);
        const bandEl = wrap.querySelector('#ccMassBand');
        if (bandEl) {
          bandEl.className = kg >= mb.minKg && kg <= mb.maxKg ? 'cc-cap-badge ok' : 'cc-cap-badge warn';
        }
        this.renderPreview();
      });
    }
    const idealMassBtn = wrap.querySelector('#ccBtnIdealMass');
    if (idealMassBtn) {
      idealMassBtn.addEventListener('click', () => {
        audioHaptics.playClick();
        const liveCurH = computeCurrentHeight(intr.adultHeightM, this.custom.age, this.custom.gender);
        const mb = getHealthyMassBounds(liveCurH, intr.skeletalFrame, this.custom.gender);
        ext.massKg = Number(mb.idealKg.toFixed(1));
        this.renderCustomSliders();
        this.renderPreview();
      });
    }

    // Bind Snap to Genetic Caps button
    const matchCapsBtn = wrap.querySelector('#ccBtnMatchCaps');
    if (matchCapsBtn) {
      matchCapsBtn.addEventListener('click', () => {
        audioHaptics.playClick();
        const caps = computeExtrinsicCeilings(intr, this.custom.gender);
        for (const k of EXTRINSIC_RATING_KEYS) {
          if (caps[k] != null && ext[k] > caps[k]) ext[k] = Math.round(caps[k]);
        }
        this.renderCustomSliders();
        this.renderPreview();
      });
    }

    // Bind Numeric Attribute Sliders
    wrap.querySelectorAll('[data-slider-key]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const key = inp.getAttribute('data-slider-key');
        const bucket = inp.getAttribute('data-slider-bucket');
        const val = Number(e.target.value);
        ov[bucket][key] = val;
        setActiveInfo(key);
        const valEl = wrap.querySelector('[data-slider-val="' + key + '"]');
        if (valEl) valEl.textContent = String(val);
        const axis = STAT_NATURE_AXIS[key];
        if (axis && nDeltas[axis]) {
          const effEl = wrap.querySelector('[data-eff-for="' + key + '"]');
          if (effEl) {
            const eff = clampNum(Math.round(val * (1 + nDeltas[axis])), 1, 99);
            const pct = Math.round(nDeltas[axis] * 100);
            effEl.textContent = 'Eff ' + eff + ' (' + (pct > 0 ? '+' : '') + pct + '%)';
          }
        }
        if (bucket === 'extrinsic' && ceilings[key] != null) {
          const capEl = wrap.querySelector('[data-cap-for="' + key + '"]');
          if (capEl) {
            capEl.className = val > Math.round(ceilings[key]) ? 'cc-cap-badge warn' : 'cc-cap-badge ok';
          }
        }
        if (key === 'fiberBias') {
          const fTag = wrap.querySelector('#ccFiberTag');
          if (fTag) fTag.textContent = val >= 65 ? 'Fast-Twitch' : val <= 35 ? 'Slow-Twitch' : 'Balanced';
        }
        this.renderPreview();
      });
    });
  }
  _renderRealTakeoverForm(container) {
    const r = this.real;
    container.innerHTML = `
      <div>
        <div class="creator-section-title">
          <span>Take Over Real Oct 1, 2026 Skier (FIS List 466)</span>
          <span class="fis-badge fis-badge-blue">5,001 Roster</span>
        </div>
        <div class="roster-filter-row">
          <input id="ccRosterSearch" class="fis-input" type="search" value="${escapeHtml(r.query)}" placeholder="Search skier name, nation (SUI, USA, AUT) or FIS#..." />
          <div class="fis-seg">
            <button type="button" class="fis-seg-btn ${r.gender === 'M' ? 'active' : ''}" data-cc-rgender="M">♂ M</button>
            <button type="button" class="fis-seg-btn ${r.gender === 'W' ? 'active' : ''}" data-cc-rgender="W">♀ W</button>
          </div>
          <select id="ccRosterTier" class="fis-select">
            <option value="ALL" ${r.tierFilter === 'ALL' ? 'selected' : ''}>All Tiers</option>
            <option value="wc" ${r.tierFilter === 'wc' ? 'selected' : ''}>WC</option>
            <option value="ec" ${r.tierFilter === 'ec' ? 'selected' : ''}>COC</option>
            <option value="fis" ${r.tierFilter === 'fis' ? 'selected' : ''}>FIS</option>
            <option value="entry" ${r.tierFilter === 'entry' ? 'selected' : ''}>ENL</option>
          </select>
        </div>
        <div id="ccRosterCount" style="margin:5px 0 4px; font-size:11px; color:var(--fis-ink-muted);">Loading roster...</div>
        <div id="ccRosterList" class="roster-results-list"></div>
      </div>

      ${this._renderSharedOptionsHtml()}
    `;

    container.querySelector('#ccRosterSearch')?.addEventListener('input', (e) => {
      this.real.query = e.target.value;
      this.renderRosterList();
    });

    container.querySelectorAll('[data-cc-rgender]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const g = btn.getAttribute('data-cc-rgender');
        if (g === this.real.gender) return;
        audioHaptics.playClick();
        this.real.gender = g;
        container.querySelectorAll('[data-cc-rgender]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-cc-rgender') === g);
        });
        await this._ensureRosterLoaded(g);
      });
    });

    container.querySelector('#ccRosterTier')?.addEventListener('change', (e) => {
      audioHaptics.playClick();
      this.real.tierFilter = e.target.value;
      this.renderRosterList();
    });

    this._bindSharedOptionEvents(container);
    this.renderRosterList();
  }

  renderRosterList() {
    const listEl = this.rootEl.querySelector('#ccRosterList');
    const countEl = this.rootEl.querySelector('#ccRosterCount');
    if (!listEl) return;

    const fullList = this.rosterCache[this.real.gender];
    if (this.rosterLoading || !fullList) {
      if (countEl) countEl.textContent = `Loading ${this.real.gender === 'W' ? 'Women' : 'Men'} Oct 1, 2026 FIS Roster...`;
      listEl.innerHTML = `<div style="padding:12px; text-align:center; color:var(--fis-ink-muted);">Loading 2,500+ athletes...</div>`;
      return;
    }

    const q = this.real.query.trim().toLowerCase();
    const tierF = this.real.tierFilter;

    let filtered = fullList.filter((a) => {
      if (tierF !== 'ALL' && a.tier !== tierF) return false;
      if (!q) return true;
      return (
        String(a.name || '').toLowerCase().includes(q) ||
        String(a.nationality || '').toLowerCase().includes(q) ||
        String(a.fis?.fisCode || a.id || '').toLowerCase().includes(q)
      );
    });

    filtered.sort((a, b) => bestFisOf(a) - bestFisOf(b));
    const shown = filtered.slice(0, 60);

    if (countEl) {
      countEl.textContent = `Showing ${shown.length} of ${filtered.length.toLocaleString()} matching skiers (sorted by best FIS pts)`;
    }

    if (shown.length === 0) {
      listEl.innerHTML = `<div style="padding:10px; font-size:12px; color:var(--fis-ink-muted);">No athletes matched "${escapeHtml(this.real.query)}".</div>`;
      return;
    }

    listEl.innerHTML = shown.map((a) => {
      const isSelected = this.real.selectedId === a.id;
      const best = bestFisOf(a);
      return `
        <button type="button" class="roster-row ${isSelected ? 'active' : ''}" data-roster-id="${escapeHtml(a.id)}">
          ${flagImgHtml(a.nationality, 'fis-flag')}
          <div class="roster-row-main">
            <div class="roster-row-name">${formatAthleteNameHtml(a)}</div>
            <div class="roster-row-sub">
              ${escapeHtml(a.nationality)} · Age ${a.age} · ${escapeHtml(String(a.tier || 'fis').toUpperCase())}
              ${a.club ? `· ${escapeHtml(a.club)}` : ''}
            </div>
          </div>
          <div class="roster-row-pts">
            ${fmtFis(best)}
            <div style="font-size:9.5px; color:var(--fis-ink-muted); font-weight:500;">BEST FIS</div>
          </div>
        </button>
      `;
    }).join('');

    listEl.querySelectorAll('[data-roster-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioHaptics.playClick();
        const id = btn.getAttribute('data-roster-id');
        const found = fullList.find((a) => a.id === id) || null;
        this.real.selectedId = id;
        this.real.selectedAthlete = found;
        listEl.querySelectorAll('[data-roster-id]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-roster-id') === id);
        });
        this.renderPreview();
      });
    });
  }

  renderPreview() {
    const headEl = this.rootEl.querySelector('#ccPreviewHeader');
    const bodyEl = this.rootEl.querySelector('#ccPreviewScroll');
    if (!headEl || !bodyEl) return;

    const athlete = this._buildPreviewAthlete();
    if (!athlete) {
      headEl.innerHTML = '<div class="preview-name">Select an Athlete</div>';
      bodyEl.innerHTML = '<div style="color:var(--fis-ink-muted);">Choose a skier from the left panel to preview.</div>';
      return;
    }

    const nat = getNationInfo(athlete.nationality);
    const quota = describeNationQuota(athlete.nationality);
    const discRatings = computeDisciplineRatings(athlete);
    const nId = athlete.intrinsic?.nature;
    const nTier = athlete.intrinsic?.natureTier;
    const natureLabel = formatNatureLabel(nId, nTier);
    const nSpec = NATURE_SPECS[nId] || NATURE_SPECS.composed;
    const nPct = nSpec.boost ? Math.round((NATURE_TIER_MAGNITUDES[nTier || 1] || 0.05) * 100) : 0;
    const natureSub = nSpec.boost && nSpec.penalty
      ? '+' + nPct + '% ' + NATURE_AXIS_INFO[nSpec.boost].label + ' / -' + nPct + '% ' + NATURE_AXIS_INFO[nSpec.penalty].label
      : 'Balanced 0%';
    const tierUpper = String(athlete.tier || 'entry').toUpperCase();
    const isCustomBuild = this.mode === 'custom' && this.custom.buildMode === 'custom';
    const isFog = this.visibilityMode === 'authentic' && !isCustomBuild;
    const dobPretty = formatBirthDatePretty(athlete.birthDate);
    const dobPart = dobPretty ? ' &middot; Born ' + escapeHtml(dobPretty) : '';

    headEl.style.borderBottomColor = this.helmetColor;
    headEl.innerHTML = '<div class="preview-helmet-bar" style="background:' + this.helmetColor + ';"></div>' +
      flagImgHtml(athlete.nationality, 'fis-flag fis-flag-lg') +
      '<div style="min-width:0; flex:1;">' +
        '<div class="preview-name">' + formatAthleteNameHtml(athlete) + '</div>' +
        '<div class="preview-sub">' +
          '<span>' + escapeHtml(nat.code) + ' &middot; ' + escapeHtml(nat.name) + '</span>' +
          '<span>&bull;</span>' +
          '<span>' + (athlete.gender === 'W' ? 'Women' : 'Men') + ' &middot; Age ' + athlete.age + dobPart + '</span>' +
          '<span class="fis-badge fis-badge-blue">' + escapeHtml(tierUpper) + '</span>' +
          '<span class="fis-badge" style="background:rgba(255,255,255,0.16);" title="' + escapeHtml(natureSub) + '">' + escapeHtml(natureLabel) + '</span>' +
        '</div>' +
      '</div>';

    const ex = athlete.extrinsic || {};
    const statItems = [
      { label: 'Leg Strength', val: ex.legStrength },
      { label: 'Core Stability', val: ex.coreStability },
      { label: 'Carving Edge', val: ex.carvingEdgeFeel },
      { label: 'Gliding Aero', val: ex.glidingAero },
      { label: 'Quick Feet', val: ex.quickFeetRhythm },
      { label: 'Ice Grip', val: ex.iceGrip },
      { label: 'Course Line IQ', val: ex.courseLineIQ },
      { label: 'Composure', val: ex.raceComposure },
    ];

    const fmtStat = (v) => {
      const n = Math.round(Number(v) || 50);
      if (!isFog) return String(n);
      const lo = Math.max(20, Math.floor((n - 4) / 5) * 5);
      const hi = Math.min(99, lo + 9);
      return lo + '-' + hi;
    };

    const discs = ['DH', 'SG', 'GS', 'SL'];
    const fisPts = athlete.fis?.points || {};
    const discCells = discs.map((d) => {
      const rating = Math.round(discRatings?.[d] ?? discRatings?.[d.toLowerCase()] ?? 55);
      return '<div class="fis-disc-cell"><small>' + d + '</small><strong>' + fmtFis(fisPts[d]) + '</strong><span>OVR ' + (isFog ? fmtStat(rating) : rating) + '</span></div>';
    }).join('');

    const statBars = statItems.map((st) => {
      const pct = Math.max(10, Math.min(100, Math.round(Number(st.val) || 50)));
      return '<div class="stat-bar-item">' +
        '<div class="stat-bar-head"><span>' + st.label + '</span><span class="fis-mono">' + fmtStat(st.val) + '</span></div>' +
        '<div class="stat-bar-track"><div class="stat-bar-fill" style="width:' + pct + '%; background:' + this.helmetColor + ';"></div></div>' +
      '</div>';
    }).join('');

    const frameShort = String(athlete.intrinsic?.skeletalFrame || 'medium').toUpperCase();
    const agingShort = String(athlete.intrinsic?.agingCurve || 'normal').replace('_', ' ');
    const fogNote = (isCustomBuild && this.visibilityMode === 'authentic')
      ? '<div style="font-size:10.5px; color:var(--fis-ink-muted);">Showing exact ratings while customizing; Authentic Fog applies in-career.</div>'
      : '';

    bodyEl.innerHTML = '<div>' +
        '<div class="creator-section-title">' +
          '<span>Starting FIS Points &amp; Rating Preview</span>' +
          '<span style="font-size:10.5px; color:var(--fis-ink-muted);">' + (this.mode === 'real' ? 'Oct 1, 2026 List 466' : 'Projected Start') + '</span>' +
        '</div>' +
        '<div class="fis-grid-4">' + discCells + '</div>' +
      '</div>' +
      '<div>' +
        '<div class="creator-section-title">' +
          '<span>Physical &amp; Technical Profile</span>' +
          '<span class="fis-mono" style="font-size:10.5px; color:var(--fis-ink-muted);">' + Math.round((athlete.intrinsic?.currentHeightM || 1.78) * 100) + ' cm &middot; ' + Number(ex.massKg || 76).toFixed(1) + ' kg &middot; ' + escapeHtml(frameShort) + '</span>' +
        '</div>' +
        '<div class="stat-bars-grid">' + statBars + '</div>' +
        fogNote +
      '</div>' +
      '<div class="fed-box">' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">' +
          '<strong class="fis-display" style="font-size:12.5px; color:var(--fis-longines-navy);">' + escapeHtml(nat.code) + ' &middot; ' + escapeHtml(nat.tierLabel) + '</strong>' +
          '<span class="fis-badge fis-badge-soft">' + escapeHtml(natureLabel + ' (' + natureSub + ')') + '</span>' +
        '</div>' +
        '<div style="font-size:11px; color:var(--fis-ink-muted);">Aging: <strong style="color:var(--fis-ink); text-transform:capitalize;">' + escapeHtml(agingShort) + '</strong> &middot; Fog: <strong style="color:var(--fis-ink); text-transform:capitalize;">' + escapeHtml(this.visibilityMode.replace('_', ' ')) + '</strong></div>' +
        '<div>' + escapeHtml(quota.wcNote) + '</div>' +
        '<div style="color:var(--fis-ink-muted);">' + escapeHtml(quota.squadNote) + '</div>' +
      '</div>';
  }

  async _handleConfirmLaunch() {
    if (this.mode === 'custom' && !this.custom.name.trim()) {
      this.onToast('Please enter a skier name first.', true);
      return;
    }
    if (this.mode === 'real' && !this.real.selectedAthlete) {
      this.onToast('Select a skier from the Oct 1, 2026 roster first.', true);
      return;
    }

    this.onBusy(true, 'Generating 2026-27 FIS World...', 'Loading 5,001 skiers, 106 venues & full season calendar');

    try {
      const [menRoster, womenRoster, venueIndex] = await Promise.all([
        this.rosterCache.M ? Promise.resolve(this.rosterCache.M) : loadRosterSex('M', './data/roster'),
        this.rosterCache.W ? Promise.resolve(this.rosterCache.W) : loadRosterSex('W', './data/roster'),
        loadVenueIndex(),
      ]);
      this.rosterCache.M = menRoster;
      this.rosterCache.W = womenRoster;

      let playerConfig;
      let careerName;
      let seed;

      if (this.mode === 'real') {
        const raw = this.real.selectedAthlete;
        careerName = raw.name + ' (2026/27)';
        seed = 'takeover-' + raw.id + '-' + Date.now().toString(36);
        playerConfig = {
          id: raw.id,
          name: raw.name,
          gender: raw.gender,
          nationality: raw.nationality,
          club: raw.club || null,
          age: raw.age,
          birthDate: raw.birthDate || null,
          tier: raw.tier || 'fis',
          disciplineBias: raw.disciplineBias || null,
          archetype: raw.archetype || 'balanced',
          seed: 'takeover:' + raw.id,
          intrinsic: structuredClone(raw.intrinsic || {}),
          careerDna: structuredClone(raw.intrinsic?.careerDna || {}),
          extrinsic: structuredClone(raw.extrinsic || {}),
          disciplineCraft: raw.extrinsic?.disciplineCraft ? structuredClone(raw.extrinsic.disciplineCraft) : null,
          condition: structuredClone(raw.condition || {}),
          health: structuredClone(raw.health || {}),
          finances: structuredClone(raw.finances || {}),
          fis: structuredClone(raw.fis || {}),
          skiTechTier: raw.equipmentSlots?.skiTechTier || null,
        };
      } else {
        const c = this.custom;
        const useCustom = c.buildMode === 'custom' && c.overrides;
        careerName = c.name.trim() + ' (2026/27)';
        seed = c.seed + '-' + Date.now().toString(36);
        playerConfig = {
          id: 'player_main',
          name: c.name.trim(),
          gender: c.gender,
          nationality: c.nationality,
          age: c.age,
          birthDate: c.birthDate,
          tier: c.tier,
          disciplineBias: c.disciplineBias,
          seed: c.seed,
          intrinsic: useCustom ? { ...c.overrides.intrinsic } : {},
          careerDna: useCustom ? { ...c.overrides.careerDna } : {},
          extrinsic: useCustom ? { ...c.overrides.extrinsic } : {},
          disciplineCraft: useCustom ? { ...c.overrides.disciplineCraft } : null,
        };
      }

      const slotId = defaultSlotId(playerConfig.name);
      const state = createNewCareer({
        slotId,
        careerName,
        seasonYear: 2026,
        seed,
        playerConfig,
        menRoster,
        womenRoster,
        venueIndex,
      });

      state.visibilityMode = this.visibilityMode;
      state.playerCustomization = {
        helmetColor: this.helmetColor,
        originMode: this.mode,
        takeoverAthleteId: this.mode === 'real' ? playerConfig.id : null,
      };

      await this.store.saveCareer(state, { slotId });
      audioHaptics.playFinish(true);
      await this.onCareerCreated(state, slotId);
    } catch (err) {
      console.error(err);
      audioHaptics.playDnf();
      this.onToast('Failed to create career: ' + err.message, true);
    } finally {
      this.onBusy(false);
    }
  }
}
