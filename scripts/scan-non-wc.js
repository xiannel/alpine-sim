/**
 * Surgical Step 2 Scanner for non-WC athletes (ec / fis / entry).
 * Flags only real-world edge cases & any surviving outliers:
 *   - WIKIDATA_BIO : non-WC wikidata bio (verify height/weight & retirement)
 *   - VET_33+      : age >= 33 veteran (check for undocumented retirement)
 *   - NAME_CASING  : ALL-CAPS token (len >= 3) in display name (e.g. LILA GRACE)
 *   - STRAGGLER_BMI / STRAGGLER_STAT : any remaining extreme bio or stat
 */
import fs from 'node:fs';
import path from 'node:path';

const all = [
  ...JSON.parse(fs.readFileSync('www/data/roster/men.json', 'utf8')),
  ...JSON.parse(fs.readFileSync('www/data/roster/women.json', 'utf8')),
];

const nonWc = all.filter((a) => a.tier !== 'wc');
const rows = [];
const counts = {};

for (const a of nonWc) {
  const flags = [];
  const h = a.intrinsic.currentHeightM;
  const m = a.extrinsic.massKg;
  const bmi = m / (h * h);
  const dna = [
    a.intrinsic.structuralResilience,
    a.intrinsic.careerDna.workEthic,
    a.intrinsic.careerDna.bigStageNerve,
    a.intrinsic.careerDna.mentalResilience,
    a.intrinsic.careerDna.ambition,
  ];
  const ptsList = Object.values(a.fis.points).filter((v) => v != null && v < 990);
  const bestPts = ptsList.length ? Math.min(...ptsList) : 990;

  if (a.bioSource === 'wikidata') flags.push('WIKIDATA_BIO');
  if (a.age >= 33) flags.push('VET_33+');
  if (/\b[A-Z]{3,}\b/.test(a.name)) flags.push('NAME_CASING');

  const badBmi = a.gender === 'W' ? (bmi >= 25.0 || bmi <= 19.6) : (bmi >= 28.0 || bmi <= 21.4);
  if (badBmi) flags.push(`STRAGGLER_BMI(${bmi.toFixed(1)})`);

  if (a.intrinsic.riskAppetite < 44) flags.push(`LOW_RISK(${a.intrinsic.riskAppetite})`);
  if (a.intrinsic.fiberBias >= 95 || a.intrinsic.fiberBias <= 25) flags.push(`EXT_FIBER(${a.intrinsic.fiberBias})`);
  if (dna.some((v) => v >= 96 || v <= 45)) flags.push('EXT_DNA');

  if (flags.length > 0) {
    for (const f of flags) {
      const k = f.split('(')[0];
      counts[k] = (counts[k] || 0) + 1;
    }
    rows.push({
      fisCode: a.fis.fisCode,
      name: a.name,
      gender: a.gender,
      nation: a.nationality,
      tier: a.tier,
      age: a.age,
      bestPts: bestPts.toFixed(2),
      bioSource: a.bioSource,
      heightM: a.intrinsic.adultHeightM,
      massKg: m,
      bmi: bmi.toFixed(1),
      frame: a.intrinsic.skeletalFrame,
      flags: flags.join(';'),
    });
  }
}

const tierOrd = { ec: 0, fis: 1, entry: 2 };
rows.sort((a, b) => (tierOrd[a.tier] - tierOrd[b.tier]) || (Number(a.bestPts) - Number(b.bestPts)));

const header = 'fisCode,name,gender,nation,tier,age,bestPts,bioSource,heightM,massKg,bmi,frame,flags';
const esc = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = [header, ...rows.map((r) => header.split(',').map((k) => esc(r[k])).join(','))].join('\n') + '\n';

const outLocal = 'scripts/data/roster/scan-non-wc.csv';
fs.writeFileSync(outLocal, csv, 'utf8');

const dlDir = path.join(process.env.HOME || '', 'storage', 'downloads');
if (fs.existsSync(dlDir)) {
  fs.writeFileSync(path.join(dlDir, 'scan-non-wc.csv'), csv, 'utf8');
}

console.log(`=== STEP 2 SURGICAL SCAN (n=${nonWc.length} non-WC) ===`);
console.log(`Total flagged rows: ${rows.length} / ${nonWc.length} (${(100 * rows.length / nonWc.length).toFixed(2)}%)`);
console.log('Flag breakdown:', counts);
console.log(`Saved -> ${outLocal}${fs.existsSync(dlDir) ? ' & ~/storage/downloads/scan-non-wc.csv' : ''}`);
