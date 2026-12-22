import type { FactionId } from '../types';

export const ARENAS = [
  { id: 'durotar_elwynn', name: '边境前线', region: '艾尔文森 × 杜隆塔尔', cups: 0, file: 'durotar-elwynn', mode: 0 },
  { id: 'stranglethorn', name: '古拉巴什丛林', region: '荆棘谷遗迹', cups: 200, file: 'stranglethorn', mode: 0 },
  { id: 'ashenvale', name: '星月幽林', region: '灰谷暗夜圣林', cups: 450, file: 'ashenvale', mode: 0 },
  { id: 'quelthalas', name: '永歌金秋', region: '奎尔萨拉斯银月城', cups: 750, file: 'quelthalas', mode: 0 },
  { id: 'blackrock', name: '冰火熔渊', region: '黑石熔炉战线', cups: 1100, file: 'icecrown-blackrock', mode: 1 },
  { id: 'icecrown', name: '冰冠王座', region: '诺森德极寒巅峰', cups: 1500, file: 'icecrown', mode: 2 },
] as const;
export type Arena = (typeof ARENAS)[number];
export type ArenaId = Arena['id'];
export const stageArena = (stage: number) =>
  stage <= 60
    ? ARENAS[Math.min(5, Math.max(0, Math.floor((stage - 1) / 10)))]
    : stage % 25 === 0
      ? ARENAS[5]
      : ARENAS[Math.floor((stage - 61) / 5) % ARENAS.length];
export const ladderArena = (cups: number) => ARENAS.filter((a) => cups >= a.cups).pop() ?? ARENAS[0];
export const findArena = (id?: string) => ARENAS.find((a) => a.id === id) ?? ARENAS[0];
// Arena 1 has two upright paintings with the same gameplay coordinates.
export const arenaKey = (id: ArenaId, faction: FactionId = 'horde') =>
  id === 'durotar_elwynn' && faction === 'alliance' ? 'map-elwynn_durotar' : 'map-' + id;
export const stageBand = (index: number) => 10 * index + 1 + '–' + (10 * index + 10) + (index === 5 ? '+' : '');
