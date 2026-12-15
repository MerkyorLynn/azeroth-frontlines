// This sheet is used while streaming the full atlas, including the Canvas path.
// The other six heroes continue to use their immutable original resource.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
const base = 'public/assets/sprites/roster-';
const decode = file => PNG.sync.read(execFileSync('dwebp',[file,'-quiet','-o','-'],{maxBuffer: 5_000_000}));
const sheet = new PNG({width:576, height:384});
for (const [id,row] of [[151,0],[253,1]]) {
  const keys=PNG.sync.read(readFileSync('tools/art/v33/'+id+'.png'));
  assert.deepEqual([keys.width,keys.height],[1536,384]);
  for (const [col,pose] of [0,4,10].entries())
    PNG.bitblt(keys,sheet,(pose%8)*192,(pose>>3)*192,192,192,col*192,row*192);
}
const output = base+'v34.webp';
if (!process.argv.includes('--verify')) {
  const webp = execFileSync('cwebp',['-quiet','-m','6','-lossless','-exact','-o','-','--','-'],
    {input:PNG.sync.write(sheet),maxBuffer:5_000_000});
  writeFileSync(output,webp);
}
const back = decode(output);
assert.equal(Buffer.compare(back.data,sheet.data),0,'stale or damaged fallback sheet');
console.log('PASS 2 fallback rows match key art');
