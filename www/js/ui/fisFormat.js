// FIS 3-Letter Nation Code -> flag-icons ISO-2 SVG mapping + FIS Broadcast Typography & Unit/Currency Formatters
import { audioHaptics } from './audioHaptics.js';

export const EUR_TO_CHF_RATE = 0.96;
export const KMH_TO_MPH = 0.621371;

export const FIS_TO_ISO2 = Object.freeze({
  AFG: 'af', ALB: 'al', ALG: 'dz', AND: 'ad', ANG: 'ao', ARG: 'ar', ARM: 'am',
  AUS: 'au', AUT: 'at', AZE: 'az', BAH: 'bs', BAR: 'bb', BEL: 'be', BER: 'bm',
  BIH: 'ba', BLR: 'by', BOL: 'bo', BRA: 'br', BUL: 'bg', CAN: 'ca', CAY: 'ky',
  CHI: 'cl', CHN: 'cn', COL: 'co', CRC: 'cr', CRO: 'hr', CUB: 'cu', CYP: 'cy',
  CZE: 'cz', DEN: 'dk', DMA: 'dm', DOM: 'do', ECU: 'ec', EGY: 'eg', ERI: 'er',
  ESA: 'sv', ESP: 'es', EST: 'ee', ETH: 'et', FIJ: 'fj', FIN: 'fi', FRA: 'fr',
  GBR: 'gb', GEO: 'ge', GER: 'de', GHA: 'gh', GRE: 'gr', GRN: 'gd', GUA: 'gt',
  GUY: 'gy', HAI: 'ht', HKG: 'hk', HON: 'hn', HUN: 'hu', INA: 'id', IND: 'in',
  IRI: 'ir', IRL: 'ie', ISL: 'is', ISR: 'il', ISV: 'vi', ITA: 'it', IVB: 'vg',
  JAM: 'jm', JOR: 'jo', JPN: 'jp', KAZ: 'kz', KEN: 'ken', KGZ: 'kg', KOR: 'kr',
  KOS: 'xk', KSA: 'sa', KUW: 'kw', LAT: 'lv', LBA: 'ly', LBN: 'lb', LIB: 'lb',
  LIE: 'li', LTU: 'lt', LUX: 'lu', MAD: 'mg', MAR: 'ma', MAS: 'my', MDA: 'md',
  MEX: 'mx', MGL: 'mn', MKD: 'mk', MLT: 'mt', MNE: 'me', MON: 'mc', MRI: 'mu',
  NED: 'nl', NEP: 'np', NGR: 'ng', NOR: 'no', NZL: 'nz', PAK: 'pk', PAN: 'pa',
  PAR: 'py', PER: 'pe', PHI: 'ph', PLE: 'ps', POL: 'pl', POR: 'pt', PRK: 'kp',
  PUR: 'pr', QAT: 'qa', ROU: 'ro', RSA: 'za', RUS: 'ru', SGP: 'sg', SIN: 'sg',
  SLO: 'si', SMR: 'sm', SRB: 'rs', SUI: 'ch', SVK: 'sk', SWE: 'se', SWZ: 'sz',
  TGA: 'to', THA: 'th', TJK: 'tj', TLS: 'tl', TOG: 'tg', TPE: 'tw', TTO: 'tt',
  TUN: 'tn', TUR: 'tr', UAE: 'ae', UGA: 'ug', UKR: 'ua', URU: 'uy', USA: 'us',
  UZB: 'uz', VEN: 've', VIE: 'vn', ZIM: 'zw', AIN: 'xx', FIS: 'xx',
});

export function fisToIso2(fisCode) {
  const code = String(fisCode || '').trim().toUpperCase();
  if (FIS_TO_ISO2[code]) return FIS_TO_ISO2[code] === 'ken' ? 'ke' : FIS_TO_ISO2[code];
  if (code.length === 2) return code.toLowerCase();
  return 'xx';
}

export function flagUrl(fisCode) {
  return `./assets/flags/${fisToIso2(fisCode)}.svg`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function flagImgHtml(fisCode, className = 'fis-flag') {
  const code = String(fisCode || 'FIS').toUpperCase();
  return `<img class="${className}" src="${flagUrl(code)}" alt="${escapeHtml(code)}" loading="eager" decoding="async" />`;
}

const SURNAME_PARTICLES = new Set([
  'VON', 'VAN', 'DE', 'DEL', 'DELLA', 'DI', 'DA', 'DER', 'DEN', 'LA', 'LE', 'ST.', 'SAN', 'SANTA', 'MC', 'MAC',
]);

export function splitAthleteName(fullName, firstName, lastName) {
  if (firstName || lastName) {
    return {
      first: String(firstName || '').trim(),
      last: String(lastName || '').trim().toUpperCase(),
    };
  }
  const raw = String(fullName || '').trim();
  if (!raw) return { first: '', last: 'UNKNOWN' };
  const parts = raw.split(/\s+/);
  if (parts.length === 1) return { first: '', last: parts[0].toUpperCase() };

  let splitIdx = parts.length - 1;
  while (splitIdx > 1 && parts[splitIdx - 1] === parts[splitIdx - 1].toUpperCase() && /[A-Z]/.test(parts[splitIdx - 1])) {
    splitIdx--;
  }
  if (splitIdx > 1 && SURNAME_PARTICLES.has(parts[splitIdx - 1].toUpperCase())) {
    splitIdx--;
  }
  return {
    first: parts.slice(0, splitIdx).join(' '),
    last: parts.slice(splitIdx).join(' ').toUpperCase(),
  };
}

export function formatAthleteNameHtml(athleteOrName, opts = {}) {
  const { compact = false } = opts;
  const obj = typeof athleteOrName === 'object' && athleteOrName !== null
    ? athleteOrName
    : { name: athleteOrName };
  const { first, last } = splitAthleteName(obj.name || obj.fullName, obj.firstName, obj.lastName);
  const firstDisplay = compact && first ? `${first[0]}.` : first;
  return `<span class="fis-name">${firstDisplay ? `<span class="fis-name-first">${escapeHtml(firstDisplay)}</span> ` : ''}<span class="fis-name-last">${escapeHtml(last)}</span></span>`;
}

export function formatClock(seconds, opts = {}) {
  const { showPlus = false } = opts;
  if (!Number.isFinite(seconds)) return '--.--';
  const sign = seconds < 0 ? '-' : (showPlus ? '+' : '');
  const abs = Math.abs(seconds);
  const mins = Math.floor(abs / 60);
  const secs = abs - mins * 60;
  if (mins > 0) {
    return `${sign}${mins}:${secs.toFixed(2).padStart(5, '0')}`;
  }
  return `${sign}${secs.toFixed(2)}`;
}

export function formatDelta(deltaSeconds) {
  if (!Number.isFinite(deltaSeconds)) return '--.--';
  const rounded = Math.round(deltaSeconds * 100) / 100;
  if (Object.is(rounded, -0) || rounded === 0) return '0.00';
  const sign = rounded > 0 ? '+' : '-';
  return `${sign}${Math.abs(rounded).toFixed(2)}`;
}

export function getActiveSpeedUnit(overrideUnit = null) {
  const u = overrideUnit || audioHaptics?.prefs?.speedUnit || 'kmh';
  return u === 'mph' ? 'mph' : 'kmh';
}

export function getSpeedUnitLabel(overrideUnit = null, { upper = false } = {}) {
  const isMph = getActiveSpeedUnit(overrideUnit) === 'mph';
  if (upper) return isMph ? 'MPH' : 'KM/H';
  return isMph ? 'mph' : 'km/h';
}

export function convertKmhToDisplay(kmh, overrideUnit = null) {
  if (!Number.isFinite(kmh)) return NaN;
  return getActiveSpeedUnit(overrideUnit) === 'mph' ? kmh * KMH_TO_MPH : kmh;
}

export function formatSpeed(mps, unit = null) {
  const resolved = getActiveSpeedUnit(unit);
  if (!Number.isFinite(mps)) return resolved === 'mph' ? '--.- mph' : '--.- km/h';
  if (resolved === 'mph') return `${(mps * 2.23694).toFixed(1)} mph`;
  return `${(mps * 3.6).toFixed(1)} km/h`;
}

export function formatSpeedKmh(kmh, { unit = null, decimals = 1, includeUnit = true } = {}) {
  const resolved = getActiveSpeedUnit(unit);
  const label = resolved === 'mph' ? 'mph' : 'km/h';
  if (!Number.isFinite(kmh)) return includeUnit ? `--.- ${label}` : '--.-';
  const val = resolved === 'mph' ? kmh * KMH_TO_MPH : kmh;
  return includeUnit ? `${val.toFixed(decimals)} ${label}` : val.toFixed(decimals);
}

export function formatSpeedDeltaKmh(deltaKmh, { unit = null, decimals = 1 } = {}) {
  if (!Number.isFinite(deltaKmh)) return '0.0';
  const val = getActiveSpeedUnit(unit) === 'mph' ? deltaKmh * KMH_TO_MPH : deltaKmh;
  const rounded = Math.round(val * 10 ** decimals) / (10 ** decimals);
  if (Object.is(rounded, -0) || rounded === 0) return (0).toFixed(decimals);
  return `${rounded > 0 ? '+' : '-'}${Math.abs(rounded).toFixed(decimals)}`;
}

export function getActiveCurrency(overrideCurrency = null) {
  const c = String(overrideCurrency || audioHaptics?.prefs?.currency || 'EUR').toUpperCase();
  return c === 'CHF' ? 'CHF' : 'EUR';
}

export function convertEurToDisplay(amountEur, overrideCurrency = null) {
  const n = Number(amountEur) || 0;
  return getActiveCurrency(overrideCurrency) === 'CHF'
    ? Math.round(n * EUR_TO_CHF_RATE)
    : Math.round(n);
}

export function formatMoney(amountEur, { signed = false, currency = null } = {}) {
  const curr = getActiveCurrency(currency);
  const val = convertEurToDisplay(amountEur, curr);
  const absStr = Math.abs(val).toLocaleString();
  const sign = val < 0 ? '-' : (signed && val > 0 ? '+' : '');
  if (curr === 'CHF') return `${sign}CHF ${absStr}`;
  return `${sign}€${absStr}`;
}

export function formatSignedMoney(amountEur, { currency = null } = {}) {
  return formatMoney(amountEur, { signed: true, currency });
}
