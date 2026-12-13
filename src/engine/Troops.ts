import { packedSample, keys } from '../data/motionLayout';
import * as T from 'three';
import {
  artId, paintingKey, strokeTime,
  spiritId,
  GPU_W,
  TILE,
  sheetRows,
  motionSample,
  battleImage,
  velocityFor,
  VECTOR_SIZE,
  FLOW_SIDE,
} from './motion';
import type { Actor } from './CombatSim';

export function motionMaterial(atlas: T.DataArrayTexture, vectors: T.DataArrayTexture, compact = false) {
  return new T.ShaderMaterial({
    uniforms: { frames: { value: atlas }, vectors: { value: vectors } },
    vertexShader: `
        attribute vec4 frame;
        varying vec2 point;
        varying vec4 pose;
        void main() {
          point=vec2(uv.x,1.-uv.y);
          pose=frame;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
        }`,
    fragmentShader: `
        uniform highp sampler2DArray frames;
        uniform highp sampler2DArray vectors;
        varying vec2 point;
        varying vec4 pose;
        vec4 paint(float tile,vec2 uv){
          float edge=float(textureSize(frames,0).x)/8.;
          float rows=float(textureSize(frames,0).y)/edge;
          float row=pose.x+floor(tile/8.);
          vec2 start=vec2(mod(tile,8.),mod(row,rows));
          vec2 local=(.5+clamp(uv,0.,1.)*(edge-1.))/edge;
          return texture(frames,vec3((start+local)/vec2(8.,rows),floor(row/rows)));
        }
        void main() {
          bool brush=pose.y>=128.;
          float cell=floor(pose.y)-(brush?128.:0.);
          float k=fract(pose.y);
          vec4 px;
          if(k<.001){
            px=paint(cell,point);
          }else{
            float following=brush?(cell==7.||cell==15.?0.:cell+1.):cell==15.?0.:(cell==${compact ? keys.indexOf(38) : 39}.?${compact ? keys.indexOf(32) : 32}.:cell+1.);
            vec2 dims=vec2(textureSize(vectors,0).xy);
            float offset=17.*(pose.x*8.+cell);
            vec2 probe=(vec2(.5,.5+mod(offset,dims.y))+16.*point)/dims;
            vec4 flow=(texture(vectors,vec3(probe,floor(offset/dims.y)))*255.-128.)/768.;
            vec4 a=paint(cell,point-k*flow.xy);
            vec4 b=paint(following,point-(1.-k)*flow.zw);
            // Keep the outline coherent on disocclusion, even when an arm
            // crosses the face. Work in linear color with coverage weights.
            float unmatched=smoothstep(.13,.9,abs(a.a-b.a)+.5*length(a.rgb-b.rgb));
            float blend=mix(k,smoothstep(.18,.82,k),unmatched);
            float alpha=mix(a.a,b.a,blend);
            px=vec4(mix(a.rgb*a.a,b.rgb*b.a,blend)/max(.001,alpha),alpha);
          }
          vec3 ink=mix(px.rgb,vec3(1.,.85,.65),max(0.,pose.z));
          if(pose.z<0.) {
            float t=-pose.z;
            float grain=fract(sin(dot(floor(point*47.),vec2(11.13,43.41)))*702.3);
            float edge=point.y-(1.17*t-.14+.19*grain);
            float spark=1.-smoothstep(.0,.11,abs(edge));
            ink=mix(ink,vec3(1.,.63,.21),spark);
            px.a*=smoothstep(-.04,.035,edge);
          }
          gl_FragColor=vec4(ink,px.a*pose.w);
          #include <colorspace_fragment>
        }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
  });
}
// A GL layer is two rows. Consecutive actors may share a layer. This
// leaves the 128px texels intact, also on devices limited to 256 layers.
const ROWS = 2,
  GPU_H = TILE * ROWS,
  ROW_SIZE = GPU_W * TILE * 4,
  FLOW_ROW = 8 * VECTOR_SIZE;
const CAPACITY = 128;

// Upload only changed layers. Instance x is the first row of the actor.
export class Troops {
  private readonly layers = new Map<number, number>();
  private readonly pixels: Uint8Array;
  private readonly atlas = new T.DataArrayTexture();
  private readonly vectors = new T.DataArrayTexture();
  private readonly offsets: Uint8Array;
  private readonly flowing = new Set<number>();
  private readonly scratch = document.createElement('canvas');
  private readonly state = new T.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    motionMaterial(this.atlas, this.vectors, true),
    CAPACITY,
  );
  private pending: { img: CanvasImageSource; id: number; layer: number }[] = [];
  private alive = true;
  private rowCursor = 0;
  private capacity: number;
  private ready = 0;
  private brush=new Set<number>();
  constructor(scene: T.Scene, ids: number[], expected: number, private origins:readonly number[]=[]) {
    // Reserve room for the deck, potential summons, reinforcements and test fixtures.
    this.capacity = Math.max(22, expected);
    // Six rows per kit, one extra for each of ten gold cards and two
    // extra for each of four red cards in the entire roster.
    // Only discount actors known up front. Reinforcements can still use any legacy kit.
    const ordered=[...new Set(ids)].sort((a,b)=>Number(!!paintingKey(b,origins))-Number(!!paintingKey(a,origins)));
    const saved=ordered.slice(0,this.capacity).reduce((n,id)=>n+(paintingKey(id,origins)?4:0),0);
    const depth = Math.ceil((this.capacity * 6 + 10 + 4 * 2 - saved) / ROWS);
    this.pixels = new Uint8Array(ROW_SIZE * ROWS * depth);
    this.atlas.image = { data: this.pixels, width: GPU_W, height: GPU_H, depth };
    this.offsets = new Uint8Array(FLOW_ROW * ROWS * depth).fill(128);
    this.vectors.image = { data: this.offsets, width: FLOW_SIDE, height: FLOW_SIDE * ROWS * 8, depth };
    this.vectors.magFilter = this.vectors.minFilter = T.LinearFilter;
    this.vectors.needsUpdate = true;
    this.scratch.width = GPU_W;
    this.scratch.height = 8 * TILE;
    this.atlas.colorSpace = T.SRGBColorSpace;
    this.atlas.magFilter = this.atlas.minFilter = T.LinearFilter;
    this.mesh.geometry.setAttribute('frame', this.state);
    this.mesh.renderOrder = 4;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.state.setUsage(T.DynamicDrawUsage);
    scene.add(this.mesh);
    for(const id of ordered)this.ensure(id);
    for (const id of ordered) {
      if (spiritId(id)) this.ensure(spiritId(id));
    }
  }
  private ensure(id: number) {
    if (this.layers.has(id) || this.layers.size >= this.capacity) return;
    const layer = this.rowCursor;
    this.layers.set(id, -1);
    const paint=paintingKey(id,this.origins);
    if(paint)this.brush.add(id);
    this.rowCursor += paint ? ROWS : sheetRows(id);
    void velocityFor(id,false,paint).then((data) => {
      if (!data || !this.alive) return;
      this.offsets.set(data, layer * FLOW_ROW);
      this.dirty(this.vectors, layer, id);
      this.vectors.needsUpdate = true;
      this.flowing.add(layer);
    });
    void battleImage(id,paint)
      .then((img) => {
        if (!this.alive) return;
        this.pending.push({ img, id, layer });
      })
      .catch(() => {
        /* The bundled legacy pose remains visible on a failed request. */
      });
  }
  private dirty(texture: T.DataArrayTexture, row: number, id: number) {
    for (let j = Math.floor(row / ROWS); j < Math.ceil((row + (this.brush.has(id) ? ROWS : sheetRows(id))) / ROWS); j++) texture.addLayerUpdate(j);
  }
  has(id: number) {
    return this.mesh.count < CAPACITY && (this.layers.get(id) ?? -1) >= 0;
  }
  begin() {
    this.mesh.count = 0;
    // Spread readbacks and GL layer uploads over frames, including cold starts.
    const next = this.pending.shift();
    if (next) {
      const { img, id, layer } = next;
      const c = this.scratch.getContext('2d', { willReadFrequently: true })!;
      const h = (this.brush.has(id)?2:sheetRows(id)) * TILE;
      c.clearRect(0, 0, GPU_W, h);
      c.drawImage(img, 0, 0, GPU_W, h);
      this.pixels.set(c.getImageData(0, 0, GPU_W, h).data, layer * ROW_SIZE);
      this.dirty(this.atlas, layer, id);
      this.atlas.needsUpdate = true;
      this.layers.set(id, layer);
      this.ready++;
    }
  }
  append(a: Actor, pose: T.Object3D, opacity: number) {
    const id = artId(a);
    const layer = this.layers.get(id);
    if (layer === undefined) this.ensure(id);
    if (layer === undefined || layer < 0 || this.mesh.count >= CAPACITY) return false;
    const slot = this.mesh.count++;
    pose.updateMatrix();
    this.mesh.setMatrixAt(slot, pose.matrix);
    const sample = this.brush.has(id)?128+strokeTime(a):id > 900 ? motionSample(a) : packedSample(motionSample(a));
    this.state.setXYZW(slot, layer, this.flowing.has(layer) ? sample : Math.floor(sample), a.flash * 3, opacity);
    return true;
  }
  fade(id: number, pose: T.Object3D, progress: number) {
    const layer = this.layers.get(id);
    if (layer === undefined || layer < 0 || this.mesh.count >= CAPACITY) return;
    const slot = this.mesh.count++;
    pose.updateMatrix();
    this.mesh.setMatrixAt(slot, pose.matrix);
    this.state.setXYZW(
      slot,
      layer,
      this.brush.has(id)?14:id > 900 ? 7 : packedSample(progress < 0.12 ? 40 : 41),
      -progress,
      1 - progress * progress,
    );
  }
  flush() {
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.visible) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.state.needsUpdate = true;
    }
  }
  get info() {
    return {
      loaded: this.ready,
      interpolated: this.flowing.size,
      vectorBytes: this.offsets.byteLength,
      requested: this.layers.size,
      rows: this.rowCursor,
      batched: this.mesh.count,
      capacity: this.capacity,
      tile: GPU_W / 8,
      pending: this.pending.length,
      bytes: this.pixels.byteLength,
    };
  }
  dispose() {
    this.alive = false;
    this.pending.length = 0;
    this.scratch.width = this.scratch.height = 1;
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
    this.atlas.dispose();
    this.vectors.dispose();
  }
}
