import fs from 'node:fs';
import path from 'node:path';
import {
  queryCourses,
  loadVenue,
  buildRosterRaceField,
  computeDisciplineRatings,
  solveMacroRace,
  simulateRaceWeekend,
} from '../www/js/engine/index.js';

const TIERS = ['WC', 'COC', 'FIS', 'ENL'];
const SEXES = ['M', 'W'];
const DISCS = ['DH', 'SG', 'GS', 'SL'];
const PENALTY_FLOORS = { WC: 0, COC: 15, FIS: 23, ENL: 60 };

const PAIRS_TARGET = Math.max(32, Number(process.argv[2] || 5000)); // 5000 pairs = 10,000 total races
const REPORT_PATH = path.resolve('scripts/data/verify-10k-sidebyside-report.txt');

const outLines = [];
function log(line = '') {
  console.log(line);
  outLines.push(line);
}

function pearson(xs, ys) {
  const n = xs.length;
  if (n < 5) return 0;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / n, my = sy / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const den = Math.sqrt(dx2 * dy2);
  return den > 1e-9 ? num / den : 0;
}

function createEngineStats() {
  return {
    races: 0,
    completed: 0,
    cancelled: 0,
    reserveStarts: 0,
    anomalies: [],
    sumWinTime: 0,
    minWinTime: Infinity,
    maxWinTime: -Infinity,
    sumG13: 0, countG13: 0,
    sumG110: 0, countG110: 0,
    sumG130: 0, countG130: 0,
    sumFin: 0,
    sumDnf: 0,
    sumStarters: 0,
    sumPen: 0,
    minPen: Infinity,
    sumWinBib: 0,
    bibGt15Wins: 0,
    byAthlete: new Map(), // id -> { id, name, ovr, wcsl, fisPts, wins, podiums, top10s, starts, dnfs }
  };
}

function recordRace(stats, res, fieldMetaById, tier, disc, seedLabel) {
  stats.races += 1;
  if (!res || res.cancelled) {
    stats.cancelled += 1;
    return;
  }

  const official = res.officialResults || res.finalized?.officialResults;
  const standings = official?.standings;
  if (!Array.isArray(standings) || standings.length === 0) {
    stats.anomalies.push(`${seedLabel}: missing standings`);
    return;
  }

  if (
    res.juryRun1?.status === 'LOWERED_RESERVE_START' ||
    res.juryRun2?.status === 'LOWERED_RESERVE_START' ||
    Number(res.reserveStartRun1S || 0) > 0 ||
    Number(res.reserveStartRun2S || 0) > 0
  ) {
    stats.reserveStarts += 1;
  }

  const finishers = standings.filter((r) => r.status === 'FINISHED' && Number.isFinite(r.timeSec));
  const starters = standings.filter((r) => r.status !== 'DNS');
  const dnfs = standings.filter((r) => r.status === 'DNF' || r.status === 'DNF1' || r.status === 'DNF2' || r.status === 'DSQ');

  const isTwoRun = disc === 'SL' || disc === 'GS';
  if (finishers.length < 3) {
    stats.anomalies.push(`${seedLabel}: only ${finishers.length} finishers`);
    return;
  }
  if (isTwoRun && finishers.length > 36) {
    stats.anomalies.push(`${seedLabel}: 2-run event had ${finishers.length} > 36 finishers`);
  }

  const winTime = finishers[0].timeSec;
  if (!Number.isFinite(winTime) || winTime < 20 || winTime > 260) {
    stats.anomalies.push(`${seedLabel}: abnormal winTime=${winTime}`);
  }

  const rawPen = official.appliedPenalty ?? (typeof official.penalty === 'object' ? official.penalty?.finalPenalty : official.penalty) ?? official.racePenalty ?? 0;
  const pen = Number(rawPen);
  const floor = PENALTY_FLOORS[tier] ?? 0;
  if (tier === 'WC' && pen !== 0) {
    stats.anomalies.push(`${seedLabel}: WC penalty=${pen} (expected 0)`);
  } else if (tier !== 'WC' && pen + 1e-6 < floor) {
    stats.anomalies.push(`${seedLabel}: ${tier} penalty=${pen} < floor ${floor}`);
  }

  stats.completed += 1;
  stats.sumWinTime += winTime;
  if (winTime < stats.minWinTime) stats.minWinTime = winTime;
  if (winTime > stats.maxWinTime) stats.maxWinTime = winTime;
  stats.sumFin += finishers.length;
  stats.sumDnf += dnfs.length;
  stats.sumStarters += Math.max(1, starters.length);
  stats.sumPen += pen;
  if (pen < stats.minPen) stats.minPen = pen;

  if (finishers.length >= 3) {
    stats.sumG13 += finishers[2].timeSec - winTime;
    stats.countG13 += 1;
  }
  if (finishers.length >= 10) {
    stats.sumG110 += finishers[9].timeSec - winTime;
    stats.countG110 += 1;
  }
  if (finishers.length >= 30) {
    stats.sumG130 += finishers[29].timeSec - winTime;
    stats.countG130 += 1;
  }

  const winner = finishers[0];
  const winBib = Number(winner.bibNumber ?? winner.bib ?? 0);
  stats.sumWinBib += winBib;
  if (winBib > 15) stats.bibGt15Wins += 1;

  for (const row of standings) {
    const id = row.athleteId;
    let rec = stats.byAthlete.get(id);
    if (!rec) {
      const m = fieldMetaById.get(id) || { name: row.name || id, ovr: 0, wcsl: 0, fisPts: 990 };
      rec = { id, name: m.name, ovr: m.ovr, wcsl: m.wcsl, fisPts: m.fisPts, wins: 0, podiums: 0, top10s: 0, starts: 0, dnfs: 0 };
      stats.byAthlete.set(id, rec);
    }
    if (row.status !== 'DNS') rec.starts += 1;
    if (row.status === 'DNF' || row.status === 'DNF1' || row.status === 'DNF2' || row.status === 'DSQ') rec.dnfs += 1;
    if (row.status === 'FINISHED') {
      const rk = Number(row.rank || 999);
      if (rk === 1) rec.wins += 1;
      if (rk <= 3) rec.podiums += 1;
      if (rk <= 10) rec.top10s += 1;
    }
  }
}

function summarize(st) {
  const c = Math.max(1, st.completed);
  return {
    completed: st.completed,
    cancelledPct: (st.cancelled / Math.max(1, st.races)) * 100,
    reservePct: (st.reserveStarts / Math.max(1, st.races)) * 100,
    winAvg: st.sumWinTime / c,
    g13: st.countG13 ? st.sumG13 / st.countG13 : NaN,
    g110: st.countG110 ? st.sumG110 / st.countG110 : NaN,
    g130: st.countG130 ? st.sumG130 / st.countG130 : NaN,
    dnfPct: (st.sumDnf / Math.max(1, st.sumStarters)) * 100,
    finAvg: st.sumFin / c,
    penAvg: st.sumPen / c,
    avgWinBib: st.sumWinBib / c,
    bibGt15Pct: (st.bibGt15Wins / c) * 100,
    uniqWinners: [...st.byAthlete.values()].filter((r) => r.wins > 0).length,
    anomalies: st.anomalies.length,
  };
}

function top10List(st) {
  const c = Math.max(1, st.completed);
  return [...st.byAthlete.values()]
    .sort((a, b) => (b.wins - a.wins) || (b.podiums - a.podiums) || (b.top10s - a.top10s) || (b.ovr - a.ovr))
    .slice(0, 10)
    .map((r) => ({
      ...r,
      winPct: (r.wins / c) * 100,
      podPct: (r.podiums / c) * 100,
    }));
}

function fmt(n, d = 2) {
  return Number.isFinite(n) ? n.toFixed(d) : '  - ';
}

async function main() {
  const t0 = Date.now();
  log('=============================================================================================================');
  log(`  ALPINE-SIM 10K SIDE-BY-SIDE VERIFICATION: Quick Macro (solveMacroRace) vs Race Weekend (simulateRaceWeekend)`);
  log(`  Target: ${PAIRS_TARGET} paired matchups = ${PAIRS_TARGET * 2} total races | Strict Tier-to-Course Isolation | Top 10 Output`);
  log('=============================================================================================================');

  // 1. Load all 32 strata: strict tier-only courses + strict tier-only roster fields
  const strata = [];
  const venueCache = new Map();
  const coveredCourseKeys = new Set();
  let crossTierViolations = 0;

  for (const tier of TIERS) {
    for (const sex of SEXES) {
      for (const disc of DISCS) {
        const courses = await queryCourses({ tier, discipline: disc, gender: sex });
        // Strict isolation guard: verify every returned course truly belongs to this tier
        for (const c of courses) {
          if (String(c.tier).toUpperCase() !== tier) crossTierViolations += 1;
          if (!venueCache.has(c.venueId)) {
            venueCache.set(c.venueId, await loadVenue(c.venueId));
          }
        }
        if (courses.length === 0) {
          log(`[WARN] Stratum ${tier} ${sex} ${disc} has 0 eligible ${tier} courses — skipped.`);
          continue;
        }

        const field = await buildRosterRaceField({
          gender: sex,
          discipline: disc,
          raceTier: tier,
          fieldSize: 60,
        });

        const fieldMetaById = new Map();
        const attrRows = [];
        for (const a of field) {
          const ovr = computeDisciplineRatings(a)[disc];
          const wcsl = a.fis?.wcslPoints?.[disc] ?? 0;
          const fisPts = a.fis?.points?.[disc] ?? 990;
          fieldMetaById.set(a.id, { name: a.name, ovr, wcsl, fisPts });
          attrRows.push({
            id: a.id,
            name: a.name,
            ovr,
            wcsl,
            fisPts,
            massKg: a.extrinsic?.massKg ?? 75,
            fiberBias: a.intrinsic?.fiberBias ?? 50,
            riskAppetite: a.intrinsic?.riskAppetite ?? 55,
            heightM: a.intrinsic?.currentHeightM ?? 1.75,
            nature: a.intrinsic?.nature || 'none',
            tier: a.tier,
          });
        }

        strata.push({
          key: `${tier}_${sex}_${disc}`,
          tier,
          sex,
          disc,
          courses,
          field,
          fieldMetaById,
          attrRows,
          macro: createEngineStats(),
          weekend: createEngineStats(),
          pairCount: 0,
        });
      }
    }
  }

  log(`Loaded ${venueCache.size} venues, ${strata.length}/32 active strata, strict cross-tier violations: ${crossTierViolations} (${Date.now() - t0} ms)\n`);

  // 2. Build balanced schedule across all 32 strata & round-robin all eligible courses within each stratum
  const basePairs = Math.floor(PAIRS_TARGET / strata.length);
  const remPairs = PAIRS_TARGET % strata.length;
  const jobs = [];
  for (let sIdx = 0; sIdx < strata.length; sIdx++) {
    const st = strata[sIdx];
    const count = basePairs + (sIdx < remPairs ? 1 : 0);
    for (let k = 0; k < count; k++) {
      const course = st.courses[k % st.courses.length];
      coveredCourseKeys.add(`${course.venueId}/${course.id}`);
      jobs.push({ st, course, k });
    }
  }

  // 3. Execute paired simulations with live progress
  const simStart = Date.now();
  let macroMsTotal = 0;
  let weekendMsTotal = 0;

  for (let i = 0; i < jobs.length; i++) {
    const { st, course, k } = jobs[i];
    const venueJson = venueCache.get(course.venueId);
    const seed = `v10k:${st.key}:${course.venueId}:${course.id}:${k}`;
    const commonCfg = {
      venueJson,
      courseId: course.id,
      discipline: st.disc,
      tier: st.tier,
      athletes: st.field,
      seed,
      isNightRace: Boolean(course.nightRace),
      skipJuryCancel: false,
      mutateAthletes: false,
    };

    const tm0 = performance.now();
    const macroRes = solveMacroRace(commonCfg);
    macroMsTotal += performance.now() - tm0;
    recordRace(st.macro, macroRes, st.fieldMetaById, st.tier, st.disc, `MACRO:${seed}`);

    const tw0 = performance.now();
    const wkRes = simulateRaceWeekend(commonCfg);
    weekendMsTotal += performance.now() - tw0;
    recordRace(st.weekend, wkRes?.summary || wkRes, st.fieldMetaById, st.tier, st.disc, `WEEKEND:${seed}`);

    st.pairCount += 1;

    if ((i + 1) % 250 === 0 || i + 1 === jobs.length) {
      const elapsedSec = (Date.now() - simStart) / 1000;
      const pct = (((i + 1) / jobs.length) * 100).toFixed(1);
      const rate = (i + 1) / Math.max(0.01, elapsedSec);
      const etaSec = (jobs.length - (i + 1)) / Math.max(0.01, rate);
      process.stdout.write(
        `\rProgress: ${i + 1}/${jobs.length} pairs (${(i + 1) * 2} races, ${pct}%) | elapsed ${elapsedSec.toFixed(1)}s | ETA ${etaSec.toFixed(0)}s   `
      );
    }
  }
  process.stdout.write('\n\n');

  // 4. Print Side-by-Side 32-Stratum Overview Table
  log('=== SIDE-BY-SIDE 32-STRATUM SUMMARY (M = Quick Macro | W = Race Weekend) ===');
  log('Stratum      | Crs | Pairs | Win(s) M / W (d%)     | #1->10 M / W  | DNF% M / W    | Cancel% M/W | Pen M/W  | Uniq M/W | Anom');
  log('-------------+-----+-------+-----------------------+---------------+---------------+-------------+----------+----------+-----');

  const parityFlags = [];
  const biasFlags = [];
  let totalAnomalies = 0;

  for (const st of strata) {
    const ms = summarize(st.macro);
    const ws = summarize(st.weekend);
    const winDiffPct = ((ws.winAvg - ms.winAvg) / Math.max(1, ms.winAvg)) * 100;
    totalAnomalies += ms.anomalies + ws.anomalies;

    log(
      `${st.key.padEnd(12)} | ${String(st.courses.length).padStart(3)} | ${String(st.pairCount).padStart(5)} | ` +
      `${fmt(ms.winAvg, 2).padStart(6)}/${fmt(ws.winAvg, 2).padStart(6)} (${(winDiffPct >= 0 ? '+' : '') + winDiffPct.toFixed(1)}%) | ` +
      `${fmt(ms.g110, 2).padStart(5)} / ${fmt(ws.g110, 2).padStart(5)} | ` +
      `${fmt(ms.dnfPct, 1).padStart(5)} / ${fmt(ws.dnfPct, 1).padStart(5)} | ` +
      `${fmt(ms.cancelledPct, 1).padStart(4)} / ${fmt(ws.cancelledPct, 1).padStart(4)} | ` +
      `${fmt(ms.penAvg, 1).padStart(4)}/${fmt(ws.penAvg, 1).padStart(4)} | ` +
      `${String(ms.uniqWinners).padStart(3)} / ${String(ws.uniqWinners).padStart(3)} | ` +
      `${ms.anomalies}/${ws.anomalies}`
    );

    // Button parity thresholds
    if (Math.abs(winDiffPct) > 1.5) {
      parityFlags.push(`${st.key}: Win time drift ${winDiffPct.toFixed(2)}% (Macro ${ms.winAvg.toFixed(2)}s vs Weekend ${ws.winAvg.toFixed(2)}s)`);
    }
    if (Math.abs(ws.dnfPct - ms.dnfPct) > 2.5) {
      parityFlags.push(`${st.key}: DNF% drift ${(ws.dnfPct - ms.dnfPct).toFixed(1)}pp (Macro ${ms.dnfPct.toFixed(1)}% vs Weekend ${ws.dnfPct.toFixed(1)}%)`);
    }
    if (Number.isFinite(ms.g110) && Number.isFinite(ws.g110) && Math.abs(ws.g110 - ms.g110) > 0.35) {
      parityFlags.push(`${st.key}: #1->10 spread drift ${(ws.g110 - ms.g110).toFixed(2)}s (Macro ${ms.g110.toFixed(2)}s vs Weekend ${ws.g110.toFixed(2)}s)`);
    }
    if (Math.abs(ws.cancelledPct - ms.cancelledPct) > 2.0) {
      parityFlags.push(`${st.key}: Jury cancel% drift ${(ws.cancelledPct - ms.cancelledPct).toFixed(1)}pp`);
    }
  }

  // 5. Print Side-by-Side TOP 10 WINNERS per Stratum + Hidden Bias Check
  log('\n=== SIDE-BY-SIDE TOP 10 WINNERS PER STRATUM (ALL 32 STRATA) ===');
  for (const st of strata) {
    const mTop = top10List(st.macro);
    const wTop = top10List(st.weekend);
    const ms = summarize(st.macro);
    const ws = summarize(st.weekend);

    // OVR Top-3 reference in this field
    const byOvr = [...st.attrRows].sort((a, b) => (b.ovr - a.ovr) || (b.wcsl - a.wcsl) || (a.fisPts - b.fisPts));
    const topOvr = byOvr[0]?.ovr ?? 0;

    log(`\n--- ${st.tier} ${st.sex} ${st.disc} | Courses: ${st.courses.length} | Completed M=${ms.completed} W=${ws.completed} | Top OVR in field: ${byOvr[0]?.name} (${topOvr}) ---`);
    log('Rk | QUICK MACRO TOP 10                 OVR  Win%  Pod% | RACE WEEKEND TOP 10                OVR  Win%  Pod%');
    log('---+---------------------------------------------------+--------------------------------------------------');

    for (let r = 0; r < 10; r++) {
      const m = mTop[r];
      const w = wTop[r];
      const mStr = m
        ? `${m.name.slice(0, 29).padEnd(29)} ${String(m.ovr).padStart(3)} ${fmt(m.winPct, 1).padStart(5)}% ${fmt(m.podPct, 1).padStart(4)}%`
        : ''.padEnd(47);
      const wStr = w
        ? `${w.name.slice(0, 29).padEnd(29)} ${String(w.ovr).padStart(3)} ${fmt(w.winPct, 1).padStart(5)}% ${fmt(w.podPct, 1).padStart(4)}%`
        : ''.padEnd(47);
      log(`${String(r + 1).padStart(2)} | ${mStr} | ${wStr}`);
    }

    // Hidden formula bias checks on Top-20 OVR contenders (combined M+W win rate)
    const contenders = byOvr.slice(0, 20);
    const combinedWinPct = contenders.map((c) => {
      const mr = st.macro.byAthlete.get(c.id);
      const wr = st.weekend.byAthlete.get(c.id);
      const wins = (mr?.wins || 0) + (wr?.wins || 0);
      return (wins / Math.max(1, st.macro.completed + st.weekend.completed)) * 100;
    });
    const ovrs = contenders.map((c) => c.ovr);

    // Check if #1 overall winner is >= 3 OVR below the field's top OVR AND wins > 1.35x the top-OVR skier
    const topMacro = mTop[0];
    const topOvrAthlete = byOvr[0];
    const topOvrMacroWins = st.macro.byAthlete.get(topOvrAthlete.id)?.wins || 0;
    if (topMacro && topOvr - topMacro.ovr >= 3 && topMacro.wins > Math.max(4, topOvrMacroWins * 1.35)) {
      biasFlags.push(
        `${st.key}: #1 Macro winner ${topMacro.name} (OVR ${topMacro.ovr}, ${topMacro.winPct.toFixed(1)}%) out-wins top-OVR ${topOvrAthlete.name} (OVR ${topOvr}, ${((topOvrMacroWins / Math.max(1, ms.completed)) * 100).toFixed(1)}%)`
      );
    }

    // Linear residual of winPct given OVR -> check correlation with hidden attributes
    const meanOvr = ovrs.reduce((a, b) => a + b, 0) / ovrs.length;
    const meanWin = combinedWinPct.reduce((a, b) => a + b, 0) / combinedWinPct.length;
    let num = 0, den = 0;
    for (let i = 0; i < ovrs.length; i++) {
      num += (ovrs[i] - meanOvr) * (combinedWinPct[i] - meanWin);
      den += (ovrs[i] - meanOvr) ** 2;
    }
    const slope = den > 1e-6 ? num / den : 0;
    const residuals = combinedWinPct.map((w, i) => w - (meanWin + slope * (ovrs[i] - meanOvr)));

    for (const attr of ['massKg', 'fiberBias', 'riskAppetite', 'heightM']) {
      const vals = contenders.map((c) => c[attr]);
      const r = pearson(vals, residuals);
      // Ignore expected positive massKg correlation in DH
      if (attr === 'massKg' && st.disc === 'DH' && r > 0) continue;
      if (Math.abs(r) >= 0.50) {
        biasFlags.push(`${st.key}: OVR-residual win% correlates with ${attr} (r=${r.toFixed(2)})`);
      }
    }
  }

  // 6. Final Audit Summary
  log('\n=============================================================================================================');
  log('  FINAL AUDIT SUMMARY');
  log('=============================================================================================================');
  log(`Total Races Run         : ${jobs.length * 2} (${jobs.length} Quick Macro + ${jobs.length} Race Weekend)`);
  log(`Unique Courses Exercised: ${coveredCourseKeys.size} / 246 (strict tier isolation violations: ${crossTierViolations})`);
  log(`Avg Speed per Race      : Quick Macro ${(macroMsTotal / jobs.length).toFixed(2)} ms | Race Weekend ${(weekendMsTotal / jobs.length).toFixed(2)} ms`);
  log(`Total Hard Anomalies    : ${totalAnomalies}`);
  if (totalAnomalies > 0) {
    for (const st of strata) {
      for (const a of [...st.macro.anomalies.slice(0, 3), ...st.weekend.anomalies.slice(0, 3)]) {
        log(`  [ANOMALY] ${a}`);
      }
    }
  }

  log(`\nButton Parity Flags (${parityFlags.length}):`);
  if (parityFlags.length === 0) log('  NONE — Quick Macro and Race Weekend match tightly across all 32 strata.');
  else parityFlags.forEach((f) => log(`  [PARITY] ${f}`));

  log(`\nPotential Hidden Formula Bias Flags (${biasFlags.length}):`);
  if (biasFlags.length === 0) log('  NONE — No lower-OVR ringers or runaway attribute biases detected.');
  else biasFlags.forEach((f) => log(`  [BIAS]   ${f}`));

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, outLines.join('\n') + '\n', 'utf8');
  log(`\nSaved complete report -> ${REPORT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
