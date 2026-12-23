/**
 * Modular curated group overrides (loaded on top of MARQUEE_OVERRIDES).
 * Each group module exports { GROUP_OVERRIDES, GROUP_RETIRED? }.
 */
import * as g01 from './01-wc-m-dh.js';
import * as g02 from './02-wc-m-sg.js';
import * as g03 from './03-wc-m-gs.js';
import * as g04 from './04-wc-m-sl.js';
import * as g05 from './05-wc-w-dh.js';
import * as g06 from './06-wc-w-sg.js';
import * as g07 from './07-wc-w-gs.js';
import * as g08 from './08-wc-w-sl.js';

export const CURATED_GROUPS = [
  g01,
  g02,
  g03,
  g04,
  g05,
  g06,
  g07,
  g08,
];

export const CURATED_RETIRED = [];
