import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
const code = (await build({
  entryPoints:['src/audio/SymphonicAudioEngine.ts'], bundle:true, write:false,
  platform:'browser', format:'iife', globalName:'Bgm',
})).outputFiles[0].text;
const frames = new Map();
let now = 0, frame = 0, player;
const next = ms => {
  now += ms;
  const tasks = [...frames.values()];
  frames.clear();
  for(const fn of tasks) fn(now);
};
const env = {
  Audio: class {
    paused = true;
    playbackRate = 1;
    defaultPlaybackRate = 1;
    constructor(){player=this;}
    addEventListener(){}
    pause(){this.paused = true;}
    play(){this.paused = false;return Promise.resolve();}
  },
  document:{ hidden:false, addEventListener(){} },
  window:{ addEventListener(){} },
  performance:{ now:()=>now },
  requestAnimationFrame: fn=>{frames.set(++frame,fn);return frame},
  cancelAnimationFrame: n=>frames.delete(n),
};
runInNewContext(code,env);
const a = new env.Bgm.SymphonicAudioEngine(true,4);
const check = (rate, gain) => {
  assert.equal(player.playbackRate,rate);
  assert.equal(player.defaultPlaybackRate,rate);
  assert(player.preservesPitch && player.webkitPreservesPitch);
  assert.equal(frames.size,0);
  if(gain!==undefined)assert.equal(a.snapshot().gain,gain);
};
check(1);
a.battleMusic(true,false);
next(240);
assert(player.playbackRate>1 && player.playbackRate<1.08);
a.battleMusic(true,false);
next(240); check(1.08);
a.battleMusic(true,true);
next(160);a.playTrack(6);
next(500);check(1);
const gain = () => ({ gain:{value:.46, cancelScheduledValues(){return this},
  setValueAtTime(v){this.value=v;return this}, setTargetAtTime(v){this.value=v;return this}} });
a.ctx = {currentTime:0};a.music = gain();a.duck = gain();
for(const track of [4,5,6]){
  for(const towerFirst of [true,false]){
    a.playTrack(track);
    a.battleMusic(false,false);check(1,.46);
    a.battleMusic(towerFirst,!towerFirst);
    next(500);check(towerFirst?1.08:1.15,.46);
    a.battleMusic(true,true);next(500);check(1.20,.5);
    a.duckBgm(.26,740);a.playTrack(track);check(1.20,.5);
    for(let i=0;i<600;i++)a.battleMusic(true,true);
    assert.equal(frames.size,0);
    a.settle(towerFirst);check(1,.46);
    a.battleMusic(true,false);next(40);a.resetBattleMusic();next(600);check(1,.46);
  }
}
for(const track of [0,8,9,4,5,6,1]){
  a.battleMusic(true,true);next(500);
  a.playTrack(track);check(1,.46);
}
console.log('PASS battle music: 1 / 1.08 / 1.15 / 1.20, pitch, both event orders, item switch, mute, duck, settle, exit and jukebox');
