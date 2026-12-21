import { dutyDeck } from './veteran';

export const CHAMPION_GHOSTS = [
  {name:'破城大元帅 · 铁壁双神阵', faction:'horde', deck:[127,104,103,114,136,144,101,150]},
  {name:'十九连胜 · 肯瑞托冰岚阵', faction:'alliance', deck:[244,206,204,207,144,202,210,203]},
  {name:'双桥猎魔 · 邪能疾袭阵', faction:'horde', deck:dutyDeck(145,'horde')},
  {name:'日怒王庭 · 浴火凤凰阵', faction:'horde', deck:dutyDeck(151,'horde')},
  {name:'红龙圣契 · 永生护盾阵', faction:'alliance', deck:dutyDeck(251,'alliance')},
  {name:'暗夜月神 · 猎法双锋阵', faction:'alliance', deck:dutyDeck(145,'alliance')},
] as const;

export const championIndex = (date: string) => Math.floor(Date.parse(date)/86400000) % CHAMPION_GHOSTS.length;
