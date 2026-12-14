import { address, layoutFor, textureSample } from '../data/motionLayout';
import * as T from 'three';
import { motionMaterial } from '../engine/Troops';
import { FLOW_SIDE, MOTION_W, MOTION_H } from '../engine/motion';

// A single layer, rendered at the full sheet resolution. No simulation tick,
// player state, targeting or campaign effects run inside the viewer.
export class StudyRenderer {
  private readonly atlas = new T.DataArrayTexture();
  private readonly vectors = new T.DataArrayTexture();
  private readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 10);
  private readonly mesh = new T.InstancedMesh(new T.PlaneGeometry(), motionMaterial(this.atlas, this.vectors), 1);
  private readonly state = new T.InstancedBufferAttribute(new Float32Array(4), 4);
  private readonly stage = document.createElement('canvas');
  private readonly renderer = new T.WebGLRenderer({ alpha: true, antialias: false });
  get element() {
    return this.renderer.domElement;
  }
  constructor() {
    this.stage.width = MOTION_W;
    this.stage.height = MOTION_H;
    this.renderer.setSize(384, 384, false);
    this.element.setAttribute('aria-hidden', 'true');
    this.element.hidden = true;
    this.camera.position.z = 2;
    this.mesh.geometry.setAttribute('frame', this.state);
    this.mesh.setMatrixAt(0, new T.Matrix4());
    this.mesh.frustumCulled = false;
    this.atlas.colorSpace = T.SRGBColorSpace;
    this.atlas.magFilter = this.atlas.minFilter = T.LinearFilter;
    this.vectors.magFilter = this.vectors.minFilter = T.LinearFilter;
    this.scene.add(this.mesh);
  }
  resize(side: number) {
    if (this.element.width !== side) this.renderer.setSize(side, side, false);
  }
  load(img: CanvasImageSource, velocity: Uint8Array) {
    const ctx = this.stage.getContext('2d', { willReadFrequently: true })!;
    ctx.clearRect(0, 0, MOTION_W, MOTION_H);
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, MOTION_W, MOTION_H).data;
    this.atlas.image = { data: new Uint8Array(data.buffer), width: MOTION_W, height: MOTION_H, depth: 1 };
    // Keep GL storage dimensions fixed when changing rarity.
    const flow = new Uint8Array(FLOW_SIDE * FLOW_SIDE * 4 * 64).fill(128);
    flow.set(velocity);
    this.vectors.image = { data: flow, width: FLOW_SIDE, height: FLOW_SIDE * 64, depth: 1 };
    this.atlas.needsUpdate = true;
    this.vectors.needsUpdate = true;
  }
  draw(frame: number, x: number, y: number, rarity: number) {
    const layout = layoutFor(rarity);
    const sample = textureSample(frame, layout);
    this.state.setXYZW(0, address(0, sample, layout), sample, 0, 1);
    this.state.needsUpdate = true;
    this.mesh.position.set(x / 192, -y / 192, 0);
    this.renderer.render(this.scene, this.camera);
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
    this.atlas.dispose();
    this.vectors.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.stage.width = this.stage.height = 1;
    this.element.remove();
  }
}
