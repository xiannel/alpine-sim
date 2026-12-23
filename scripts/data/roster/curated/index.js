/**
 * Modular curated group overrides (loaded on top of MARQUEE_OVERRIDES).
 * Each group module exports { GROUP_OVERRIDES, GROUP_RETIRED? }.
 */
import * as g01 from './01-wc-m-dh.js';
import * as g02 from './02-wc-m-sg.js';

export const CURATED_GROUPS = [
  g01,
  g02,
];

export const CURATED_RETIRED = [];
