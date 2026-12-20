import { getEngineStatus } from '../www/js/engine/index.js';

const status = getEngineStatus();
console.log('Headless Engine Check:', status);

if (!status.ready || status.runtime !== 'node') {
  console.error('FAIL: Unexpected engine status');
  process.exit(1);
}

console.log('PASS: www/js/engine/ runs cleanly in Node.js (Termux).');
