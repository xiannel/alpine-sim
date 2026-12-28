// Searchable 95+ FIS Nation Catalog wired to bundled 4:3 SVG flags & federations.js

import { flagUrl, FIS_TO_ISO2 } from './fisFormat.js';
import { getFederationTier, getFederationSpec } from '../engine/career/federations.js';

const RAW_NATIONS = [
  // Powerhouse (6)
  ['AUT', 'Austria', 'Alps'],
  ['SUI', 'Switzerland', 'Alps'],
  ['ITA', 'Italy', 'Alps'],
  ['FRA', 'France', 'Alps'],
  ['NOR', 'Norway', 'Nordic'],
  ['USA', 'United States', 'North America'],
  // Established (12)
  ['GER', 'Germany', 'Alps'],
  ['CAN', 'Canada', 'North America'],
  ['SWE', 'Sweden', 'Nordic'],
  ['SLO', 'Slovenia', 'Alps'],
  ['CRO', 'Croatia', 'Central Europe'],
  ['JPN', 'Japan', 'East Asia'],
  ['FIN', 'Finland', 'Nordic'],
  ['CZE', 'Czechia', 'Central Europe'],
  ['GBR', 'Great Britain', 'Europe'],
  ['NZL', 'New Zealand', 'Oceania'],
  ['POL', 'Poland', 'Central Europe'],
  ['SVK', 'Slovakia', 'Central Europe'],
  // Active Alpine & Emerging FIS Nations (78+)
  ['ALB', 'Albania', 'Balkans'],
  ['AND', 'Andorra', 'Pyrenees'],
  ['ARG', 'Argentina', 'South America'],
  ['ARM', 'Armenia', 'Caucasus'],
  ['AUS', 'Australia', 'Oceania'],
  ['AZE', 'Azerbaijan', 'Caucasus'],
  ['BEL', 'Belgium', 'Europe'],
  ['BIH', 'Bosnia & Herzegovina', 'Balkans'],
  ['BOL', 'Bolivia', 'South America'],
  ['BRA', 'Brazil', 'South America'],
  ['BUL', 'Bulgaria', 'Balkans'],
  ['CHI', 'Chile', 'South America'],
  ['CHN', 'China', 'East Asia'],
  ['COL', 'Colombia', 'South America'],
  ['CYP', 'Cyprus', 'Mediterranean'],
  ['DEN', 'Denmark', 'Nordic'],
  ['ECU', 'Ecuador', 'South America'],
  ['ESP', 'Spain', 'Pyrenees'],
  ['EST', 'Estonia', 'Baltics'],
  ['GEO', 'Georgia', 'Caucasus'],
  ['GHA', 'Ghana', 'Africa'],
  ['GRE', 'Greece', 'Balkans'],
  ['GUA', 'Guatemala', 'Americas'],
  ['HAI', 'Haiti', 'Americas'],
  ['HKG', 'Hong Kong', 'East Asia'],
  ['HUN', 'Hungary', 'Central Europe'],
  ['IND', 'India', 'Asia'],
  ['IRI', 'Iran', 'West Asia'],
  ['IRL', 'Ireland', 'Europe'],
  ['ISL', 'Iceland', 'Nordic'],
  ['ISR', 'Israel', 'Mediterranean'],
  ['JAM', 'Jamaica', 'Americas'],
  ['KAZ', 'Kazakhstan', 'Central Asia'],
  ['KEN', 'Kenya', 'Africa'],
  ['KGZ', 'Kyrgyzstan', 'Central Asia'],
  ['KOR', 'South Korea', 'East Asia'],
  ['KOS', 'Kosovo', 'Balkans'],
  ['KSA', 'Saudi Arabia', 'West Asia'],
  ['LAT', 'Latvia', 'Baltics'],
  ['LBN', 'Lebanon', 'West Asia'],
  ['LIE', 'Liechtenstein', 'Alps'],
  ['LTU', 'Lithuania', 'Baltics'],
  ['LUX', 'Luxembourg', 'Europe'],
  ['MAD', 'Madagascar', 'Africa'],
  ['MAR', 'Morocco', 'Africa'],
  ['MAS', 'Malaysia', 'Southeast Asia'],
  ['MDA', 'Moldova', 'Europe'],
  ['MEX', 'Mexico', 'North America'],
  ['MGL', 'Mongolia', 'East Asia'],
  ['MKD', 'North Macedonia', 'Balkans'],
  ['MLT', 'Malta', 'Mediterranean'],
  ['MNE', 'Montenegro', 'Balkans'],
  ['MON', 'Monaco', 'Alps'],
  ['NED', 'Netherlands', 'Europe'],
  ['NEP', 'Nepal', 'Asia'],
  ['NGR', 'Nigeria', 'Africa'],
  ['PAK', 'Pakistan', 'Asia'],
  ['PER', 'Peru', 'South America'],
  ['PHI', 'Philippines', 'Southeast Asia'],
  ['POR', 'Portugal', 'Europe'],
  ['PUR', 'Puerto Rico', 'Americas'],
  ['ROU', 'Romania', 'Central Europe'],
  ['RSA', 'South Africa', 'Africa'],
  ['SGP', 'Singapore', 'Southeast Asia'],
  ['SMR', 'San Marino', 'Europe'],
  ['SRB', 'Serbia', 'Balkans'],
  ['THA', 'Thailand', 'Southeast Asia'],
  ['TJK', 'Tajikistan', 'Central Asia'],
  ['TLS', 'Timor-Leste', 'Southeast Asia'],
  ['TPE', 'Chinese Taipei', 'East Asia'],
  ['TTO', 'Trinidad & Tobago', 'Americas'],
  ['TUR', 'Turkey', 'West Asia'],
  ['UAE', 'United Arab Emirates', 'West Asia'],
  ['UKR', 'Ukraine', 'Europe'],
  ['URU', 'Uruguay', 'South America'],
  ['UZB', 'Uzbekistan', 'Central Asia'],
  ['VEN', 'Venezuela', 'South America'],
];

const TIER_SHORT = {
  powerhouse: 'Powerhouse',
  established: 'Established',
  small_emerging: 'Emerging',
};

export const NATION_CATALOG = Object.freeze(
  RAW_NATIONS.map(([code, name, region]) => {
    const tierId = getFederationTier(code);
    const spec = getFederationSpec(code);
    return Object.freeze({
      code,
      name,
      region,
      tierId,
      tierShort: TIER_SHORT[tierId] || 'Emerging',
      tierLabel: spec.label,
      squadCaps: spec.squadCaps,
      monthlyStipendsEur: spec.monthlyStipendsEur,
      wcProvenRequiredForGrant: spec.wcProvenRequiredForGrant,
      flagUrl: flagUrl(code),
      searchKey: `${code} ${name} ${region} ${spec.label}`.toLowerCase(),
    });
  })
);

const NATION_BY_CODE = new Map(NATION_CATALOG.map((n) => [n.code, n]));

export function getNationInfo(fisCode) {
  const code = String(fisCode || 'AUT').trim().toUpperCase();
  if (NATION_BY_CODE.has(code)) return NATION_BY_CODE.get(code);
  const tierId = getFederationTier(code);
  const spec = getFederationSpec(code);
  return {
    code: FIS_TO_ISO2[code] ? code : 'FIS',
    name: code,
    region: 'FIS',
    tierId,
    tierShort: TIER_SHORT[tierId] || 'Emerging',
    tierLabel: spec.label,
    squadCaps: spec.squadCaps,
    monthlyStipendsEur: spec.monthlyStipendsEur,
    wcProvenRequiredForGrant: spec.wcProvenRequiredForGrant,
    flagUrl: flagUrl(code),
    searchKey: code.toLowerCase(),
  };
}

export function searchNations(query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return NATION_CATALOG;
  return NATION_CATALOG.filter((n) => n.searchKey.includes(q));
}

export function describeNationQuota(fisCode) {
  const info = getNationInfo(fisCode);
  const caps = info.squadCaps;
  if (info.tierId === 'powerhouse') {
    return {
      wcNote: '1 Basic + up to 8 WCSL Top-60 spots (deep national competition)',
      squadNote: `Squad caps: A-${caps.A} / B-${caps.B} / C-${caps.C} · Stipend up to €${info.monthlyStipendsEur.national_a_team.toLocaleString()}/mo`,
    };
  }
  if (info.tierId === 'established') {
    return {
      wcNote: '1 Basic + up to 8 WCSL Top-60 spots (moderate national competition)',
      squadNote: `Squad caps: A-${caps.A} / B-${caps.B} / C-${caps.C} · Stipend up to €${info.monthlyStipendsEur.national_a_team.toLocaleString()}/mo`,
    };
  }
  return {
    wcNote: 'Wide-open Basic WC Quota once FIS point gate met (Tech ≤140 / Speed ≤80)',
    squadNote: `Squad caps: A-${caps.A} / B-${caps.B} / C-${caps.C} · Grant unlocks once WC/WSC-proven`,
  };
}
