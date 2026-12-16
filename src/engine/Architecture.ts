import * as T from 'three';
import { ARENAS, arenaKey } from '../data/arenas';
import { boardKey, BoardArt, observeArt } from '../data/sprites';
import { WIDTH, DEPTH, BRIDGE_X, screenX, screenZ, type Point } from './geometry';
import { boardVertex, boardFragment, motesVertex, motesFragment } from './arenaShaders';
import type { CombatSim } from './CombatSim';

export class Architecture {
  private readonly boardArt = new BoardArt();
  private boardTex = new T.Texture();
  private time = { value: 0 };
  private motion = matchMedia('(prefers-reduced-motion:no-preference)');
  private uniforms = {
    uBoardTex: { value: this.boardTex },
    uTime: this.time,
    uPressure: { value: 0 },
    uBiomeMode: { value: 0 },
    uCalibrate: { value: 0 },
    uReady: { value: 0 },
    uWake: { value: Array.from({ length: 8 }, () => new T.Vector4(0, 0, 0, 0)) },
    uWakeTint: { value: Array.from({ length: 8 }, () => new T.Color()) },
    uLightPos: { value: Array.from({ length: 4 }, () => new T.Vector4(0, 0, 1, 0)) },
    uLightColor: { value: Array.from({ length: 4 }, () => new T.Color()) },
  };
  private biome = { uTime: this.time, uIndex: { value: 0 }, uScale: { value: 1 } };
  private light = 0;
  private ripples = 0;
  private readonly lastLane = [-Infinity, -Infinity];
  private lastVolley = -Infinity;
  private readonly bridgeLight = { x: 0, z: 0 };
  private crossings = 0;
  private volleys = 0;
  private stop: () => void;
  private current = '';
  private board = new T.Mesh(
    new T.PlaneGeometry(WIDTH, DEPTH),
    new T.ShaderMaterial({ uniforms: this.uniforms, vertexShader: boardVertex, fragmentShader: boardFragment }),
  );
  private motes = new T.Points(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      uniforms: this.biome,
      vertexShader: motesVertex,
      fragmentShader: motesFragment,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    }),
  );
  constructor(
    scene: T.Scene,
    private sim: CombatSim,
  ) {
    this.boardTex.colorSpace = T.SRGBColorSpace;
    this.boardTex.minFilter = T.LinearMipmapLinearFilter;
    this.board.rotation.x = -Math.PI / 2;
    this.board.name = 'Arena board';
    this.motes.name = 'Biome particles';
    // Static seeds only. Every animated attribute is computed by the GPU.
    const seeds = new Float32Array(160 * 3);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    this.motes.geometry.setAttribute('position', new T.BufferAttribute(seeds, 3));
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 12;
    scene.add(this.board, this.motes);
    this.stop = observeArt((name) => {
      if (name === boardKey(sim.arena.id, sim.bannerFaction(0)) ||
        (sim.opts.pvp && sim.factions[0] === sim.factions[1] && name.startsWith('map-'))) this.sync();
    });
    this.sync();
  }
  sync() {
    const arena = this.sim.arena,
      tex = this.boardTex,
      u = this.uniforms;
    const faction = this.sim.bannerFaction(0),
      key = boardKey(arena.id, faction),
      image = this.boardArt.image(key, faction, this.sim.bannerFaction(1));
    const first = key === arenaKey('durotar_elwynn', faction);
    u.uCalibrate.value = Number(first || key === arenaKey('blackrock'));
    u.uBiomeMode.value = arena.mode;
    this.biome.uIndex.value = ARENAS.indexOf(arena);
    u.uReady.value = Number(!!image);
    this.current = image ? key : '';
    if (image && image !== tex.image) {
      tex.image = image;
      tex.needsUpdate = true;
    }
  }
  ripple(x: number, z: number, color: number, strength: number) {
    if (!this.motion.matches || Math.abs(z) > 3.2) return;
    // Keep four general wakes separate from the four principal pier waves.
    const i = this.ripples++ % 4;
    this.uniforms.uWake.value[i].set(screenX(x), 1 - screenZ(z), 0, strength);
    this.uniforms.uWakeTint.value[i].setHex(color);
  }
  impact(kind: 'heavy' | 'arrow', source: Point) {
    const now = this.sim.elapsed;
    if (!this.motion.matches) return false;
    const volley = kind === 'arrow';
    if (volley) {
      if (now - this.lastVolley < .36) return false;
      this.lastVolley = now;
      this.volleys++;
    } else {
      const lane = source.x < 0 ? 0 : 1;
      if (now - this.lastVolley < 1.24 || now - this.lastLane[lane] < .88) return false;
      this.crossings++;
    }
    const mode = this.uniforms.uBiomeMode.value;
    const tint = mode === 1 ? 0xff913b : mode === 2 ? 0xc1d6ff : 0x95f6ff;
    for (let lane = 0; lane < 2; lane++) {
      if (!volley && (lane === 0) !== (source.x < 0)) continue;
      this.lastLane[lane] = now;
      const x = (lane ? 1 : -1) * BRIDGE_X;
      const z = Math.sign(source.z) * .82;
      for (let side = 0; side < 2; side++) {
        const i = 4 + lane * 2 + side;
        this.uniforms.uWake.value[i].set(screenX(x + (side ? 1.47 : -1.47)), 1-screenZ(z), 0, volley ? 3 : 2);
        this.uniforms.uWakeTint.value[i].setHex(tint);
      }
      this.bridgeLight.x = x;
      this.bridgeLight.z = z;
      this.flash(this.bridgeLight, volley ? '#ffbb48' : mode === 1 ? '#ff913b' : '#74dfff', volley ? 5.6 : 3.7, volley ? .94 : .44);
    }
    return true;
  }
  flash(pos: Point, color: string, size: number, intensity = 0.87) {
    const i = this.light++ % 4;
    this.uniforms.uLightPos.value[i].set(screenX(pos.x), 1 - screenZ(pos.z), WIDTH / size, intensity);
    this.uniforms.uLightColor.value[i].set(color);
  }
  animate(dt: number) {
    const phase = this.motion.matches ? (this.sim.overtime ? 2 : this.sim.elapsed >= this.sim.doubleAt ? 1 : 0) : 0;
    const pressure = this.uniforms.uPressure;
    pressure.value += (phase - pressure.value) * (1 - Math.exp(-dt * 2.6));
    this.time.value += dt * (1 + pressure.value * 0.27);
    for (const wave of this.uniforms.uWake.value) if (wave.w > 0 && (wave.z += dt * (wave.w > 1.5 ? .72 : 1.24)) >= 1) wave.w = 0;
    const decay = Math.exp(-dt * 5.6);
    for (const light of this.uniforms.uLightPos.value) light.w *= decay;
  }
  scale(value: number) {
    this.biome.uScale.value = value;
  }
  get textureReady() { return !!this.current; }
  snapshot() {
    const { image, repeat, offset } = this.boardTex;
    return {
      id: this.sim.arena.id,
      texture: this.current,
      uBiomeMode: this.uniforms.uBiomeMode.value,
      uTime: this.time.value,
      repeatY: repeat.y,
      offsetY: offset.y,
      biomeIndex: this.biome.uIndex.value,
      dimensions: image ? [image.naturalWidth, image.naturalHeight] : [],
      particles: this.motes.geometry.attributes.position.count,
      lights: this.uniforms.uLightPos.value.map((v) => v.w),
      impulses: this.light,
      ripples: this.ripples,
      crossings: this.crossings, volleys: this.volleys,
      pierWaves: this.uniforms.uWake.value.slice(4).map(w => w.w),
      pressure: this.uniforms.uPressure.value,
      shader: this.board.material.type,
    };
  }
  dispose() {
    this.stop();
    this.boardTex.dispose();
    this.board.geometry.dispose();
    this.board.material.dispose();
    this.motes.geometry.dispose();
    this.motes.material.dispose();
  }
}
