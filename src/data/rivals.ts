import { ARENAS, ladderArena } from './arenas';
import { SKILLS } from './skills';
import { countLit, strongholdStats } from './talents';
import type { PlayerStore } from '../state/PlayerStore';
import type { FactionId } from '../types';
import { FACTION_STARTER_RED, FACTION_TRIAL_RED, GOLDEN_DECK, isExpansion, UNITS, opposite, ROSTER, RAID_BOSSES } from './units';
import { fromLegacy } from './economy';

export type Rival = { id: number; name: string; leader: number; warning: string; tip: string };
export type Law = {id:string; name:string; description:string};
export const TIERS = [
  {name:'先锋',red:5,cards:10,talents:2},
  {name:'英雄',red:10,cards:20,talents:4},
  {name:'传说',red:20,cards:35,talents:6},
] as const;
export type BountyResult = {
  date:string; tier:number; rule:Law; stars:number;
  sundayBonus?: {redId:number;red:number;talents:number};
  reward?: {red:number; cards:number; talents:number; redId:number; cardId:number};
};

export const LAWS: readonly Law[] = [
  {id:'arcane',name:'奥术洪流',description:'双方第 30 秒进入双倍圣水，战技冷却缩短 20%。'},
  {id:'breaker',name:'重甲粉碎战',description:'双方魔法与攻城伤害提高 25%。轻甲更耐法术。'},
  {id:'shadow',name:'暗影突袭夜',description:'双方突进刺客与远程游侠移动速度提高 15%。'},
  {id:'bridges',name:'双桥夺印争霸',description:'双红守桥。第 22、64、100 秒地面兵抢印，封锁同路副塔 7 秒。'},
  {id:'wings',name:'风暴航线',description:'双方飞行部队加速 20%。带上能对空的射手。'},
  {id:'aegis',name:'钢铁誓约',description:'双方地面近战入场获得生命上限 10% 的护盾。'},
  {id:'spring',name:'复苏之泉',description:'双方治疗量提高 35%。集中火力先击倒治疗者。'},
];

export function campaignLaw(stage: number): Law | undefined {
  if (stage < 61) return;
  return stage % 25 === 0 ? LAWS[3] : LAWS[(stage - 61) % LAWS.length];
}

// Paired hostile rosters keep ordinary campaign and ladder deployments faction-legal.
// Opening slot, delay, rotation and preferred lane differ independently of progression.
export const DOCTRINES = [
  {name:'银月猎法团',warning:'潜行切后 · 沉默控场',tip:'射手守塔，穿刺打轻甲 150% 并减速。刺客现身时贴身补护卫。',
    horde:[136,102,108,103,110,133,104,115],alliance:[236,202,207,204,215,244,206,210],open:3,delay:2.8,interval:1.35},
  {name:'黑石铁壁军',warning:'沉底重甲 · 远程护航',tip:'让前排把重甲引到中路，在另一侧放法师集火。魔法对重甲造成 135% 伤害。',
    horde:[127,101,103,115,122,128,118,109],alliance:[225,206,201,207,220,215,214,203],open:0,delay:3.7,interval:2.1},
  {name:'洛丹伦圣光卫',warning:'护盾前锋 · 持续治疗',tip:'侧翼先切治疗者，再用魔法集火重甲前锋，伤害 135%。',
    horde:[142,117,111,104,135,101,115,110],alliance:[240,217,214,206,243,201,210,215],open:1,delay:2.5,interval:1.8},
  {name:'邪能疾袭队',warning:'低费轮转 · 两路突袭',tip:'留两费守空路。穿刺打轻甲 150% 并减速，接住突袭再反推。',
    horde:[138,110,114,104,107,122,108,113],alliance:[245,215,203,206,222,247,207,217],open:1,delay:1,interval:.93},
  {name:'冰冠双神军',warning:'双红压阵 · 冰霜控场',tip:'魔法打重甲 135%。后排分散站位，等冰霜领域落下再走另一桥。',
    horde:[144,104,136,108,101,114,110,122],alliance:[144,206,244,207,201,203,215,247],open:0,delay:4.6,interval:2.35},
  {name:'蛮锤风暴团',warning:'空中绕阵 · 远程掩护',tip:'塔下分开放两名对空兵。轻甲怕穿刺 150%，重甲怕魔法 135%。',
    horde:[129,122,103,104,149,108,110,115],alliance:[224,220,204,206,212,207,215,247],open:1,delay:1.45,interval:1.2},
  {name:'破城先遣队',warning:'攻城抢塔 · 强拆弱侧',tip:'重炮打城防 185%。等它过桥，从侧后派近战拆炮，普通打中甲 140%。',
    horde:[135,150,114,104,103,110,108,124],alliance:[233,246,203,206,204,215,207,219],open:2,delay:1.7,interval:1.55},
  {name:'守望者伏军',warning:'后手拦截 · 伺机反攻',tip:'低费试探，留圣水防反扑。塔下用穿刺打轻甲，150% 伤害并减速。',
    horde:[145,103,115,104,141,110,122,108],alliance:[145,204,207,206,236,215,247,210],open:2,delay:4.2,interval:1.65},
] as const;
function describe(id:number,side:FactionId):Rival {
  const d = DOCTRINES[id];
  return {id,leader:d[side][0],name:d.name,warning:d.warning,tip:d.tip};
}
function arenaTheme(s:PlayerStore) {
  return describe((s.army.ladderRuns+s.data.tacticalOffset) % DOCTRINES.length,opposite(s.faction));
}
export function tacticalPreview(s:PlayerStore, practice=false) {
  const base=ARENAS.indexOf(ladderArena(s.army.rating));
  const arena=ARENAS[(base+s.data.tacticalOffset)%ARENAS.length];
  const rival=practice ? describe(s.data.tacticalOffset%DOCTRINES.length,opposite(s.faction)) : arenaTheme(s);
  return {arena,rival};
}
export function dailyBounty(s:PlayerStore) {
  const at = (day:number) => {
    const date=new Date(day*86400000).toISOString().slice(0,10);
    // Different cycle lengths yield 56 distinct rule / rival pairs before repetition.
    const rule=LAWS[day % LAWS.length], id=day % DOCTRINES.length;
    const faction:FactionId = [0,1,3,7].includes(id)?'horde':'alliance';
    return {date,rule,rival:describe(id,faction),faction};
  };
  const day=Math.floor(Date.parse(s.bountyDate()+'T00:00:00Z')/86400000);
  const today=at(day);
  return {...today,stars:s.data.bounties[today.date]??0,tomorrow:at(day+1)};
}

export function threats(s:Pick<PlayerStore,'deck'>) {
  const units = s.deck.map(id=>UNITS[id]);
  return {
    caster: units.some(u=>u.id===244 || (u.attackRange>=4 && u.rarity>=4 && !u.artillery)),
    armor: units.some(u=>u.id===144 || (u.armorType==='heavy' && u.elixirCost>=4)),
  };
}
// Each lesson has a fixed threat, independent of what the player equips.
// Each slot draws only from its own support role. The exam uses the open draft.
const lessons: readonly Omit<Rival,'leader'>[] = [
  {id:2,name:'首领试锋团',warning:'首领压场 · 持续消耗',tip:'保留前排护住后排，让治疗或吸血撑过首领的第一轮技能。'},
  {id:1,name:'黑石铁壁军',warning:'沉底重甲 · 攻城慢推',tip:'先用魔法破重甲，再包抄攻城器。让后排在塔下接战。'},
  {id:3,name:'暗影疾袭队',warning:'双路冲锋 · 潜行切后',tip:'两路分开设防。等刺客现身，贴着后排补上护卫。'},
  {id:5,name:'蛮锤风暴团',warning:'双空绕阵 · 远程攻城',tip:'后排分开对空，重甲从同路掩护推进，拔掉远程攻城器。'},
];

function lessonDeck(stage:number, f:FactionId, boss:number|undefined, rand:(n:number)=>number) {
  const h=f==='horde', red=h?136:244;
  // The first two cards show the advertised formation. Reserve slot 2 for the boss.
  const slots: number[][] = stage===5
    ? h ? [[117,123,113],[104,105],[red],[111,118],[101,103],[115,108],[110,106],[114,109]]
        : [[217,218,216],[206,222],[red],[213,214],[201,204],[210,207],[215,211],[203]]
    : stage===6
    ? h ? [[127,130,137],[150],[red],[117,123,116],[103,101],[104,105],[108,115,112],[106,113,125]]
        : [[225,231,241],[246],[red],[217,218],[204,201],[206,222],[207,210,208],[216,205,209]]
    : stage===7
    ? h ? [[110],[102],[red],[114],[103,117,125],[105,108,107],[128,141,133],[150]]
        : [[215],[202],[red],[203],[201,205],[206,222,207],[249,236,226],[246]]
    : h ? [[122],[150],[red],[149,119,129],[103,113,117],[104,105],[108,115,107],[101,112,110]]
        : [[247],[246],[red],[220,212,224],[204,216,217],[206,222],[207,210,209],[201,205,215]];
  if(boss)slots[2]=[boss];
  const cards=slots.map(pool=>pool[rand(pool.length)]);
  return [...cards.slice(0,4),...shuffle(cards.slice(4),rand)];
}

// Graduation results retain the original lesson copy even when a later
// doctrine with the same name gets more specific counterplay advice.
const examTips:Record<number,string>={
  0:'把射手留在塔下。等对方刺客现身，再在射手身侧补近战护卫。',
  2:'治疗者过桥后从侧翼切入。优先打断治疗，再处理护盾。',
  5:'让重甲吸引飞兵，在副塔射程内布置两名对空单位，分开站位。',
  6:'攻城兵只打建筑。别在它面前堆盾兵，改从侧后部署高伤单位。',
  7:'用低费兵试探，保留圣水。等敌军反扑过桥后，再让后排在塔下接战。',
};
function campaignTheme(s:PlayerStore,stage:number,teaching:boolean): Rival|undefined {
  if(stage<3)return;
  const foe=opposite(s.faction);
  if(stage===3 || stage===4)return describe(1,foe);
  if(teaching && stage>=5 && stage<=8)return {...lessons[stage-5],leader:foe==='horde'?136:244};
  if(stage>=13){
    const rival=describe((stage-13)%DOCTRINES.length,foe);
    rival.warning=(stage%5===0?'章节统领警报 · ':'')+'双红协同 · '+rival.warning;
    const law=teaching && campaignLaw(stage);
    if(law){
      const alert=stage%100===0?'百关诸神大考':stage%25===0?'诸神试炼警报':'法则';
      rival.warning=alert+' · '+law.name+' · '+rival.warning;
    }
    return rival;
  }
  const {caster,armor}=threats(s);
  const rival=describe(caster?0:armor?7:[1,3,5,6,2][stage%5],foe);
  if(teaching && examTips[rival.id])rival.tip=examTips[rival.id];
  if(caster&&armor) {
    rival.name='反法暗影团';
    rival.warning='突进切后 · 魔法破重甲';
    rival.tip='让前排先过桥，手里留 2 费。刺客贴近法师时放护卫，敌方法师露头后再让重甲进场。';
  }
  if(stage===9 || stage===10) rival.warning='双红压阵 · '+rival.warning;
  return rival;
}
const bits=(order:readonly number[],n:number)=>order.slice(0,n).reduce((mask,i)=>mask|(1<<i),0);
export const CARD_ORDER = [0,4,1,2,3,5,6,7,8,9,10,11] as const;
export const COMMAND_ORDER = [12,13,14,15,16,17,6,7,8,9,10,11,0,1,2,3,4,5] as const;
export const cardMask=(n:number)=>bits(CARD_ORDER,n);
export const commandMask=(n:number)=>bits(COMMAND_ORDER,n);
export function coreNodes(cards:number[]) {
  const counts=cards.map(countLit).sort((a,b)=>b-a);
  const mean=counts.reduce((sum,n)=>sum+n,0)/Math.max(counts.length,1);
  const cores=((counts[0]??0)+(counts[1]??0))/2;
  return (mean+cores)/2;
}
export function playerTalents(s:PlayerStore) {
  const cards=s.deck.map(id=>s.mask(id)&0xfff);
  const echoCards=cards.filter(m=>!!(m&(1<<11))).length;
  return {playerCoreNodes:coreNodes(cards),playerCmdNodes:countLit(s.army.command&0x3ffff),
    spring:!!(s.army.command&(1<<6)),echo:echoCards>0,echoCards};
}
function deckPowerLevel(s: PlayerStore) {
  return s.deck.reduce((sum, id) => sum + s.powerLevel(id), 0) / s.deck.length;
}
export function alliedStronghold(s: PlayerStore) {
  const level = deckPowerLevel(s);
  const { playerCoreNodes } = playerTalents(s);
  return { level, playerCoreNodes, ...strongholdStats(level, playerCoreNodes, s.army.command) };
}
// Freeze at entry. The AI never reads unspent currency, the next draw or future upgrades.
function mirror(player:ReturnType<typeof playerTalents>, base:number, cmdBase:number, margin:number, lead:number, policy:'standard'|'lesson'|'master'|'legend', cardLead=lead) {
  const {playerCoreNodes:core,playerCmdNodes:cmd,spring,echo}=player;
  const band=(baseline:number,actual:number,cap:number)=>
    Math.min(cap,Math.floor(actual+lead+Number(cap===18)),Math.max(baseline,Math.round(actual-margin)));
  const n=Math.min(band(base,core,12),Math.floor(core+cardLead)), stars=band(cmdBase,cmd,18);
  // The first twelve campaign lessons keep their original unlock order.
  const veteran=policy==='legend' || policy==='master';
  const refund=policy==='legend' || (echo && (core>=7.5 || player.echoCards>=2));
  const prioritize=policy==='lesson' ? echo && core>=8 : refund;
  // An unlocked capstone must keep every prerequisite in its branch.
  // One specialist with Echo does not imply the entire deck can refund.
  const cardOrder=prioritize && n>=4?[8,9,10,11,0,4,1,2,3,5,6,7]:CARD_ORDER;
  const commandOrder=spring?[6,12,13,14,15,16,17,7,8,9,10,11,0,1,2,3,4,5]
    :COMMAND_ORDER;
  return {
    mask:bits(cardOrder.filter(i=>i!==11||refund),n),
    command:bits(commandOrder.filter(i=>i<6||i>=12||spring||veteran),stars),
  };
}
// Combined caster + armored front. Rotate through dive, siege, escort and
// elite reserves. Include the scheduled boss in each roster to avoid a ninth
// card displacing a counter or giving a master a third mythic by accident.
function mixedCounter(stage:number, horde:boolean) {
  if(stage===9)return horde?[136,144,102,108,150,114,122,129]:[219,201,244,246,202,235,203,144];
  // In the graduation raid, Varian already escorts the two mythics.
  // Offer a three-cost caster instead of a second legendary frontliner.
  if(stage<=12)return horde?[129,122,136,119,145,108,110,115]:[217,236,245,210,228,244,144,226];
  return horde?[116,141,144,132,136,139,128,101]:[217,236,243,237,228,244,144,226];
}
export type ArmyPlan={deck:number[];level:number;mask:number;command:number;rival?:Rival;counter:boolean};
function strategy(s:PlayerStore,mode:string,stage:number,foe:FactionId,tier:number,daily?:ReturnType<typeof dailyBounty>): ArmyPlan {
  const mean=deckPowerLevel(s), player=playerTalents(s);
  const clampLevel=(lv:number)=>Math.min(15,Math.max(1,lv));
  if(mode==='arena' || daily){
    const rival = daily?.rival ?? arenaTheme(s);
    const band=Math.min(14,Math.floor(s.army.rating/150));
    const n = daily ? [2, 5, 8][tier] : Math.min(12, band);
    const cmdBase = daily ? [2, 5, 12][tier] : (n >= 10 ? 17 : n);
    // A veteran entering the ladder for the first time still faces trained towers.
    const level = daily
      ? [Math.max(1, mean - 1), Math.max(2.5, mean - 0.25), Math.max(4, mean + 0.25)][tier]
      : Math.max(1 + Math.min(band, 13), mean - 1);
    const deck:number[]=[...DOCTRINES[rival.id][foe]];
    if(daily?.rule.id==='bridges'){
      const gods = foe==='horde'?[136,145]:[244,144];
      deck.splice(0,8,...Array.from(new Set([deck[0],...gods,...deck])).slice(0,8));
    }
    const legend=!!daily && tier===2;
    const ladder = !daily;
    const margin = ladder || daily ? 1 : 0;
    const lead = legend ? 4 : daily ? tier + 2 : band >= 10 ? 4 : 2;
    const talents = mirror(player, ladder ? Math.min(n, 11) : n, cmdBase, margin, lead, legend ? 'legend' : 'standard');
    return {rival,deck,level:clampLevel(level),...talents,counter:!!daily || band>=3};
  }
  if(mode==='practice'){
    const {rival}=tacticalPreview(s,true);
    return {deck:[...DOCTRINES[rival.id][foe]],rival,level:fromLegacy(1+Math.floor((stage-1)/2)),mask:0,command:0,counter:false};
  }
  const campaign=mode==='campaign'||mode==='boss_raid';
  const rival=campaign?campaignTheme(s,mode==='boss_raid'?Math.max(stage,5):stage,mode==='campaign'):undefined;
  if(!rival) return {deck:[...GOLDEN_DECK[foe]], level:campaign?1:fromLegacy(1+Math.floor((stage-1)/2)),mask:0,command:0,counter:false};
  const counter=stage>=9||mode==='boss_raid', master=stage>=13;
  const {caster,armor}=counter?threats(s):{caster:false,armor:false};
  const h=foe==='horde';
  const chapter=mode==='campaign' && stage<=10;
  const curve=chapter?[1.3,1.6,3,3,3,3,4,4][stage-3]
    :stage<=10?3+Math.min(2,(stage-5)*.58):stage<13?5+(stage-10)/3:6+(stage-13)*.4;
  // The last single-commander lesson uses the air column's own level budget.
  // Limit its lead on low decks, then let trained players keep their advantage.
  const level=clampLevel(
    chapter && stage===8 ? Math.min(mean+1.5, Math.max(6,mean-.5)) :
    chapter && stage===5 ? Math.max(curve, Math.round(mean-.5)) :
    chapter && stage<8 ? Math.round(Math.min(mean+(stage>=6?1:.4),Math.max(curve,mean-.5))) :
    Math.max(curve,mean-(master?0:.5))
  );
  const nodes=chapter?[1,2,2,2,3,4,5,6][stage-3]:
    master?Math.min(12,8+Math.floor((stage-13)/4)):Math.min(9,5+Math.floor(Math.max(0,stage-5)*.63));
  const cmdBase=chapter?[0,0,1,2,3,6,6,7][stage-3]:master?18:Math.min(8,stage-2);
  // Leave first-clear decks a training lead. At full investment the boss
  // mirrors the entire tree, while the two trial commanders trail by one.
  const bastion = mode === 'campaign' && stage >= 9 && stage <= 12;
  const missing = (12 - player.playerCoreNodes) / 3;
  const margin = bastion ? Math.min(3, Number(stage > 10) + missing)
    : chapter && stage===5 ? Math.min(1,missing)
    : chapter && stage<=8 ? (stage===3 ? 2 : 1) : 0;
  // Above level six the extra guard HP, king HP and counter-flare already
  // stack with the mirrored talents. Slow the level ramp through the finale.
  const floor = stage === 9 ? 3.8 : stage === 12 ? 4.5 : 4;
  const ceiling = (stage === 9 ? 5.2 : 5.5) + (mean - 6) / 6;
  const examLevel = Math.max(floor, Math.min(stage === 9 ? mean : mean - Math.min(.5, margin), ceiling));
  const lead=master?18:stage>10?5:chapter && stage<=7?1:2;
  const cardLead=mode==='campaign' && master
    ? (stage<20 ? 0 : Math.min(12,2+Math.floor((stage-20)*1.5)))
    : lead;
  // Pace the first five post-exam stages for lightly trained decks. The
  // target rises four nodes per five stages, without capping trained mirrors.
  const target=mode==='campaign' && stage>=22
    ? Math.min(nodes,Math.max(Math.floor(player.playerCoreNodes*2),5+Math.ceil((stage-20)*.8)))
    : nodes;
  const talents=mirror(player,bastion ? 2 : target,bastion ? 2 : cmdBase,margin,lead,
    master?'master':mode==='campaign'?'lesson':'standard',cardLead);
  if (bastion && stage >= 11) return {deck:[],rival,counter,level:examLevel,...talents};
  let deck:number[]=[...DOCTRINES[rival.id][foe]];
  if(mode==='campaign' && master) return {deck,rival,counter,level,...talents};
  if(mode==='campaign' && counter && stage<20 && caster && armor){
    deck=mixedCounter(stage,h);
  } else if(counter){
    const assault = h?[136,145]:[244,144];
    const hunters = h?[102,136,133]:[202,236,215];
    const casters = h?[108,115,134]:[207,210,234];
    const core = h?[127,101,108]:[225,201,207];
    const response = [caster?hunters[0]:deck[1],armor?casters[0]:deck[2],caster?hunters[1]:deck[0],armor?casters[1]:deck[3]];
    const options = master?[...core,...assault,...response,h?110:215]:[...response,h?103:204,h?110:215,...deck];
    deck=Array.from(new Set([...options,...deck])).slice(0,8);
  }
  if(mode==='campaign' && !counter)deck=h?[127,101,105,104,114,109,103,134]:[217,201,205,206,245,203,204,210];
  if(counter && (!chapter || stage>=9) && (master || (talents.mask & (1<<11))))
    deck=h?[102,108,stage===10?145:144,136,101,114,110,117]:[201,206,244,207,202,144,203,217];
  return {deck,rival,counter,level:bastion ? examLevel : level,...talents};
}

// Six overlapping tactical pools. Keep specialists eligible even if their primary
// job is protection, healing, or ranged support rather than direct damage.
function pools(f:FactionId, chapter=false) {
  const all=chapter ? ROSTER[f].filter(u=>!isExpansion(u.id)) : ROSTER[f];
  const ids=(take:(u:typeof all[number])=>boolean)=>all.filter(take).map(u=>u.id);
  return {
    leader:ids(u=>u.rarity>=4),
    cycle:ids(u=>u.elixirCost<=3),
    tank:ids(u=>u.roleClass==='tank'),
    dive:ids(u=>u.assassinDash||u.chargeTrait||u.id===136),
    caster:ids(u=>u.attackType==='magic'||u.frost),
    special:ids(u=>u.isFlying||u.buildingOnly||u.artillery||u.archetype==='siege'||u.roleClass==='support'||u.roleClass==='dps'),
  };
}
// Never advance the RNG against the enlarged pool in the first ten chapters.
const chapterPools={horde:pools('horde',true),alliance:pools('alliance',true)};
export const ROLE_POOLS={horde:pools('horde'),alliance:pools('alliance')};
export function healthy(deck:readonly number[]) {
  const cards=deck.map(id=>UNITS[id]), cost=cards.reduce((v,u)=>v+u.elixirCost,0);
  return deck.length===8 && new Set(deck).size===8 && cost>=24 && cost<=33 &&
    cards.filter(u=>u.elixirCost<=3).length>=2 && cards.some(u=>u.roleClass==='tank') &&
    cards.filter(u=>u.canTargetAir).length>=2;
}
function random(seed:number) {
  return (length:number)=>{
    seed=(seed+0x6d2b79f5)|0;
    let t=Math.imul(seed^(seed>>>15),seed|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return Math.floor(((t^(t>>>14))>>>0)/4294967296*length);
  };
}
function shuffle(values:readonly number[],rand:(length:number)=>number) {
  const out=[...values];
  for(let i=out.length-1;i>0;i--){
    const j=rand(i+1);
    [out[i],out[j]]=[out[j],out[i]];
  }
  return out;
}
// Neither the doctrine leader nor its emergency fallback is safe for a
// tutorial. Deal from a closed pool, including all four reserve slots.
function recruitPool(side:FactionId) {
  return ROSTER[side].filter(u=>!isExpansion(u.id) && u.rarity<=3 && !u.healerFollow && SKILLS[u.id]?.action!=='heal_wave').map(u=>u.id);
}
const recruits={horde:recruitPool('horde'),alliance:recruitPool('alliance')};
const patrol={horde:[106,107,109,110,113,114,115,116],alliance:[207,208,209,210,211,212,215,216]};
function tutorialDeck(side:FactionId,rand:(n:number)=>number) {
  const pool=recruits[side];
  const legal=(deck:number[])=>healthy(deck) && deck.every(id=>pool.includes(id));
  for(let i=0;i<96;i++) {
    const deck=shuffle(pool,rand).slice(0,8);
    if(!legal(deck))continue;
    // A beginner can counter the first wave with a ground pair. Keep
    // specialists available, but never stack multiple bypass threats.
    const special=(id:number)=>UNITS[id].isFlying || UNITS[id].buildingOnly;
    if(deck.filter(special).length>2 || deck.filter(id=>UNITS[id].rarity===3).length>2)continue;
    const front=deck.filter(id=>!special(id) && UNITS[id].rarity<3);
    if(front.length<4 || !front.some(id=>UNITS[id].roleClass==='tank'))continue;
    const lead=front.find(id=>UNITS[id].roleClass==='tank')!;
    const hand=[lead,...front.filter(id=>id!==lead).slice(0,3)];
    return [...hand,...deck.filter(id=>!hand.includes(id))];
  }
  const fallback=patrol[side];
  if(!legal(fallback))throw new Error('Invalid tutorial patrol: '+side);
  return shuffle(fallback,rand);
}
// Share the same tactical variant between drafting and the on-field AI.
export function siegeColumn(stage:number, seed:number) {
  return stage===9 && seed%5 < 4;
}
type Selection={firstArena?:boolean;seed:number;boss?:number;f:FactionId;stage:number;mode:string;caster:boolean;armor:boolean;daily?:number;twins:boolean};
// The first trial showcases all four recruits. The exam keeps both faction
// commanders, rotating the shared mythic and the supporting cast on rematch.
function trial(plan:ArmyPlan, f:FactionId, stage:number, rand:(n:number)=>number): ArmyPlan {
  const h=f==='horde', lead=FACTION_TRIAL_RED[f], exam=stage===12;
  const roles=ROLE_POOLS[f], draw=(ids:readonly number[])=>ids[rand(ids.length)];
  const locked=exam ? [lead,lead+2,FACTION_STARTER_RED[f],draw([144,145])] : [lead,lead+2,lead+1,lead+3];
  const tank=roles.tank.filter(id=>!UNITS[id].buildingOnly && UNITS[id].elixirCost<=(exam?3:5));
  const dive=roles.dive.filter(id=>UNITS[id].elixirCost<=(exam?3:5));
  const flex=exam ? roles.cycle : roles.special;
  let support:number[]=[];
  for(let i=0;i<64;i++){
    support=[draw(tank),draw(dive),draw(roles.cycle),draw(flex)];
    if(healthy([...locked,...support]))break;
  }
  if(!healthy([...locked,...support]))support=h?[103,102,104,105]:[204,202,206,201];
  const [front,flanker,cycle,wing]=support;
  const deck=[front,lead,cycle,lead+2,...shuffle([flanker,wing,locked[2],locked[3]],rand)];
  const u=UNITS[wing];
  const style=u.buildingOnly?'攻城':u.isFlying?'空袭':u.healerFollow?'续航':
    u.attackType==='magic'?'法阵':u.attackType==='pierce'?'齐射':u.roleClass==='tank'?'铁壁':'突进';
  const name=exam?'六神终考':(h?'日怒鲜血':'龙火圣契')+' · '+style;
  const warning=(exam?'三红压阵':h?'护卵重生':'复生护盾')+' · '+UNITS[exam?locked[3]:wing].name;
  const tip=exam ? '等两位统帅在同路交出奥义，再从弱侧过桥。留一张低费牌接住突袭。'
    : h ? '分散后排避开火柱。凤凰第一次倒下时，集中攻击地面的卵，三秒内打破它。'
    : '避开龙息正面，派突袭兵绕到侧面先解决怀特，防止她唤回刚阵亡的主力。';
  return {...plan, deck, rival:{id:exam?4:h?5:2, leader:lead, name, warning, tip}};
}
function compose(plan:ArmyPlan, opts:Selection):ArmyPlan {
  const {seed,boss,f,stage,mode,daily,twins}=opts;
  const motif=plan.deck, campaign=mode==='campaign';
  const roles=campaign && stage<=10 ? chapterPools[f] : ROLE_POOLS[f];
  const easy=campaign&&stage<=2, school=campaign&&(stage===3||stage===4);
  const rand=random(seed^Math.imul(mode==='arena'?1:stage,0x9e3779b1)^(f==='horde'?442:129));
  if(easy)return {...plan,deck:tutorialDeck(f,rand)};
  if(campaign && (stage===11 || stage===12))return trial(plan,f,stage,rand);
  const pinned=[...new Set([boss,daily].filter((k):k is number=>!!k))];
  const candidates=Object.values(roles);
  const required=(pool:number[],d:number[])=>d.some(k=>pool.includes(k));
  const god=f==='horde'?136:244;
  const master=campaign&&stage>=13;
  if(campaign && stage>=5 && stage<=8) {
    const deck=lessonDeck(stage,f,boss,rand);
    if(!healthy(deck))throw new Error('Invalid lesson '+stage+' '+deck);
    return {...plan,deck,rival:{...plan.rival!,leader:boss??god}};
  }
  const dual=campaign && (stage===9 || stage===10);
  if(dual && !pinned.includes(god))pinned.push(god);
  // Arena identity comes from the lead role, never from the original array index.
  const schoolId=mode==='arena'||mode==='practice'||master?plan.rival?.id:undefined;
  // Reserve the school's own mythics before random specialists. The paid
  // boss counts toward the same two slots and is placed in hand last.
  if(schoolId!=null){
    const reds:number[]=DOCTRINES[schoolId][f].filter(k=>UNITS[k].rarity===5);
    if(!boss && (schoolId===2 || schoolId===5))reds.push(FACTION_TRIAL_RED[f]);
    for(const k of [...reds,god,144,145,FACTION_TRIAL_RED[f]]){
      if(pinned.filter(id=>UNITS[id].rarity===5).length===2)break;
      if(!pinned.includes(k))pinned.push(k);
    }
    if(schoolId===6)pinned.push(f==='horde'?150:246);
    // A cheap archer covers the bridge while the guard and healer screen Illidan.
    if(master && schoolId===7){
      for(const k of (f==='horde'?[104,103,142]:[206,204,240]))if(!pinned.includes(k))pinned.push(k);
    }
  }
  const signature=(style:number,k:number)=>{
    const u=UNITS[k];
    switch(style){
      case 0:return roles.dive.includes(k);
      case 1:return u.roleClass==='tank' && u.elixirCost>=4;
      case 2:return u.healerFollow;
      case 3:return u.elixirCost<=3;
      case 4:return u.rarity===5;
      case 5:return u.isFlying;
      case 6:return k===150 || k===246;
      default:return u.elixirCost<=3 && !u.isFlying;
    }
  };
  // Before the skill line opens, use a siege pair to break the defensive
  // line. Echo troops can instead sustain a two-body rotation.
  const joint=campaign && stage>=9 && stage<=12 && opts.armor && opts.caster;
  const echo=!!(plan.mask & (1<<11));
  const siegeWave=joint && !echo && siegeColumn(stage,seed);
  const priority=!joint ? [] : echo ? (f==='horde'?[105]:[])
    : siegeWave ? (f==='horde'?[150,144]:[203,246]) : [];
  const match=(d:number[])=>{
    if(!healthy(d))return false;
    const reds=d.filter(k=>UNITS[k].rarity===5).length;
    if(campaign && stage<=4 && reds>0)return false;
    if(campaign && stage<=8 && (reds>1 || d.filter(k=>UNITS[k].rarity===4).length>1))return false;
    if(dual && reds!==2)return false;
    if(reds>2 || (twins&&reds!==2) || (master && (reds<1||(!twins&&reds<2&&d.filter(k=>UNITS[k].rarity===4).length<2))))return false;
    if(!required(roles.leader,d))return false;
    if(schoolId!=null && (!d.some(k=>signature(schoolId,k)) || (schoolId===4 && reds!==2)))return false;
    if(school && (d.some(k=>UNITS[k].isFlying) ||
       !d.some(k=>UNITS[k].roleClass==='tank' && UNITS[k].elixirCost>=4 && UNITS[k].elixirCost<=5) ||
       !d.some(k=>UNITS[k].canTargetAir && UNITS[k].attackRange>=3 && UNITS[k].elixirCost<=3)))return false;
    if(plan.counter&&opts.caster&&!required(roles.dive,d))return false;
    if(plan.counter&&opts.armor&&!required(roles.caster,d))return false;
    return true;
  };
  const roll=(pool:number[])=>pool[rand(pool.length)];
  let deck:number[]=[];
  // Each deal keeps its doctrine, with fresh specialists and a different draw order.
  for(let attempt=0;attempt<128;attempt++) {
    const d=[...pinned];
    const add=(k:number)=>{
      if(!d.includes(k) && d.length<8 && (schoolId==null || UNITS[k].rarity!==5))d.push(k);
    };
    if(schoolId!=null && schoolId!==4 && schoolId!==6){
      const fav=ROSTER[f].filter(u=>signature(schoolId,u.id)).map(u=>u.id);
      if(fav.length)add(roll(fav));
    }
    if(twins || dual){
      if(!d.some(k=>UNITS[k].rarity===5))add(god);
      if(d.filter(k=>UNITS[k].rarity===5).length<2)add(d.includes(god)?(d.includes(144)?145:144):god);
    }
    const keep=attempt<72 ? 6+rand(2):4;
    const core=shuffle(motif,rand);
    // Rotate the second specialist and periodically draft a fresh supporting cast.
    // The actual raid boss is the only card locked at every rematch.
    if(seed%(siegeWave?13:7)!==3)for(const k of priority)add(k);
    if(!pinned.length && !required(roles.leader,d))add(roll(roles.leader));
    for(const k of core){if(d.length>=keep)break;add(k)}
    for(let i=0;i<16&&d.length<8;i++) {
      const pool=!required(roles.tank,d)?roles.tank
        :plan.counter&&opts.caster&&!required(roles.dive,d)?roles.dive
        :plan.counter&&opts.armor&&!required(roles.caster,d)?roles.caster
        :d.filter(k=>UNITS[k].elixirCost<=3).length<2?roles.cycle
        :candidates[rand(candidates.length)];
      add(roll(pool));
    }
    if(match(d)){
      if(attempt<48 && siegeWave && !d.some(k=>UNITS[k].buildingOnly))continue;
      deck=d;break;
    }
  }
  if(!deck.length){
    // Deterministic constrained fallback for unusual custom raid leaders.
    const d=[...pinned];
    const add=(k:number)=>{if(!d.includes(k)&&d.length<8)d.push(k)};
    if(schoolId!=null){
      // Keep a cheap signature plus tank, dive, magic and anti-air on a bad draw.
      const support=f==='horde'?[102,117,111,103,144,122,150,104]:[202,217,213,204,144,247,246,206];
      if(!d.some(k=>signature(schoolId,k)))add(support[schoolId]);
      for(const k of (f==='horde'?[103,108,102,104,105,101]:[204,207,202,206,201,205]))add(k);
    } else if(school)add(f==='horde'?134:245);
    else if(!d.some(k=>UNITS[k].rarity===5))add(god);
    if((master||twins||dual)&&d.filter(k=>UNITS[k].rarity===5).length<2)add(d.includes(god)?144:god);
    for(const k of (f==='horde'?[117,102,108,104,101,school?109:122,110,105]:[217,202,207,206,201,school?210:247,215,205]))add(k);
    deck=d;
  }
  if((schoolId!=null || (campaign && stage>=3 && stage<=10)) && !match(deck))throw new Error('Illegal campaign roster '+stage+' '+deck);
  const start=shuffle(deck,rand);
  const place=(id:number|undefined,slot:number)=>{
    if(!id)return;
    const pos=start.indexOf(id);
    if(pos>=0)[start[slot],start[pos]]=[start[pos],start[slot]];
  };
  if(school || (campaign&&stage>=21)) {
    place(start.find(k=>UNITS[k].roleClass==='tank' && UNITS[k].elixirCost>=4 && k!==boss),0);
    place(start.find(k=>UNITS[k].canTargetAir && UNITS[k].attackRange>=3 && UNITS[k].elixirCost<=3),3);
    place(start.find(k=>UNITS[k].spawnCount===2 && !UNITS[k].isFlying),1);
  }
  if(schoolId!=null)place(start.find(k=>signature(schoolId,k)),DOCTRINES[schoolId].open);
  if(opts.firstArena && schoolId!=null) {
    // Scout with a cheap visible ground unit. Retain the same eight cards
    // and reserve the doctrine's assassin for the counterpush.
    const front = start.find(k=>{
      const u=UNITS[k];
      return u.elixirCost<=3 && !u.isFlying && !u.assassinDash && !u.buildingOnly && !u.chargeTrait;
    });
    place(front,DOCTRINES[schoolId].open);
  }
  if(boss)place(boss,2);
  // The boss owns slot 2. Keep a two-cost archer ready for the first
  // intercept so the ambush can save elixir for Illidan or the boss.
  if(master && schoolId===7 && boss){
    if(boss!==145)place(145,1);
    place(f==='horde'?104:206,3);
  }
  const rival=plan.rival;
  if(!rival)return {...plan,deck:start};
  const leader=boss??daily??(schoolId===7?145:undefined)??start.filter(k=>roles.leader.includes(k)).sort((a,b)=>UNITS[b].rarity-UNITS[a].rarity)[0];
  // Scout the actual eight. A threat in the opening hand matters more than a
  // similar option at the bottom of the deck. Never advertise a missing unit.
  const formations=[
    {id:6,label:'攻城抢塔',test:(k:number)=>UNITS[k].buildingOnly},
    {id:5,label:'空袭绕阵',test:(k:number)=>UNITS[k].isFlying},
    {id:2,label:'持续治疗',test:(k:number)=>UNITS[k].healerFollow},
    {id:0,label:'突袭切后',test:(k:number)=>roles.dive.includes(k)},
    {id:7,label:'魔法破甲',test:(k:number)=>UNITS[k].attackType==='magic' && !UNITS[k].buildingOnly},
    {id:1,label:'重装推进',test:(k:number)=>roles.tank.includes(k)},
    {id:3,label:'低费轮转',test:(k:number)=>roles.cycle.includes(k)},
  ];
  const present=formations.map(f=>({...f,slot:start.findIndex(f.test)}))
    .filter(f=>f.slot>=0).sort((a,b)=>a.slot-b.slot);
  const head=present.find(f=>f.id===schoolId)??present.find(f=>f.id!==3)??present[0];
  const next=present.find(f=>f!==head && f.id!==3)??present.find(f=>f!==head)!;
  const focus=campaign && stage>=9 && stage<13;
  const label=DOCTRINES[head.id];
  const name=dual?(stage===9?'双红毕业前哨':'双红毕业终考'):focus?(head.id===7?'破甲法师团':label.name):rival.name;
  if(master)return {...plan,deck:start,rival:{...rival,leader}};
  const tip=focus && [2,5,6].includes(head.id)?examTips[head.id]:rival.tip;
  return {...plan,deck:start,rival:{...rival,leader,name,tip,warning:(dual?'双红压阵':head.label)+' · '+(dual?head.label:next.label)}};
}

export function firstAllianceDuel(s:PlayerStore,mode:string,stage:number){
  return mode==='arena' && stage===1 && s.faction==='alliance' && !s.army.ladderRuns && s.army.rating<150;
}

export function opponent(s:PlayerStore,mode:string,stage:number,foe:FactionId,tier:number,daily?:ReturnType<typeof dailyBounty>,seed?:number,customBoss?:number): ArmyPlan & {variant:number} {
  const plan=strategy(s,mode,stage,foe,tier,daily);
  const boss=mode==='boss_raid' || (mode==='campaign' && stage%5===0)
    ? (mode==='boss_raid'?customBoss:undefined) ?? RAID_BOSSES[s.faction][Math.max(0,Math.floor(stage/5)-1)%6] : undefined;
  const key=(seed??s.data.matchVariant)>>>0;
  const firstArena=firstAllianceDuel(s,mode,stage);
  const twins=daily?.rule.id==='bridges' || (mode==='campaign' && campaignLaw(stage)?.id==='bridges');
  const selection={firstArena,boss,f:foe,mode,stage,...(plan.counter?threats(s):{caster:false,armor:false}),daily:daily?.rival.leader,twins};
  for(let n=0;;n++){
    const variant=(key+Math.imul(n,0x7f4a7c15))>>>0;
    const drawn=compose(plan,{...selection,seed:variant});
    if(seed!=null || n>=16 || !s.data.lastOpponents.includes(drawn.deck.slice().sort().join()))return {...drawn,variant};
  }
}
export function arenaRival(s:PlayerStore){
  return opponent(s,'arena',1,opposite(s.faction),0).rival!;
}
export function campaignIntel(s:PlayerStore,stage:number){
  return stage<3?undefined:opponent(s,'campaign',stage,opposite(s.faction),0).rival;
}

// Describe the actual draw, including a rematch's changed support cards.
export function counterBrief(deck:readonly number[]) {
  const units=deck.map(id=>UNITS[id]);
  if(deck.includes(150) || deck.includes(246))return '💣重炮攻城 · 近战绕后拆炮';
  if(units.filter(u=>u.isFlying).length>=2)return '🪽多路空袭 · 留射手或法师防空';
  const count=(armor:string)=>units.filter(u=>u.armorType===armor).length;
  const heavy=count('heavy'), light=count('light');
  if(count('medium')>Math.max(heavy,light))return '⚔中甲密集 · 普通攻击 140%';
  if(heavy>=light)return '🛡重甲前排 · 魔法破甲 135%';
  return (units.some(u=>u.assassinDash)?'轻甲切后':'轻甲居多')+' · 穿刺 150% 减速';
}
