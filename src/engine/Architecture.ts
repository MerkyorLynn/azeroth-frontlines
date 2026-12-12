import * as T from 'three';
import { ARENAS, arenaKey } from '../data/arenas';
import { boardKey, loaded, observeArt } from '../data/sprites';
import { WIDTH, DEPTH, screenX, screenZ, type Point } from './geometry';
import { boardVertex, boardFragment, motesVertex, motesFragment } from './arenaShaders';
import type { CombatSim } from './CombatSim';

export class Architecture {
  private boardTex = new T.Texture();
  private time = { value: 0 };
  private uniforms = {
    uBoardTex: { value: this.boardTex },
    uTime: this.time,
    uBiomeMode: { value: 0 },
    uCalibrate: { value: 0 },
    uReady: { value: 0 },
    uLightPos: { value: Array.from({ length: 4 }, () => new T.Vector4(0, 0, 1, 0)) },
    uLightColor: { value: Array.from({ length: 4 }, () => new T.Color()) },
  };
  private biome = { uTime: this.time, uIndex: { value: 0 }, uScale: { value: 1 } };
  private light = 0;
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
      if (name === boardKey(sim.arena.id, sim.factions[0])) this.sync();
    });
    this.sync();
  }
  sync() {
    const arena = this.sim.arena,
      tex = this.boardTex,
      u = this.uniforms;
    const faction = this.sim.factions[0],
      key = boardKey(arena.id, faction),
      image = loaded.get(key);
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
  flash(pos: Point, color: string, size: number, intensity = 0.87) {
    const i = this.light++ % 4;
    this.uniforms.uLightPos.value[i].set(screenX(pos.x), 1 - screenZ(pos.z), WIDTH / size, intensity);
    this.uniforms.uLightColor.value[i].set(color);
  }
  animate(t: number, dt: number) {
    this.time.value = t;
    const decay = Math.exp(-dt * 5.6);
    for (const light of this.uniforms.uLightPos.value) light.w *= decay;
  }
  scale(value: number) {
    this.biome.uScale.value = value;
  }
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
