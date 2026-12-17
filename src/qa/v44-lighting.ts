// Compile this fixture only for isolated QA. Production code has no
// lighting override, extra camera, texture or framebuffer.
import { loaded, loadArt } from '../data/sprites';
import { CombatSim } from '../engine/CombatSim';
import { Battlefield3D } from '../engine/Battlefield3D';
import { memoryStore, PlayerStore } from '../state/PlayerStore';
import { SymphonicAudioEngine } from '../audio/SymphonicAudioEngine';
import { Element, ImpactShards, SUB_CAP } from '../engine/ImpactShards';
import { SpellLights, MAX_LIGHTS } from '../engine/SpellLights';
import type { Scene, OrthographicCamera, WebGLRenderer, InstancedMesh } from 'three';
import type { CombatEffects } from '../engine/CombatEffects';

function check(ok:unknown,msg:string) { if(!ok) throw Error(msg); }

function invariants(){
  const set=new SpellLights();
  for(const n of [2,1,7,6,8,4,3,5,9,3,4])set.offer(n,0,0,1,0xffffff,n);
  check(set.lightCount.value===6,'light limit');
  for(let i=0;i<6;i++) {
    check(set.lightPos.value[i*4]===9-i && set.lightCol.value[i*3]===9-i,'light rank');
  }
  set.offer(100,0,0,1,0xff0000,4);
  check(set.lightPos.value[20]===4,'stable tie');
  set.offer(99,0,0,1,0xff0000,5);
  check(set.lightPos.value[16]===5 && set.lightPos.value[20]===99,'stable interior tie');
  const shards=new ImpactShards();
  const refs=shards.slots.slice();
  for(let i=0;i<32;++i)shards.burst(i,1,.8,Element.Frost,true);
  check(shards.cursor===256%SUB_CAP && shards.slots.every((v,i)=>v===refs[i]),'fixed pool');
  let bounces=0,last=0,lastDir=0;
  for(let frame=0;frame<150;frame++) {
    if(!shards.sample(0,1/120)) break;
    const dir=Math.sign(shards.h-last);
    if(dir===1&&lastDir===-1)bounces++;
    check(shards.h>=.05,'floor');
    last=shards.h;lastDir=dir;
  }
  check(bounces===1,'single bounce');
  return {capacity:SUB_CAP, lights:MAX_LIGHTS,bounces};
}

loadArt();
const store=new PlayerStore(()=> '2026-12-17',memoryStore(),true);
store.data.faction='alliance';
const sim=new CombatSim(store,{mode:'practice',ai:false,seed:111});
const ids=[204,245,243,135,103,151,244,145,134];
const field=new Battlefield3D(document.querySelector('#field')!,sim,new SymphonicAudioEngine(true,0),()=>{},ids);
const {scene,camera,renderer,effects}=field as unknown as {
  scene: Scene;camera: OrthographicCamera;renderer: WebGLRenderer;
  effects: CombatEffects & {lights:SpellLights};
};
const {debris,mesh}=effects as unknown as {debris:ImpactShards;mesh:InstancedMesh};
const left=sim.spawn(0,245,-5.32,4.75)!;
const right=sim.spawn(1,135,-3.23,4.78)!;
const guard=sim.spawn(0,204,-4.2,6.57)!;
const target=sim.spawn(1,103,-4.2,3.06)!;
for (const a of sim.units) {a.age=3;a.flash=0;a.shield=0;a.bondActive=false;a.bondFull=false;}
left.right=true;right.right=false;
// Same projection and pixel ratio, with a 2:1 optical crop about the left bridge.
camera.setViewOffset(1024,1536,40,616,512,768);
const lights=effects.lights;
const canvas=renderer.domElement;
function frame(dt:number) {field.render(4.75,dt);}
function still() {
  renderer.render(scene,camera);
  return canvas.toDataURL('image/png');
}
function shot(id:number){
  field.resetStage();
  const from={x:-4.2,z:4.5};
  effects.emit({kind:'hit',signature:id,from,to:from,color:'#ffcc88'});
  for (let i=0;i<18;i++) frame(1/60);
  check(lights.lightCount.value===1,'one signature light');
  const count=lights.lightCount.value;
  const shards=debris.slots.filter(p=>p.life>p.age).length;
  check(debris.cursor===8 && shards===8,`signature ${id} debris ${debris.cursor} / ${shards}`);
  const on=still(), calls=renderer.info.render.calls;
  lights.lightCount.value=0;
  const off=still();
  check(calls===renderer.info.render.calls,'extra calls');
  lights.lightCount.value=count;
  const x=lights.lightPos.value[0];
  lights.lightPos.value[0]=100;
  const far=still();
  lights.lightPos.value[0]=x;
  check(off===far,'out-of-radius pixel change');
  // These four scenes have no status icons. The last eight entries are the
  // impact pass. Remove them only for this control shot, keeping time fixed.
  const countWithDebris=mesh.count;
  const props=mesh.geometry.getAttribute('shape');
  for(let i=0;i<shards;i++)
    check(props.getX(countWithDebris-shards+i)===debris.slots[i].shape,'impact draw order');
  mesh.count-=shards;
  const clean=still();
  check(calls===renderer.info.render.calls,'extra debris calls');
  mesh.count=countWithDebris;
  return {on,off,clean,calls,shards,id};
}

function transitions(){
  field.resetStage();
  effects.emit({kind:'shot',from:left,to:target,color:'#bfefff',size:4,sourceId:244});
  frame(.20);
  check(!debris.cursor,'early shot impact');
  frame(.02);frame(.01);
  check(debris.cursor===4 && debris.slots[0].kind===Element.Frost,'shot impact count or type');
  check(debris.slots[0].x===target.x && Math.abs(debris.slots[0].z-target.z)<1e-5,'impact point');
  guard.shield=100;frame(.01);
  guard.shield=0;guard.flash=.1;frame(.01);frame(.01);
  check(debris.cursor===12,'shield break');
  guard.flash=0;
  field.resetStage();
  check(!debris.cursor && debris.slots.every(p=>!p.life),'stage reset');
  const tower=sim.towers[0], hp=tower.hp;
  tower.hp=0;
  effects.emit({kind:'ring',from:tower,color:'#fa8',size:4});
  frame(.06);check(!debris.cursor,'early tower impact');
  frame(.02);frame(.02);
  check(debris.cursor===8 && lights.lightCount.value===1,'tower impact');
  tower.hp=hp;
  field.resetStage();
  guard.silence=1;
  for(let i=0;i<72;i++)effects.emit({kind:'hit',from:left,to:target,color:'#acdfff',signature:244});
  frame(.27);
  const peak=mesh.count;
  check(lights.lightCount.value===6 && peak===768,'crowded field caps');
  check(mesh.geometry.getAttribute('shape').getX(peak-1)===10,'status priority');
  guard.silence=0;
  field.resetStage();
  return {peak};
}
function quiet(){
  field.resetStage();
  effects.emit({kind:'hit',from:left,to:target,color:'#f90',signature:151});
  frame(.22);
  check(!lights.lightCount.value && !debris.cursor,'reduced motion');
  return true;
}
function boot(){
  frame(1/60);
  if(loaded.size>=33 && field.snapshot().motion.batched>=4){
    Object.assign(window,{v44:{invariants,shot,transitions,quiet,close:()=>field.dispose()}});
  } else requestAnimationFrame(boot);
}
boot();
