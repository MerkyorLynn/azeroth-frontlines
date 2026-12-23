import { isMounted } from '../engine/motion';
import type { UnitDefinition } from '../types';

export const tracks = [
  ['bg_normal', '城镇 · 拉多镇'],
  ['mm_wilderness', '未知的荒野 · 战报殿堂'],
  ['mm_fortress', '废工厂 · 天赋圣殿'],
  ['mm_march', '战车进行曲 · 军团行进'],
  ['bg_war', '战车恰恰 · 常规战斗'],
  ['getReward', '赏金首之战 · 首领战'],
  ['xiu3', '战斗 · 使用道具'],
  ['gu', '战车商店 · 荣誉军需'],
  ['mm_title', '标题序曲 · 阵营大殿'],
  ['mm_noah', '诺亚之战 · 留声机特选'],
];
const cues = [
  'touch',
  'turn',
  'card',
  'open',
  'reward',
  'deny',
  'land',
  'step',
  'slash',
  'heavy',
  'bow',
  'strike',
  'siege',
  'magic',
  'frost',
  'storm',
  'breach',
  'rally',
  'flare',
  'victory',
  'loss',
  'splash',
  'cinder',
  'icechip',
  'volley',
  'armor',
  'hoof',
  'gear',
  'timber',
  'wing',
  'cloth',
  'ward',
  'surge',
  'legion',
  'blizzard',
  'hush',
  'harvest',
  'ascend',
] as const;
type Cue = (typeof cues)[number];
type Sound = Cue | 'charge' | 'resonance';
const gaps: Partial<Record<Sound, number>> = {
  charge: .105,
  resonance: .125,
  splash: 0.35,
  cinder: 0.42,
  icechip: 0.32,
  volley: 0.28,
  surge: 0.33,
  legion: 0.43,
  blizzard: 0.39,
  hush: 0.35,
  harvest: 0.4,
  ascend: 0.3,
  step: 0.116,
  armor: 0.14,
  hoof: 0.15,
  gear: 0.19,
  timber: 0.122,
  wing: 0.29,
  cloth: 0.142,
  ward: 0.155,
  land: 0.08,
  bow: 0.083,
  slash: 0.091,
  strike: 0.072,
  frost: 0.14,
  magic: 0.13,
  storm: 0.14,
  siege: 0.18,
  heavy: 0.13,
  breach: 0.31,
};
const important = new Set<Sound>(['victory', 'loss', 'rally', 'breach', 'open', 'flare', 'reward']);
const BASE_GAIN = 0.46;
const CLIMAX_GAIN = 0.50;
let activeBgmElement: HTMLAudioElement | undefined;

export class SymphonicAudioEngine {
  private ctx?: AudioContext;
  private master?: GainNode;
  private music?: GainNode;
  private player = new Audio();
  private duck?: GainNode;
  private tempo = 1;
  private rampFrame = 0;
  private rampStart = 0;
  private rampFrom = 1;
  private buffers = new Map<Cue, AudioBuffer>();
  private pending = new Map<Cue, Promise<void>>();
  private voices: { gain: GainNode; pan: StereoPannerNode; source?: AudioBufferSourceNode }[] = [];
  private lastFoot = -1;
  private last = new Map<Sound, number>();
  private layers?: { charge: AudioBuffer; resonance: AudioBuffer };
  private selected = -1;
  private playSeq = 0;
  onPlayback?: (index: number) => void;
  get playingIndex() {
    return this.muted || this.player.paused ? -1 : this.selected;
  }
  private count = 0;
  private peak = 0;
  private stereo = [0, 0];
  constructor(
    public muted: boolean,
    track: number,
  ) {
    activeBgmElement?.pause();
    activeBgmElement = this.player;
    this.player.loop = true;
    this.player.preservesPitch = true;
    (this.player as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
    const notify = () => this.onPlayback?.(this.playingIndex);
    this.player.addEventListener('playing', notify);
    this.player.addEventListener('pause', notify);
    this.player.addEventListener('error', notify);
    this.player.preload = 'none';
    this.playTrack(track);
    // The sound button owns its gesture. Capture must not start playback
    // immediately before the same click toggles it off again.
    const activate = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[data-action="mute"]')) return;
      this.unlock();
    };
    window.addEventListener('pointerdown', activate, true);
    window.addEventListener('keydown', activate, true);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) {
        this.player.pause();
        void this.ctx.suspend().catch(() => {});
      } else this.unlock();
    });
  }
  private unlock = () => {
    if (!window.AudioContext || document.hidden || this.muted || activeBgmElement !== this.player) return;
    if (!this.ctx) {
      const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
      const limiter = c.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 8;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.16;
      this.master = c.createGain();
      this.master.gain.value = 0.83;
      this.master.connect(limiter).connect(c.destination);
      this.music = c.createGain();
      this.music.gain.value = this.tempo === 1.2 ? CLIMAX_GAIN : BASE_GAIN;
      this.duck = c.createGain();
      c.createMediaElementSource(this.player).connect(this.music).connect(this.duck).connect(this.master);
      for (let i = 0; i < 24; i++) {
        const gain = c.createGain(),
          pan = c.createStereoPanner();
        gain.connect(pan).connect(this.master);
        this.voices.push({ gain, pan });
      }
      // Two mono timbres, generated once while the sampled library warms up.
      // They share the existing panners, limiter and voice limit. No network loads.
      this.layers = { charge: this.tone(c,true), resonance: this.tone(c,false) };
      for (const cue of cues) void this.load(cue);
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    if (this.player.paused && this.selected >= 0) this.resume(this.playSeq);
  };
  private load(cue: Cue) {
    let task = this.pending.get(cue);
    if (!task) {
      task = fetch('./assets/sfx/frontlines/' + cue + '.wav')
        .then((r) => r.arrayBuffer())
        .then((b) => this.ctx!.decodeAudioData(b))
        .then((b) => {
          this.buffers.set(cue, b);
        })
        .catch(() => {
          this.pending.delete(cue);
        });
      this.pending.set(cue, task);
    }
    return task;
  }
  toggle() {
    if (!this.muted && this.player.paused) {
      this.unlock();
      return this.muted;
    }
    return this.setMuted(!this.muted);
  }
  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.83, this.ctx.currentTime, 0.012);
    if (this.muted) this.player.pause();
    else this.unlock();
    return this.muted;
  }
  private resume(seq: number) {
    if (!this.ctx || document.hidden || this.muted || seq !== this.playSeq) return;
    void this.player
      .play()
      .then(() => {
        // An earlier play() may settle after the same element has a new source.
        if (seq === this.playSeq && (this.muted || document.hidden)) this.player.pause();
      })
      .catch(() => {});
  }
  // Only an active battle calls this. The jukebox can audition the same tracks.
  battleMusic(breached: boolean, double: boolean) {
    const rate = double ? (breached ? 1.20 : 1.15) : (breached ? 1.08 : 1);
    if (rate === this.tempo) return;
    if (rate === 1) return this.resetBattleMusic();
    this.tempo = rate;
    this.player.defaultPlaybackRate = rate;
    this.rampFrom = this.player.playbackRate;
    this.rampStart = performance.now();
    if (!this.rampFrame) this.rampFrame = requestAnimationFrame(this.rampMusic);
    if (this.ctx && this.music) {
      this.music.gain.setTargetAtTime(rate === 1.2 ? CLIMAX_GAIN : BASE_GAIN, this.ctx.currentTime, .075);
    }
  }
  // Short smoothstep, no frame callback at steady state and no audio source reload.
  private rampMusic = (now: number) => {
    const progress = Math.min(1, Math.max(0, (now - this.rampStart) / 480));
    const ease = progress * progress * (3 - 2 * progress);
    this.player.playbackRate = progress === 1 ? this.tempo : this.rampFrom + (this.tempo - this.rampFrom) * ease;
    this.rampFrame = progress === 1 ? 0 : requestAnimationFrame(this.rampMusic);
  };
  resetBattleMusic() {
    if (this.rampFrame) cancelAnimationFrame(this.rampFrame);
    this.rampFrame = 0;
    this.tempo = this.player.defaultPlaybackRate = this.player.playbackRate = 1;
    if (this.ctx && this.music && this.duck) {
      const t = this.ctx.currentTime;
      this.music.gain.cancelScheduledValues(t).setValueAtTime(BASE_GAIN, t);
      this.duck.gain.cancelScheduledValues(t).setValueAtTime(1, t);
    }
  }
  playTrack(i: number) {
    if (!tracks[i] || i === this.selected) return;
    this.resetBattleMusic();
    this.selected = i;
    this.playSeq++;
    this.player.pause();
    this.player.src = './assets/bgm/' + tracks[i][0] + '.mp3';
    this.resume(this.playSeq);
  }
  duckBgm(volume = 0.19, ms = 1500) {
    // Keep cue ducking on its own envelope so a stage change cannot undo it.
    if (!this.duck || !this.ctx) return;
    const p = this.duck.gain, t = this.ctx.currentTime;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(volume / BASE_GAIN, t, 0.032);
    p.setTargetAtTime(1, t + ms / 1000, 0.2);
  }
  play(cue: Cue, volume = 0.31, x = 0, variation = 0.04, delay = 0) {
    const c = this.ctx;
    if (!c || this.muted || document.hidden) return;
    const buffer = this.buffers.get(cue);
    if (!buffer) {
      const at = performance.now();
      void this.load(cue).then(() => {
        if (this.buffers.has(cue) && performance.now() - at < 220) this.play(cue, volume, x, variation, delay);
      });
      return;
    }
    this.sample(c, cue, buffer, volume, x, variation, delay);
  }
  private tone(c: BaseAudioContext, rising: boolean) {
    const rate = 24000;
    const buffer = c.createBuffer(1, rate * (rising ? .24 : .38), rate);
    const wave = buffer.getChannelData(0);
    let phase = 0;
    for (let i=0; i<wave.length; i++) {
      const t = i/rate, k = i/(wave.length-1);
      const frequency = rising ? 174 + 356*k*k : 56 + 97*Math.exp(-38*t);
      phase += (2*Math.PI/rate)*frequency;
      // Shimmer above the rising fundamental. On release retain enough 2nd/3rd
      // harmonic energy for a phone speaker even if the sub-bass rolls off.
      const timbre = rising
        ? .47*Math.sin(phase)+.22*Math.sin(phase*1.5)+.18*Math.sin(phase*3.02)+.09*Math.sin(phase*5)
        : .56*Math.sin(phase)+.26*Math.sin(phase*2)+.17*Math.sin(phase*3.01);
      const attack = Math.min(1,t/(rising ? .019 : .005));
      const tail = Math.min(1,(1-k)*(rising ? 6.5 : 5));
      const shape = rising ? .24+.76*k : Math.exp(-8.9*t);
      wave[i] = timbre*attack*tail*shape;
    }
    return buffer;
  }
  charge(u: UnitDefinition, x: number, seconds = .24) {
    const c = this.ctx;
    if (!c || !this.layers || this.muted || document.hidden || seconds < .075) return;
    this.sample(c,'charge',this.layers.charge,u.rarity >= 4 ? .24 : .19,x,0,0,
      Math.max(.8,Math.min(1.65,.24/seconds)));
  }
  private sample(c: AudioContext, cue: Sound, buffer: AudioBuffer, volume: number, x: number,
                 variation: number, delay: number, rate = 1) {
    const start = c.currentTime + delay;
    if (start - (this.last.get(cue) ?? -1) < (gaps[cue] ?? 0.044)) return;
    // Reserve four voices for objectives, reward chimes and the result.
    const voice = this.voices.find((v, i) => !v.source && (i < 20 || important.has(cue)));
    if (!voice) return;
    this.last.set(cue, start);
    const src = c.createBufferSource(),
      pan = Math.max(-0.72, Math.min(0.72, x * 0.085));
    const active = this.voices.reduce((n, v) => n + Number(!!v.source), 0);
    const mix = important.has(cue) ? 1 : 1 / Math.sqrt(1 + Math.max(0, active - 3) * 0.26);
    voice.source = src;
    src.buffer = buffer;
    src.playbackRate.value = rate + (Math.random() * 2 - 1) * variation;
    voice.gain.gain.value = volume * mix;
    voice.pan.pan.value = pan;
    src.connect(voice.gain);
    src.onended = () => {
      src.disconnect();
      voice.source = undefined;
    };
    src.start(start);
    this.count++;
    this.peak = Math.max(this.peak, active + 1);
    if (pan !== 0) this.stereo[Number(pan > 0)]++;
  }
  foot(u: UnitDefinition, x: number, bridge = false) {
    if (!this.ctx || this.muted || document.hidden || u.isFlying || u.id === 248) return;
    const time = this.ctx.currentTime;
    if (time - this.lastFoot < 0.078) return;
    const cue = bridge
      ? 'timber'
      : isMounted(u.id)
        ? 'hoof'
        : [124, 131, 150, 219, 232, 250].includes(u.id)
          ? 'gear'
          : u.roleClass === 'tank' || u.armorType === 'heavy'
            ? 'armor'
            : u.archetype === 'magic'
              ? 'cloth'
              : 'step';
    if (time - (this.last.get(cue) ?? -1) < (gaps[cue] ?? 0)) return;
    this.lastFoot = time;
    this.play(cue, bridge ? 0.093 : cue === 'cloth' ? 0.059 : 0.074, x, 0.088);
  }
  ui(action: string) {
    if (action === 'card' || action === 'mute' || action === 'arrow' || action === 'banner') return;
    if (['launch', 'guide-fight', 'classic', 'choose-faction', 'switch', 'again'].includes(action))
      this.play('open', 0.37);
    else if (['detail', 'guide-talents', 'tab', 'map', 'tree', 'swap', 'equip', 'track'].includes(action))
      this.play('turn', 0.25);
    else this.play('touch', 0.24);
  }
  coins() {
    this.play('reward', 0.32, 0, 0);
  }
  settle(win: boolean) {
    this.resetBattleMusic();
    this.duckBgm(0.16, 1800);
    this.play(win ? 'victory' : 'loss', 0.48, 0, 0);
  }
  weapon(u: UnitDefinition | undefined, x: number, signature = false) {
    if (signature && u && this.ctx && this.layers && !this.muted && !document.hidden) {
      this.sample(this.ctx,'resonance',this.layers.resonance,u.rarity >= 4 ? .42 : .34,x,.035,0);
    }
    if (signature && u?.rarity === 5) {
      const spell = ({ 136: 'hush', 244: 'blizzard', 144: 'harvest', 145: 'ascend' } as const)[
        u.id as 136 | 244 | 144 | 145
      ];
      if (spell) this.play(spell, 0.39, x, spell === 'blizzard' ? 0 : 0.027);
    }
    if (signature && u?.id === 136) {
      this.play('volley', 0.33, x);
      return;
    }
    if (signature && u?.id === 144) this.play('icechip', 0.27, x, 0.06, 0.105);
    if (signature && u?.id === 145) this.play('magic', 0.21, x, 0.04, 0.042);
    const cue: Cue = !u
      ? 'bow'
      : u.frost
        ? 'frost'
        : u.zap
          ? 'storm'
          : u.projectileKind === 'siege'
            ? 'siege'
            : u.projectileKind === 'arrow'
              ? 'bow'
              : u.projectileKind
                ? 'magic'
                : u.roleClass === 'tank'
                  ? 'heavy'
                  : 'slash';
    this.play(cue, !u ? 0.15 : cue === 'siege' ? 0.31 : 0.23, x, 0.087);
  }
  snapshot() {
    return {
      track: tracks[this.selected]?.[0],
      rate: this.player.playbackRate,
      gain: this.music?.gain.value,
      preservesPitch: this.player.preservesPitch,
      playing: !this.player.paused,
      muted: this.muted,
      loaded: this.buffers.size,
      played: this.count,
      peakVoices: this.peak,
      stereo: this.stereo,
      context: this.ctx?.state,
      time: this.player.currentTime,
    };
  }
}
