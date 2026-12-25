import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

// Independent landmarks on the decoded WebPs. Pixel tests must not follow
// a bad production uniform to an eyebrow or to empty space.
export const pupils = {
  136: [[556, 202], [625, 229]], 1136: [[554, 198], [624, 226]], 2136: [[493, 194], [530, 207]],
  244: [[396, 274], [493, 245]], 1244: [[396, 273], [493, 244]], 1144: [[539, 231]],
  151: [[470, 214], [548, 214]], 152: [[565, 173], [631, 185]], 153: [[515, 212], [597, 220]],
  251: [[478, 249], [576, 233]], 252: [[502, 204], [570, 198]], 253: [[487, 227], [537, 232]],
  2151: [[453, 305], [526, 304]], 2251: [[458, 382], [529, 373]],
};
const openings = {
  136: [[542, 194, 570, 210], [619, 223, 633, 236]],
  1136: [[541, 192, 569, 206], [618, 221, 632, 233]],
  2136: [[485, 190, 501, 199], [527, 204, 534, 211]],
};

// Expose the actual private shader and the calculation used by createStage.
// No application code or generated bundle is written during mutation testing.
async function fixture(mutant) {
  let edits = 0;
  const { outputFiles } = await build({
    stdin: { resolveDir: process.cwd(), contents: [
      "export {rig} from './src/ui/Epoch';",
      "export {eyeFrame,frag} from './src/ui/ArtRenderer';",
    ].join('\n') },
    bundle: true, write: false, platform: 'node', format: 'esm',
    plugins: [{ name: 'blink-fixture', setup(api) {
      api.onLoad({ filter: /\/ui\/(Epoch|ArtRenderer)\.ts$/ }, ({ path }) => {
        let contents = readFileSync(path, 'utf8');
        if (mutant && path.endsWith('/' + mutant.file)) {
          assert.equal(contents.split(mutant.from).length, 2, mutant.id + ' expected one mutation site');
          contents = contents.replace(mutant.from, mutant.to);
          edits++;
        }
        if (path.endsWith('/ArtRenderer.ts')) contents += '\nexport { eyeFrame, frag };';
        return { contents, loader: 'ts' };
      });
    } }],
  });
  assert.equal(edits, mutant ? 1 : 0);
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}

export async function blinkContract(mutant) {
  const { rig, eyeFrame, frag } = await fixture(mutant);
  const enabled = Object.keys(rig).filter(k => Number(k) < 3000 && rig[k][0] && k !== '144');
  assert.deepEqual(enabled, Object.keys(pupils), '14 painted blink rigs');
  for (const k of enabled) {
    const a = rig[k], h = k === '2136' ? 1280 : 1536;
    const eye = eyeFrame(a, h / 1024);
    for (const [i, [px, py]] of pupils[k].entries()) {
      const x = a[2*i] * 1024, y = a[2*i+1] * h;
      assert(x > 0 && x < 1024 && y > 0 && y < h, k + ' invalid UV');
      if (openings[k]) {
        const [l, t, r, b] = openings[k][i];
        assert(x > l && x < r && y > t && y < b, k + ' eye bounds ' + i);
      }
      assert(Math.hypot(x-px, y-py) < 2, k + ' pupil drift ' + i);
    }
    if (k === '1144') assert.deepEqual(a.slice(2, 4), [0, 0]);
    assert([a[7] ?? 1, eye.width, eye.height].every(n => Number.isFinite(n) && n > 0), k + ' scale');
    assert(eye.ratioR > 0 && eye.ratioR <= 1 && eye.skinX.every(Number.isFinite), k + ' width or sample');
    const roll = eye.tilt * 180 / Math.PI;
    if (openings[k]) {
      assert(roll > 15 && roll < 26 && eye.ratioR < .75, k + ' profile tilt and foreshortening');
      assert(Math.abs(eye.ratioR - (k === '2136' ? .42 : .55)) < .025);
    }
    const [[x,y], second] = pupils[k];
    const expected = second ? Math.atan2(second[1]-y, second[0]-x) * 180 / Math.PI : -5;
    assert(Math.abs(roll - expected) < 1, k + ' source-space roll');
    assert(2 * Math.PI * eye.width * eye.height * 1.12 * 1024 / h < .01, k + ' sample budget');
  }

  const shader = frag.replace(/\s+/g, '');
  assert.doesNotMatch(shader, /vec3\(0?\.130*,0?\.0610*,0?\.0450*\)/, 'hardcoded brown lid');
  assert.match(shader, /dot\(delta,eyeBasis\).*dot\(delta,down\)/);
  assert.match(shader, /eyes\.zw,eyeRatio\.y/);
  assert.match(shader, /drop=mix\(-[^;]+,lid\)[^;]*;floatedge=d\.y-drop;/, 'descending lid');
  assert.match(shader, /curtain=1\.-smoothstep\([^;]*edge\);floatlash=.*abs\(edge\)/, 'moving lash');
  const taps = [...shader.matchAll(/texture(?:Lod|2D)\(paper,base[+-]stepV/g)];
  assert.equal(taps.length, 2, 'sample above and below the aperture');
  const guard = shader.indexOf('if(r2>=1.12)returnrgb;');
  assert(guard >= 0 && guard < taps[0].index && shader.includes('skin=mix(upper,cheek,'), 'bounded paper skin');
}
