import assert from 'node:assert/strict';
import { blinkContract } from './v57-contract.mjs';

await blinkContract();
console.log('PASS V57 original blink contract');
const mutants = [
  { id: 'M1', file: 'Epoch.ts', from: '493/1024, 194/1280, 530/1024, 207/1280',
    to: '0.52187, 0.125, 0.56458, 0.12333', expected: '2136 eye bounds' },
  { id: 'M2', file: 'ArtRenderer.ts', from: 'vec3 closed=skin*',
    to: 'vec3 closed=vec3(.13,.061,.045)+skin*', expected: 'hardcoded brown lid' },
  { id: 'M3', file: 'ArtRenderer.ts', from: 'tilt, ratioR,',
    to: 'tilt: 0, ratioR: 1.0,', expected: '136 profile tilt and foreshortening' },
];
for (const m of mutants) {
  await assert.rejects(blinkContract(m),
    e => e.code === 'ERR_ASSERTION' && e.message.startsWith(m.expected),
    m.id + ' survived or failed for an unrelated reason');
  console.log(m.id, 'KILLED', m.expected);
}
