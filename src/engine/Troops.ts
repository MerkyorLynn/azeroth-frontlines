import { loaded, observeArt, spriteCell } from '../data/sprites';
import { address, layoutFor } from '../data/motionLayout';
import * as T from 'three';
import {
  artId,
  paintingKey,
  rarityFor,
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
import { UNITS } from '../data/units';

import { MAX_LIGHTS, SpellLights } from './SpellLights';

export function motionMaterial(atlas: T.DataArrayTexture, vectors: T.DataArrayTexture, lights = new SpellLights()) {
  return new T.ShaderMaterial({
    uniforms: {
      frames: { value: atlas }, vectors: { value: vectors },
      lightCount: lights.lightCount, lightPos: lights.lightPos, lightCol: lights.lightCol,
    },
    vertexShader: `
        attribute vec4 frame;
        varying vec2 point;
        varying vec4 pose;
        varying float following;
        varying vec3 vWorld;
        flat varying mat3 basis;
        void main() {
          point=vec2(uv.x,1.-uv.y);
          pose=frame;
          following=floor(frame.x/512.);
          pose.x=mod(frame.x,512.);
          vec4 world=instanceMatrix*vec4(position,1.);
          vWorld=world.xyz;
          // Local +v points down the atlas. Keep the original forward axis
          // even on a left-facing sprite with a reflected x column.
          basis=mat3(normalize(instanceMatrix[0].xyz),-normalize(instanceMatrix[1].xyz),
            normalize(instanceMatrix[2].xyz));
          gl_Position=projectionMatrix*modelViewMatrix*world;
        }`,
    fragmentShader: `
        uniform highp sampler2DArray frames;
        uniform highp sampler2DArray vectors;
        varying vec2 point;
        varying vec4 pose;
        varying float following;
        varying vec3 vWorld;
        flat varying mat3 basis;
        uniform int lightCount;
        uniform vec4 lightPos[${MAX_LIGHTS}];
        uniform vec3 lightCol[${MAX_LIGHTS}];
        float relief(vec4 p) {
          return p.a*(.52+.48*dot(p.rgb,vec3(.299,.587,.114)));
        }
        vec4 paint(float tile,vec2 uv){
          float edge=float(textureSize(frames,0).x)/8.;
          float rows=float(textureSize(frames,0).y)/edge;
          float row=pose.x+floor(tile/8.);
          vec2 start=vec2(mod(tile,8.),mod(row,rows));
          vec2 local=(.5+clamp(uv,0.,1.)*(edge-1.))/edge;
          return texture(frames,vec3((start+local)/vec2(8.,rows),floor(row/rows)));
        }
        void main() {
          float cell=floor(pose.y);
          float k=fract(pose.y);
          vec4 px, reference;
          vec2 anchor=point;
          if(k<.001){
            px=paint(cell,point);
            reference=px;
          }else{
            vec2 dims=vec2(textureSize(vectors,0).xy);
            float offset=17.*(pose.x*8.+cell);
            vec2 probe=(vec2(.5,.5+mod(offset,dims.y))+16.*point)/dims;
            vec4 flow=(texture(vectors,vec3(probe,floor(offset/dims.y)))*255.-128.)/768.;
            vec4 a=paint(cell,point-k*flow.xy);
            vec4 b=paint(following,point-(1.-k)*flow.zw);
            reference=k<.5?a:b;
            anchor-=k<.5?k*flow.xy:(1.-k)*flow.zw;
            // Keep the outline coherent on disocclusion, even when an arm
            // crosses the face. Work in linear color with coverage weights.
            float unmatched=smoothstep(.13,.9,abs(a.a-b.a)+.5*length(a.rgb-b.rgb));
            float blend=mix(k,smoothstep(.18,.82,k),unmatched);
            float alpha=mix(a.a,b.a,blend);
            px=vec4(mix(a.rgb*a.a,b.rgb*b.a,blend)/max(.001,alpha),alpha);
          }
          vec3 ink=mix(px.rgb,vec3(1.,.85,.65),max(0.,pose.z));
          if(lightCount>0 && px.a>.06) {
            vec3 N=vec3(0.), shine=vec3(0.);
            bool sampled=false;
            for(int i=0;i<${MAX_LIGHTS};++i) {
              if(i>=lightCount) break;
              vec3 delta=lightPos[i].xyz-vWorld;
              float radius=lightPos[i].w, d2=dot(delta,delta);
              if(d2>=radius*radius) continue;
              // Exactly two extra taps on the dominant flow-warped frame,
              // shared between all nearby lights. paint clamps to this cell.
              if(!sampled) {
                float activeTile=k<.5?cell:following;
                vec2 du=vec2(1.5/${TILE}.0,0.);
                float h=relief(reference);
                float hx=relief(paint(activeTile,anchor+du));
                float hy=relief(paint(activeTile,anchor+du.yx));
                N=basis*normalize(vec3(2.6*vec2(h-hx,h-hy),1.));
                sampled=true;
              }
              float d=sqrt(max(.0001,d2));
              float falloff=1.-d/radius;
              vec3 L=delta/d;
              float wrap=max(0.,.38+.62*dot(N,L));
              float bevel=1.-max(0.,dot(N,basis[2]));
              float rim=(1.-.5*px.a)*(.12+bevel);
              float spec=pow(max(0.,dot(N,normalize(L+basis[2]*1.01))),18.);
              shine+=lightCol[i]*(falloff*falloff)*
                (wrap*(ink*.53+vec3(.075+rim))+.53*spec*(.22+bevel));
            }
            if(sampled) ink+=(1.-ink)*shine/(1.+shine);
          }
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
  private pixels: Uint8Array;
  private readonly atlas = new T.DataArrayTexture();
  private readonly vectors = new T.DataArrayTexture();
  private offsets: Uint8Array;
  private readonly flowing = new Set<number>();
  private readonly scratch = document.createElement('canvas');
  private readonly state = new T.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  readonly lights = new SpellLights();
  private readonly mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    motionMaterial(this.atlas, this.vectors, this.lights),
    CAPACITY,
  );
  private pending: { img: CanvasImageSource; id: number; layer: number; row: number }[] = [];
  private alive = true;
  private rowCursor = 0;
  private capacity: number;
  private ready = 0;
  private readonly reserves = new Map<number, number>();
  private readonly reserveRow: number;
  private transient = 0;
  private offReserve?: () => void;
  private uploaded = 0;
  private vectorVersion = 0;
  constructor(
    scene: T.Scene,
    ids: number[],
    roster: ReadonlySet<number>,
    private origins: readonly number[] = [],
  ) {
    // Reserve all plausible actors, but stream only the current decks and their companions.
    const ordered = new Set(ids);
    if (ordered.has(151)) ordered.add(904);
    for (const id of ordered) if (spiritId(id)) ordered.add(spiritId(id));
    const possible = new Set([...roster, ...ordered]);
    this.capacity = possible.size;
    // Reserve one shared staging layer only for rosters with off-deck actors.
    // Its slots hold existing sprites while the full tracks stream in.
    const layers = [...possible].reduce((n, id) => n + sheetRows(id) / ROWS, 0);
    const reserves = possible.size > ordered.size;
    this.reserveRow = reserves ? layers * ROWS : -1;
    const depth = layers + Number(reserves);
    if (depth > 160) throw Error('Invalid battle roster');
    this.pixels = new Uint8Array(ROW_SIZE * ROWS * depth);
    this.atlas.image = { data: this.pixels, width: GPU_W, height: GPU_H, depth };
    this.offsets = new Uint8Array(FLOW_ROW * ROWS * depth).fill(128);
    this.vectors.image = { data: this.offsets, width: FLOW_SIDE, height: FLOW_SIDE * ROWS * 8, depth };
    this.vectors.magFilter = this.vectors.minFilter = T.LinearFilter;
    this.vectors.needsUpdate = true;
    this.scratch.width = GPU_W;
    this.scratch.height = GPU_H;
    this.atlas.colorSpace = T.SRGBColorSpace;
    this.atlas.magFilter = this.atlas.minFilter = T.LinearFilter;
    this.mesh.geometry.setAttribute('frame', this.state);
    this.mesh.renderOrder = 4;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.state.setUsage(T.DynamicDrawUsage);
    scene.add(this.mesh);
    for (const id of ordered) this.ensure(id);
    // Reuse only small crops of UI sheets that the game already requested.
    // Decoding a full sheet on first contact can stall the first four reinforcements.
    if (reserves && typeof createImageBitmap === 'function') {
      const waiting = new Set<number>();
      for (const id of possible) if (!ordered.has(id) && UNITS[id]?.rarity === 4) waiting.add(id);
      // A scripted commander may join outside either deck. Stage its first
      // pose from the resident UI atlas in the same reserve as reinforcements.
      // This neither requests full tracks nor adds a texture-array layer.
      for (const key in UNITS) {
        const id = Number(key);
        if (UNITS[id].rarity === 5 && !ordered.has(id)) waiting.add(id);
      }
      const prime = (key?: string) => {
        for (const id of waiting) {
          const {sheet, row}=spriteCell(UNITS[id].kit, true);
          if(key && key!==sheet.name) continue;
          const image=loaded.get(sheet.name);
          if(!image) continue;
          waiting.delete(id);
          const side = image.naturalWidth / sheet.cols;
          void createImageBitmap(image,0,row*side,side,side,{resizeWidth:TILE,resizeHeight:TILE})
            .then(tile => {
              try {
                if(this.alive && (this.layers.get(id) ?? -1)<0) this.stageGuard(id,tile,sheet.facesRight);
              } finally { tile.close(); }
            }).catch(()=>{ /* Atlas.cell remains the fallback on older WebViews. */ });
        }
        if(!waiting.size)this.offReserve?.();
      };
      prime();
      if(waiting.size)this.offReserve=observeArt(prime);
    }
  }
  private ensure(id: number) {
    if (this.layers.has(id) || this.layers.size >= this.capacity) return;
    const layer = this.rowCursor;
    this.layers.set(id, -1);
    const paint = paintingKey(id, this.origins);
    if ((layer + sheetRows(id)) * ROW_SIZE > this.pixels.length) return;
    this.rowCursor += sheetRows(id);
    void velocityFor(id, false, paint).then((data) => {
      if (!data || !this.alive) return;
      this.offsets.set(data, layer * FLOW_ROW);
      this.dirty(this.vectors, layer, id);
      this.vectors.needsUpdate = true;
      this.flowing.add(layer);
    });
    void battleImage(id, paint)
      .then((img) => {
        if (!this.alive) return;
        this.pending.push({ img, id, layer, row: 0 });
      })
      .catch(() => {
        /* The bundled legacy pose remains visible on a failed request. */
      });
  }
  private dirty(texture: T.DataArrayTexture, row: number, id: number) {
    for (let j = Math.floor(row / ROWS); j < Math.ceil((row + sheetRows(id)) / ROWS); j++) texture.addLayerUpdate(j);
  }
  has(id: number) {
    if (this.mesh.count >= CAPACITY) return false;
    return (this.layers.get(id) ?? -1) >= 0 || this.reserves.has(id);
  }
  private stageGuard(id: number, image: ImageBitmap, facesRight: boolean) {
    if(this.reserves.size>=8*ROWS || this.reserves.has(id))return;
    const c = this.scratch.getContext('2d', { willReadFrequently: true })!;
    c.clearRect(0, 0, TILE, TILE);
    c.save();
    if (!facesRight) {
      c.translate(TILE, 0);
      c.scale(-1, 1);
    }
    c.drawImage(image, 0, 0, TILE, TILE);
    c.restore();
    const tile = this.reserves.size,
      src = c.getImageData(0, 0, TILE, TILE).data;
    let dst = (this.reserveRow + (tile >> 3)) * ROW_SIZE + (tile % 8) * TILE * 4;
    for (let y = 0; y < TILE; y++, dst += GPU_W * 4)
      this.pixels.set(src.subarray(y * TILE * 4, (y + 1) * TILE * 4), dst);
    this.atlas.addLayerUpdate(this.reserveRow / ROWS);
    this.atlas.needsUpdate = true;
    this.reserves.set(id, tile);
  }
  begin() {
    this.transient = 0;
    this.mesh.count = 0;
    // Spread readbacks and GL layer uploads over frames, including cold starts.
    const next = this.pending[0];
    if (next) {
      const { img, id, layer, row } = next;
      const c = this.scratch.getContext('2d', { willReadFrequently: true })!;
      c.clearRect(0, 0, GPU_W, GPU_H);
      c.drawImage(img, 0, row * TILE, GPU_W, GPU_H, 0, 0, GPU_W, GPU_H);
      this.pixels.set(c.getImageData(0, 0, GPU_W, GPU_H).data, (layer + row) * ROW_SIZE);
      this.atlas.addLayerUpdate((layer + row) / ROWS);
      this.atlas.needsUpdate = true;
      next.row += ROWS;
      if (next.row < sheetRows(id)) return;
      this.pending.shift();
      this.layers.set(id, layer);
      this.ready++;
    }
  }
  append(a: Actor, pose: T.Object3D, opacity: number) {
    if (a.morph > 0) return true;
    const id = artId(a);
    const layer = this.layers.get(id);
    if (layer === undefined) this.ensure(id);
    if (this.mesh.count >= CAPACITY) return false;
    if (layer === undefined || layer < 0) {
      const tile = this.reserves.get(id);
      if (tile === undefined) return false;
      const slot = this.mesh.count++;
      pose.updateMatrix();
      this.mesh.setMatrixAt(slot, pose.matrix);
      this.state.setXYZW(slot, this.reserveRow, tile, a.flash * 3, opacity);
      this.transient++;
      return true;
    }
    const slot = this.mesh.count++;
    pose.updateMatrix();
    this.mesh.setMatrixAt(slot, pose.matrix);
    const layout = layoutFor(rarityFor(id));
    const time = motionSample(a),
      cell = Math.floor(time);
    const sample = this.flowing.has(layer) && layout.next[cell] !== cell ? time : cell;
    this.state.setXYZW(slot, address(layer, sample, layout), sample, a.flash * 3, opacity);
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
      layoutFor(rarityFor(id)).hit + (progress < 0.12 ? 0 : 1),
      -progress,
      1 - progress * progress,
    );
  }
  // A count-zero mesh is culled. Flush its dirty layers as they become
  // available, instead of uploading every deck on the first deployment.
  flush(renderer?: T.WebGLRenderer) {
    if (renderer && this.atlas.version !== this.uploaded) {
      renderer.initTexture(this.atlas);
      this.uploaded = this.atlas.version;
    }
    if (renderer && this.vectors.version !== this.vectorVersion && this.vectors.layerUpdates.size) {
      renderer.initTexture(this.vectors);
      this.vectorVersion = this.vectors.version;
    }
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.visible) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.state.needsUpdate = true;
    }
  }
  get stageReady() {
    return this.layers.size > 0 && this.ready === this.layers.size;
  }
  get info() {
    return {
      loaded: this.ready,
      staging: this.transient,
      interpolated: this.flowing.size,
      vectorBytes: this.offsets.byteLength,
      requested: this.layers.size,
      rows: this.rowCursor,
      depth: this.pixels.length / (ROW_SIZE * ROWS),
      batched: this.mesh.count,
      capacity: this.capacity,
      tile: GPU_W / 8,
      pending: this.pending.length,
      bytes: this.pixels.byteLength,
    };
  }
  dispose() {
    if (!this.alive) return;
    this.alive = false;
    this.offReserve?.();
    this.pending.length = 0;
    this.scratch.width = this.scratch.height = 1;
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
    this.atlas.dispose();
    this.vectors.dispose();
    // Pending shared image / vector promises can retain this object until
    // decode finishes. A departed arena must not keep either CPU atlas alive.
    this.atlas.image.data = this.pixels = new Uint8Array(0);
    this.vectors.image.data = this.offsets = new Uint8Array(0);
    this.layers.clear();
    this.reserves.clear();
    this.flowing.clear();
  }
}
