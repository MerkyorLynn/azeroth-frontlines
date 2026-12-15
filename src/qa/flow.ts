// Offscreen checks use the production troop renderer. No battle, camera motion,
// shadows, particles or changing background may conceal a frozen sprite.
import * as T from 'three';
import { Actor } from '../engine/CombatSim';
import { motionSample, artId, spiritId, airbornePose, paintingKey, battleImage, velocityFor, wingPhase } from '../engine/motion';
import { Troops } from '../engine/Troops';
import { isPost, UNITS } from '../data/units';

const side = 96,
  width = 10 * side;
const camera = new T.OrthographicCamera(0, 10, 1, 0, 0.1, 10);
camera.position.z = 2;
const renderer = new T.WebGLRenderer({ alpha: true, antialias: false });
renderer.setSize(width, side, false);
document.body.appendChild(renderer.domElement);
const gl = renderer.getContext(),
  scene = new T.Scene(),
  pose = new T.Object3D();
async function measure(group: number) {
  const origins = group === 11 ? [136, 144, 145, 244] : [];
  const companions = group === 12;
  const entries = companions
    ? [UNITS[207], UNITS[101], UNITS[151], UNITS[151]]
    : origins.length
      ? origins.map((id) => UNITS[id])
      : Object.values(UNITS).slice(10 * group, 10 * group + 10);
  const ids = companions ? [901, 902, 903, 904] : entries.map((u) => u.id);
  const crowd = new Troops(scene, ids, new Set(ids), origins);
  const actors = entries.map((u, i) => {
    const a = new Actor(0, 0, 0, 'unit');
    a.unit = u;
    if (companions) {
      a.summonName = ['水元素','亡灵军团','烈焰凤凰','浴火金卵'][i];
      if (i === 3) a.hatchAt = 3;
      if (artId(a) !== ids[i]) throw Error('Wrong companion artwork ' + ids[i]);
    }
    a.age = 1;
    a.post = isPost(u.id);
    a.moving = !a.fixed;
    return { a, hz: a.fixed ? .62 : wingPhase(a) / (2 * Math.PI), still: 0, keys: new Set<number>(), max: 0, discreteMax: 0, mean: 0 };
  });
  try {
    await Promise.all(
      ids.map(async (id) => {
        const key = paintingKey(id, origins);
        await Promise.all([battleImage(id, key), velocityFor(id, false, key)]);
      }),
    );
    await Promise.all(
      [...new Set(ids.map(spiritId).filter(Boolean))].flatMap((id) => [battleImage(id), velocityFor(id)]),
    );
    const prev = new Uint8Array(width * side * 4),
      key = prev.slice(),
      next = prev.slice();
    for (let n = -48; n <= 64; n++) {
      crowd.begin();
      actors.forEach(({ a, hz }, i) => {
        const phase = Math.max(n, 0) / 64;
        a.stride = phase * 4;
        a.age = airbornePose(a) || a.fixed ? (1 + phase) / hz : 1;
        pose.position.set(i + 0.5, 0.5, 0);
        if (motionSample(a) >= 16) throw Error('Gait escaped into attack ' + artId(a));
        crowd.append(a, pose, 1);
      });
      crowd.flush();
      renderer.render(scene, camera);
      if (n < 0) continue;
      if (crowd.info.batched !== ids.length || crowd.info.interpolated !== crowd.info.requested)
        throw Error(JSON.stringify(crowd.info));
      gl.readPixels(0, 0, width, side, gl.RGBA, gl.UNSIGNED_BYTE, next);
      for (const [i, row] of actors.entries()) {
        let diff = 0,
          aligned = 0,
          opaque = 0,
          hash = 2166136261;
        for (let y = 0; y < side; y++) {
          const left = (y * width + i * side) * 4;
          for (let k = left; k < left + side * 4; k++) {
            const v = next[k];
            hash = Math.imul(hash ^ v, 16777619);
            diff += Math.abs(v - prev[k]);
            if (n % 4 === 0) aligned += Math.abs(v - key[k]);
            if (k % 4 === 3 && v > 50) opaque++;
          }
        }
        if (opaque < 300) throw Error('Blank unit ' + row.a.unit!.id + ' at ' + n);
        if (n) {
          if (diff === 0) row.still++;
          row.mean += diff / 64;
          row.max = Math.max(diff, row.max);
          row.discreteMax = Math.max(aligned, row.discreteMax);
        }
        if (n < 64) row.keys.add(hash);
        else if (hash !== row.keys.values().next().value) throw Error('Visible loop seam ' + artId(row.a));
      }
      prev.set(next);
      if (n % 4 === 0) key.set(next);
    }
    return actors.map((row) => ({
      id: artId(row.a),
      unique: row.keys.size,
      still: row.still,
      max: row.max,
      discreteMax: row.discreteMax,
      ratio: row.max / row.discreteMax,
      mean: row.mean,
    }));
  } finally {
    scene.clear();
    crowd.dispose();
  }
}
Object.assign(window, { measure });
