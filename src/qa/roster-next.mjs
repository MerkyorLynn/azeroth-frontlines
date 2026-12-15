// Verify every production image, texture and flow stream.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { build } from 'esbuild';

const code = (await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { UNITS, ROSTER, FIRST_BATTLE_DECK } from './src/data/units';
    export { BONDS } from './src/data/bonds';
    export { layoutFor, motionVersion } from './src/data/motionLayout';
    export { VECTOR_SIZE, TILE } from './src/engine/motion';
  ` },
  platform: 'node', format: 'esm', bundle: true, write: false,
})).outputFiles[0].text;
const api = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const { UNITS, BONDS, layoutFor, motionVersion, VECTOR_SIZE, TILE } = api;
const current=Object.values(UNITS);
const root='public/assets/';
const atlas=JSON.parse(readFileSync(root+'motion/v24/atlas.json','utf8'));
assert.equal(current.length,108);
assert.equal(Object.keys(BONDS).length,10);
for(const id of [151,152,153,154,251,252,253,254]){
  const c=UNITS[id];assert.equal(c.kit,'v33_'+id);
  const face=c.rarity===5?id+'-card':id;
  assert.deepEqual(dimensions(readFileSync(root+'ui/retina/'+face+'.webp')),[384,384]);
  if(c.rarity>=4)assert.deepEqual(dimensions(readFileSync(root+'ui/portraits/'+id+'.webp')),[1024,1536]);
  if(c.rarity===5)assert.deepEqual(dimensions(readFileSync(root+'ui/ultimates/'+id+'.webp')),[1024,1536]);
}
assert.deepEqual(dimensions(readFileSync(root+'sprites/roster-v33.webp')),[576,1536]);
assert.deepEqual(dimensions(readFileSync(root+'sprites/roster-v34.webp')),[576,384]);
assert.deepEqual(dimensions(readFileSync(root+'sprites/roster-v35.webp')),[576,192]);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function dimensions(data) {
  assert.equal(data.toString('ascii',0,4),'RIFF');
  assert.equal(data.readUInt32LE(4)+8,data.length);
  assert.equal(data.toString('ascii',8,12),'WEBP');
  switch(data.toString('ascii',12,16)) {
    case 'VP8X':return [data.readUIntLE(24,3)+1,data.readUIntLE(27,3)+1];
    case 'VP8 ':return [data.readUInt16LE(26)&16383,data.readUInt16LE(28)&16383];
    case 'VP8L':return [(data.readUInt32LE(21)&16383)+1,((data.readUInt32LE(21)>>>14)&16383)+1];
    default:throw Error('Invalid WebP header');
  }
}
function verifyMotion(key, rarity) {
  const entry = atlas[key], layout = layoutFor(rarity);
  assert(entry,'Missing atlas key '+key);
  assert.equal(entry.version,motionVersion(key));
  assert.equal(entry.version==='v35',key===119);
  assert.equal(entry.version==='v34', key===151 || key===253);
  assert.deepEqual([entry.frames, entry.rows, entry.layers],[layout.count,layout.count/8,layout.count/16]);
  assert.equal(entry.grid,digest(JSON.stringify(layout.next)));
  const base = root+'motion/'+entry.version+'/'+key;
  let low;
  for (const study of [false,true]) {
    const file = base+(study?'.study':'');
    const image = readFileSync(file+'.webp'), vectors = readFileSync(file+'.bin');
    assert.equal(digest(image),study?entry.studyArt:entry.art,file);
    assert.equal(digest(vectors),study?entry.study:entry.vectors,file);
    const side = study ? 192 : TILE;
    assert.deepEqual(dimensions(image),[8*side,side*entry.rows],file);
    const flow = gunzipSync(vectors,{maxOutputLength:VECTOR_SIZE*layout.count});
    assert.equal(flow.length,VECTOR_SIZE*layout.count);
    if (study) assert(flow.equals(low),file);
    else {
      low=flow;
      assert.equal(entry.battleBytes,image.length+vectors.length);
      for (const [frame,next] of layout.next.entries()) {
        if (next>frame) continue;
        const span=flow.subarray(frame*VECTOR_SIZE,(frame+1)*VECTOR_SIZE);
        assert.equal(span.some(v=>v!==128),next<frame,file+' seam '+frame);
      }
    }
  }
  return layout.count;
}
const expected = new Map(current.map(c=>[c.id,c.rarity]));
for(const id of [136,144,145,244]) expected.set(id+1000,5);
for(const id of [901,902,903,904])expected.set(id,1);
assert.deepEqual(new Set(Object.keys(atlas).map(Number)),new Set(expected.keys()));
let checked=0;
for(const [key,rarity] of expected)checked+=verifyMotion(key,rarity);
assert.equal(checked,5728);
console.log('PASS',current.length,'units',expected.size,'sheets',checked,'frames');
