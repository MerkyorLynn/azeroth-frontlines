import { duty, dutyDeck, factionReds, mastery, mythics, order } from '../data/veteran';
import { BONDS } from '../data/bonds';
import { UNITS } from '../data/units';
import { tacticalPreview } from '../data/rivals';
import { warbandFloor, type PlayerStore } from '../state/PlayerStore';
import { button, disabled } from './common';

export function masteryBadge(s:PlayerStore,id:number,short=false) {
  const a=s.army.cards[id] ? s.army : s.data[UNITS[id].faction];
  const {stars,overflow,next}=mastery(a,id);
  if(!stars)return '';
  const progress=next ? overflow+'/'+next : '传说专精';
  return '<span class="mastery">★'+stars+(short?'':' 专精')+' · '+progress+'</span>';
}
export function giftLabel(s:PlayerStore,id:number) {
  const army=s.redArmy(id), c=army.cards[id];
  return callName(id)+' · Lv.'+c.level+(c.level===15?' 满级':'')+' '+masteryBadge(s,id)+
    (army!==s.army?' · 跨阵营':'');
}
export function giftOptions(s:PlayerStore) {
  const best=s.recommendedGiftRed();
  return [...new Set([best,...factionReds(s.faction),...mythics])].filter(id=>s.redArmy(id).cards[id].owned)
    .map(id=>button('gift',(id===best?'推荐补给 · ':'')+giftLabel(s,id),id===best?'primary':'',id)).join('');
}
export function scout(s:PlayerStore,practice=false) {
  const {arena,rival}=tacticalPreview(s,practice);
  return arena.name+' · '+rival.name;
}
export const callName=(id:number)=>id===144?'巫妖王':id===151?'凯尔萨斯':id===251?'阿莱克丝塔萨':UNITS[id].name.split('·').pop()!;
export function dutySeat(s:PlayerStore,selected?:number) {
  const ids=duty(s.bountyDate()), sunday=ids.length>1;
  const available=(id:number)=>{
    const {faction}=order(id,s.faction);
    return (s.faction===faction||s.canSwitch) && dutyDeck(id,faction).every(k=>s.data[faction].cards[k].owned);
  };
  const home=factionReds(s.faction).filter(available);
  const id=selected && ids.includes(selected) ? selected : sunday ? s.mostNeeded(home) ?? ids.find(available) ?? ids[0] : ids[0];
  const {name,faction,stage}=order(id,s.faction);
  const bond=BONDS.find(b=>b.faction===faction && b.stage===stage)!;
  const team=dutyDeck(id,faction).map(k=>UNITS[k].name).join(' · ');
  return `<section class="duty-seat">
    <strong>${sunday?'六神集结 · 诸神巅峰盛典':'今日值班 · '+name}</strong>
    ${sunday?`<div class="duty-picks">${ids.map(k=>button('duty-pick',callName(k),'',k,'aria-label="'+callName(k)+'" aria-pressed="'+(id===k)+'"')).join('')}</div>`:''}
    <details><summary>${faction!==s.faction?'切换至':''}${faction==='horde'?'部落':'联盟'} · ${bond.name}满编 · 借阵同步 Lv.${warbandFloor(s).floorLevel}（不改原卡组）</summary><small>${team}</small></details>
    ${button('duty-start',available(id)?'⚡ 免费借阵【'+callName(id)+'】同步迎战':'军令阵容尚未集齐','primary',id,disabled(!available(id)))}
    ${sunday?'<small>诸神集结礼袋 · '+(s.data.bounties[s.bountyDate()]?'已领':'首通红卡 +30 · 天赋 +6')+'</small>':''}
  </section>`;
}
