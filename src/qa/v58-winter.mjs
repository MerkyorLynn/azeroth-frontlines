import assert from 'node:assert/strict';
import { winterContract } from './v58-contract.mjs';

await winterContract();
console.log('PASS original winter contract');
const mutants = [
  { id: 'M1', file: 'Epoch.ts', from: '  3136: [', to: '  // 3136: [', expected: '3136 missing winter rig' },
  { id: 'M2', file: 'Epoch.ts', from: 'export function isWinterEquipped(id: number) {',
    to: `export function isWinterEquipped(id: number) {
      localStorage.setItem('azeroth.frontlines.v4', '{"origins":[]}');`,
    expected: 'v4 changed while reading equipment' },
  { id: 'M3', file: 'main.ts', from: '    root.innerHTML = hall(store);',
    to: `    if (!data.factionChosen) modal(winterGift(), 'winter-gift');
    root.innerHTML = hall(store);`, expected: 'fresh landing opened a modal' },
];
for (const m of mutants) {
  await assert.rejects(winterContract(m), e => e.code === 'ERR_ASSERTION' && e.message.startsWith(m.expected),
    m.id + ' survived or failed for an unrelated reason');
  console.log(m.id, 'KILLED', m.expected);
}
