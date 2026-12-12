import type { UnitDefinition } from '../types';

export const tracks = [
  ['bg_normal', '城镇 · 拉多镇'],
  ['mm_wilderness', '未知的荒野 · 战报殿堂'],
  ['mm_fortress', '废工厂 · 天赋圣殿'],
  ['mm_march', '战车进行曲 · 皇家战棋'],
  ['bg_war', '战车恰恰 · 常规战斗'],
  ['getReward', '赏金首之战 · 首领战'],
  ['xiu3', '战斗！ · 穿云箭冲锋'],
  ['gu', '战车商店 · 荣誉军需'],
  ['mm_title', '标题序曲 · 阵营大殿'],
  ['mm_noah', '诺亚之战 · 终局决战'],
];
const files = [
  'btn.mp3',
  'click.mp3',
  'xiu2.mp3',
  'get_coin.wav',
  'flower1.mp3',
  'win.mp3',
  'chuan.mp3',
  'gugu.mp3',
  'water.mp3',
  'zhong.mp3',
  'attack.mp3',
  'attack2.mp3',
  'attack_jian.mp3',
  'attack_gong.mp3',
  'attack_gun.mp3',
  'gun_6.mp3',
  'attack_mofa.wav',
  'defeat_horn.mp3',
] as const;
type Sample = typeof files[number];
const notes = [1,1.122,1.26,1.498,1.682,2];
let activeBgmElement: HTMLAudioElement | undefined;

export class SymphonicAudioEngine {
  private ctx?:AudioContext;
  private master?:GainNode;
  private music?:GainNode;
  private player=new Audio();
  private buffers=new Map<Sample,AudioBuffer>();
  private pending=new Map<Sample,Promise<void>>();
  private voices: {gain:GainNode;source?:AudioBufferSourceNode}[]=[];
  private lastShot=new Map<Sample,number>();
  private selected=-1;
  private playSeq=0;
  private timers=new Set<number>();
  constructor(public muted:boolean, track:number){
    if (activeBgmElement && activeBgmElement !== this.player) {
      activeBgmElement.pause();
      activeBgmElement.removeAttribute('src');
      activeBgmElement.load();
    }
    activeBgmElement = this.player;
    this.player.loop=true;
    this.player.preload='none';
    this.playTrack(track);
    window.addEventListener('pointerdown',this.unlock,true);
    window.addEventListener('keydown',this.unlock,true);
    document.addEventListener('visibilitychange',()=>{
      if(!this.ctx) return;
      if(document.hidden){this.player.pause();void this.ctx.suspend().catch(()=>{})}
      else this.unlock();
    });
  }
  private unlock=()=>{
    if(!window.AudioContext || document.hidden) return;
    if(!this.ctx){
      const c=this.ctx=new AudioContext();
      const limiter=c.createDynamicsCompressor();
      limiter.threshold.value=-12;limiter.ratio.value=8;
      this.master=c.createGain();this.master.gain.value=this.muted?0:.82;
      this.master.connect(limiter).connect(c.destination);
      this.music=c.createGain();this.music.gain.value=.48;
      c.createMediaElementSource(this.player).connect(this.music).connect(this.master);
      for(let i=0;i<14;i++){
        const gain=c.createGain();gain.connect(this.master);
        this.voices.push({gain});
      }
      for(const file of files) void this.load(file);
    }
    if(this.ctx.state!=='running') void this.ctx.resume().catch(()=>{});
    if(!this.muted && this.player.paused && this.selected>=0) void this.player.play().catch(()=>{});
  };
  private load(file:Sample){
    let task=this.pending.get(file);
    if(!task){
      const dir=file==='defeat_horn.mp3'?'bgm':'sfx';
      task=fetch(`./assets/${dir}/${file}`).then(r=>r.arrayBuffer())
        .then(b=>this.ctx!.decodeAudioData(b)).then(b=>{this.buffers.set(file,b)})
        .catch(()=>{this.pending.delete(file)});
      this.pending.set(file,task);
    }
    return task;
  }
  toggle(){
    this.muted=!this.muted;
    if(this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted?0:.82,this.ctx.currentTime,.012);
    if(this.muted) this.player.pause();
    else this.unlock();
    return this.muted;
  }
  playTrack(i:number){
    if(!tracks[i] || i===this.selected) return;
    this.selected=i;
    const seq=++this.playSeq;
    this.player.pause();
    this.player.currentTime=0;
    this.player.src='./assets/bgm/'+tracks[i][0]+'.mp3';
    if(this.ctx && !document.hidden && !this.muted){
      void this.player.play().then(()=>{
        if(seq!==this.playSeq || this.muted) this.player.pause();
      }).catch(()=>{});
    }
  }
  duckBgm(volume=.16,ms=2800){
    if(!this.music || !this.ctx)return;
    const param=this.music.gain,t=this.ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(volume,t,.045);
    param.setTargetAtTime(.48,t+ms/1000,.22);
  }
  play(file:Sample,rate=1,volume=.44){
    const c=this.ctx;
    if(!c || this.muted || document.hidden)return;
    const buffer=this.buffers.get(file);
    if(!buffer){
      void this.load(file).then(()=>{if(this.buffers.has(file))this.play(file,rate,volume)});
      return;
    }
    for(const voice of this.voices) {
      if(voice.source) continue;
      // Buffer sources are one-shot by WebAudio design. Reuse the gain graph.
      const src=c.createBufferSource();
      src.buffer=buffer;src.playbackRate.value=rate;
      voice.gain.gain.value=volume;src.connect(voice.gain);
      voice.source=src;
      src.onended=()=>{src.disconnect();voice.source=undefined};
      src.start();
      break;
    }
  }
  private later(ms:number,fn:()=>void){
    const t=window.setTimeout(()=>{this.timers.delete(t);fn()},ms);
    this.timers.add(t);
  }
  coins(){
    notes.forEach((r,i)=>this.later(i*92,()=>this.play('get_coin.wav',r,.36)));
  }
  settle(win:boolean){
    this.duckBgm(.16,2800);
    if(win){this.play('flower1.mp3');this.later(220,()=>this.play('win.mp3'))}
    else this.play('defeat_horn.mp3');
  }
  weapon(unit?:UnitDefinition){
    const kind=unit?.projectileKind;
    const file:Sample=!unit?'attack_gong.mp3':kind==='siege'?(unit.attackType==='siege'?'gun_6.mp3':'attack_gun.mp3'):
      kind==='arrow'?'attack_gong.mp3':kind?'attack_mofa.wav':unit.roleClass==='tank'?'attack2.mp3':unit.id%2?'attack_jian.mp3':'attack.mp3';
    const now=performance.now();
    if(now-(this.lastShot.get(file)??-Infinity)<100) return;
    this.lastShot.set(file,now);
    this.play(file,.94+Math.random()*.12,.17);
  }
}
