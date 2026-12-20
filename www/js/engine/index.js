export const ENGINE_INFO = Object.freeze({
  name: 'alpine-sim-engine',
  version: '0.0.1',
  eraSpan: '1990-2026',
  headless: true,
});

export function getEngineStatus() {
  return {
    ...ENGINE_INFO,
    ready: true,
    runtime: typeof process !== 'undefined' && process.versions?.node ? 'node' : 'browser',
  };
}
