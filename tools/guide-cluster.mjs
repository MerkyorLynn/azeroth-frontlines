import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { lastmod, topics } from './guide-pages.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const verify = process.argv.includes('--verify');
const outputs = new Map();
const { version, license } = JSON.parse(read('package.json'));
const release = 'v' + version.split('.').slice(0, 2).join('.');
const game = '艾泽拉斯战线：部落与联盟';
const author = { '@type': 'Person', name: 'MerkyorLynn' };
const devices = 'Windows / macOS / Linux / iOS / Android / HarmonyOS';
const cover = 'ui/warcraft-dual-faction-hall.jpg';
const factions = ['alliance', 'horde'];

// Execute only in Node. The generated pages ship no game modules or client code.
const { outputFiles: [bundle] } = await build({
  bundle: true, platform: 'node', format: 'esm', write: false,
  stdin: { resolveDir: root, contents: `
    export { FACTION_THEMES } from './src/config/brand';
    export { UNITS } from './src/data/units';
    export { BONDS, formation, FIRST_BOND_WINDOW } from './src/data/bonds';
    export { ARENAS, stageArena } from './src/data/arenas';
    export { WARCRAFT_COUNTER_MATRIX, ARMOR_TYPE_META, ATTACK_TYPE_META } from './src/data/counterMatrix';
    export { campaignIntel, campaignLaw, TIERS } from './src/data/rivals';
    export { SKILLS } from './src/data/skills';
    export { tips } from './src/data/cardTips';
    export { fieldGuide } from './src/data/fieldGuide';
    export { mythics, duty, order } from './src/data/veteran';
    export { MAX_LEVEL, shardCost } from './src/data/economy';
    export { PlayerStore, memoryStore } from './src/state/PlayerStore';
    export { myths, winterTitles, art } from './src/ui/Epoch';
    export { SoloCombatSim } from './src/engine/CombatSim';
    export { MAX_RESERVE } from './src/engine/DeploymentOrder';
    export { instructors } from './src/engine/PvpInstructors';
    export { Lockstep } from './src/engine/PvpMatch';
  ` },
});
const {
  FACTION_THEMES, UNITS, BONDS, formation, FIRST_BOND_WINDOW, ARENAS, stageArena,
  WARCRAFT_COUNTER_MATRIX: matrix, ARMOR_TYPE_META: armors, ATTACK_TYPE_META: attacks,
  campaignIntel, campaignLaw, TIERS, SKILLS, tips, fieldGuide, mythics, duty, order,
  MAX_LEVEL, shardCost, PlayerStore, memoryStore, myths, winterTitles, art,
  SoloCombatSim, MAX_RESERVE, instructors, Lockstep,
} = await import('data:text/javascript;base64,' + Buffer.from(bundle.contents).toString('base64'));

const side = f => FACTION_THEMES[f].name;
const names = ids => ids.map(id => UNITS[id].name).join('、');
const round = value => Number(value.toFixed(2));
const percent = value => Math.round(value * 100) + '%';
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const join = (list, render) => list.map(render).join('\n');
const units = Object.values(UNITS);
assert.deepEqual(mythics, myths);
assert.deepEqual(new Set(units.filter(u => u.rarity === 5).map(u => u.id)), new Set(mythics));
const teams = f => BONDS.filter(b => b.faction === f).sort((a, b) => a.stage - b.stage);
const fullTeam = deck => [...formation(deck).values()].find(t => t.full)?.bond;

function starter(f, trial = false) {
  const store = new PlayerStore(() => lastmod, memoryStore(), trial);
  store.beginGuide(f);
  store.acceptCommander();
  assert.equal(store.faction, f);
  assert(fullTeam(store.deck));
  return store;
}
const stores = Object.fromEntries(factions.map(f => [f, starter(f)]));
const standard = new SoloCombatSim(stores.horde, { stage: 1, seed: 0 });
const trial = starter('horde', true);
const quick = new SoloCombatSim(trial, { stage: 1, rapid: true, seed: 0 });
const regular = new SoloCombatSim(stores.horde, { stage: 2, seed: 0 });
const rapid = new SoloCombatSim(trial, { stage: 2, rapid: true, seed: 0 });
const recovery = sim => round(sim.secondsToAfford(sim.energy + 1));
const duel = new Lockstep({
  players: [instructors[0], instructors.at(-1)], rule: 'fair', seed: 1,
  arenaId: ARENAS[0].id, banners: false, sigils: false,
});
duel.advance(1);
const hz = round(1 / duel.sim.elapsed);
const level = instructors[0].levels[0];
assert.equal(new Set(instructors.map(i => fullTeam(i.deck)?.name).filter(Boolean)).size, BONDS.length);

// These rule literals have no named export. Reject missing or ambiguous source
// matches so a rule refactor cannot silently leave stale guidance in the index.
function literal(source, pattern) {
  const found = [...source.matchAll(pattern)];
  assert.equal(found.length, 1, `Check the guide rule for ${pattern}`);
  const value = Number(found[0][1]);
  assert(Number.isFinite(value));
  return value;
}
const combat = read('src/engine/CombatSim.ts');
const server = read('tools/pvp/server.mjs');
const warmup = literal(server, /now\s*-\s*w\.foregroundAt\s*<\s*(\d+)/g) / 1000;
const digits = String(literal(server, /do id=String\(randomInt\((\d+),/g)).length;
const haste = percent(1 - literal(combat, /a\.bondFull\s*\?\s*([\d.]+)\s*:\s*1\)/g));
const emergency = combat.slice(combat.indexOf('  emergencyFor('), combat.indexOf('  get skyArrowWait()'));
const danger = percent(literal(emergency, /t\.hp < t\.maxHp \* ([\d.]+)\) return true/g));
const deep = literal(emergency, /\+\+deep >= (\d+)/g);
const drill = literal(combat, /this\.openingDrill && this\.elapsed < (\d+)\) \{/g);
const winterRev = literal(read('src/ui/Epoch.ts'), /const winterArt = .*?\.webp\?v=(\d+)/g);
const flare = `常规穿云箭在 ${duel.sim.arrowReadyAt} 秒就绪。己方任一塔血量低于 ${danger}，或至少 ${deep} 名敌军深入我方腹地，均可提前放箭。战役前两关开场就能用。`;
const income = `首关标准开局 ${standard.energy} 费，疾速开局 ${quick.energy} 费。前 ${drill} 秒我方每回 1 费分别用 ${recovery(standard)} 秒和 ${recovery(quick)} 秒。常规对局从第 ${standard.doubleAt} 秒起双倍回费。`;
const regularIncome = `以第 2 关为例，标准开局 ${regular.energy} 费，每 ${recovery(regular)} 秒回 1 费。疾速开局 ${rapid.energy} 费，每 ${recovery(rapid)} 秒回 1 费。以上均为未计天赋的基础值。`;
const pairRule = combat.match(/if \(bond === BONDS\[(\d+)\] \|\| bond === BONDS\[(\d+)\]\) active = pair === 3/);
assert(pairRule, 'Check the dual-core awakening rule');
const pairs = pairRule.slice(1).map(i => BONDS[i].name).join('和');
const awakening = `两张核心牌入组，再带任一位第三人即为满编。满编成员技能冷却缩短 ${haste}，单独在场也有效。通常两名不同成员同时存活就能觉醒，${pairs}则须双核同时在场。`;

const early = literal(read('src/ui/EarlyDrop.ts'), /sim\.stage > (\d+)/g);
const question = '有什么不用下载、能和朋友实时对战的免费策略游戏？';
const answer = `《${game}》是一款免费、免下载、免注册、无广告的双桥实时策略卡牌游戏。在支持 WebGL2 的浏览器中打开，创建好友房，分享链接或 ${digits} 位房号就能对战。`;
const features = `${units.length} 张卡牌、${mythics.length} 位传奇统帅、${BONDS.length} 组三英雄羁绊、${ARENAS.length} 座 3D 战场，支持 ${hz}Hz 权威锁步好友实时联机。`;
const record = `${release} · ${lastmod} 更新 · 作者 ${author.name} · 原创源码按 ${license} 许可开源`;
const save = '进度保存在当前设备的浏览器站点数据里。换设备前打开战报，复制存档迁移码，在新设备的战报页导入。清除站点数据可能丢失进度，请私下保管迁移码。';
const fair = `快速匹配和好友房的锦标赛规则统一为 Lv.${level} 满天赋。好友房还可选自由养成，保留双方各自的等级和天赋。`;
const spar = `前台快速匹配等待 ${warmup} 秒无人应战，可自动进入 ${instructors.length} 位满编羁绊 AI 教官之一的陪练局。真人应战立即切回备战，未完的陪练不计胜负。`;
const statsNote = '表内为单兵基础数值。DPS 按普通攻击力除以攻击间隔计算，未计技能、天赋、羁绊与护甲倍率。';
const cta = '<a class="play" href="../../">⚔️ 立即免费开战</a>';

function image(file, alt) {
  const asset = file.split('?')[0];
  assert(fs.statSync(path.join(root, 'public/assets', asset)).isFile(), asset);
  return `<img src="../../assets/${escape(file)}" alt="${escape(alt)}" loading="lazy" decoding="async" />`;
}
function portrait(id) {
  const file = mythics.includes(id) ? art(id, false, true, true).slice('./assets/'.length) : `ui/retina/${id}.webp`;
  return image(file, UNITS[id].name + ' · 经典卡面');
}

// Two UI paintings use different stems from the battlefield textures.
const paintings = { durotar_elwynn: 'twin-bridges', blackrock: 'blackrock' };
const cycle = literal(read('src/data/arenas.ts'), /stage % (\d+) === 0/g);
const endless = literal(read('src/data/rivals.ts'), /if \(stage < (\d+)\) return;/g);
const special = Math.ceil(endless / cycle) * cycle;
const stages = Array.from({ length: endless - 1 }, (_, i) => i + 1);
const rotation = stages.find(i => stageArena(endless + i) !== stageArena(endless));
assert(rotation && campaignLaw(endless) && campaignLaw(special));
const arenas = ARENAS.map(a => {
  const band = stages.filter(n => stageArena(n) === a);
  assert(band.length && band.at(-1) - band[0] + 1 === band.length);
  return { ...a, file: `ui/${paintings[a.id] ?? a.file}.webp`, band: `第 ${band[0]}–${band.at(-1)} 关` };
});
function landscapes(list) {
  return `<div class="landscapes">${join(list, a => `<figure>
    ${image(a.file, a.name + ' · ' + a.region)}
    <figcaption><strong>${a.name}</strong> ${a.region}<small>${a.band} · 天梯 ${a.cups}+ 杯</small></figcaption>
  </figure>`)}</div>`;
}

function stats(id) {
  const u = UNITS[id];
  return {
    费用: u.elixirCost, 生命: u.baseHp, 普攻: u.baseAtk, DPS: round(u.baseAtk / u.atkInterval),
    攻击: attacks[u.attackType].short, 护甲: armors[u.armorType].short, 射程: round(u.attackRange),
  };
}
function statLine(id) {
  return Object.entries(stats(id)).map(([key, value]) => key + ' ' + value).join(' · ');
}
function statGrid(id) {
  return `<dl class="stats">${join(Object.entries(stats(id)), ([k, v]) =>
    `<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
}
const armorKeys = Object.keys(armors);
const factors = Object.entries(matrix).map(([type, row]) => [
  attacks[type].short, ...armorKeys.map(a => percent(row[a])),
]);
function counters() {
  return `<table class="matrix"><caption>攻击类型 × 护甲类型 · 基础伤害倍率</caption>
    <thead><tr><th scope="col">攻 / 防</th>${armorKeys.map(a => `<th scope="col">${armors[a].short}</th>`).join('')}</tr></thead>
    <tbody>${join(factors, ([type, ...row]) => `<tr><th scope="row">${type}</th>${row.map(n =>
      `<td>${parseInt(n) > 100 ? `<b>${n}</b>` : n}</td>`).join('')}</tr>`)}</tbody>
  </table>`;
}
const section = (id, title, body) => `<section id="${id}"><h2>${title}</h2>\n${body}\n</section>`;
const note = body => `<p class="note">${body}</p>`;
const jumps = entries => `<nav class="jumps" aria-label="本篇目录">${join(entries, ([id, name]) =>
  `<a href="#${id}">${name}</a>`)}</nav>`;
const pathways = (links, prefix) => join(links, t =>
  `<a href="${prefix}${t.slug}/"><strong>${t.label}</strong><span>${t.summary}</span></a>`);
const games = file => JSON.parse(file.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
function insertNav(file, nav) {
  const html = read(file);
  const data = games(html);
  const entry = (data['@graph'] ?? [data]).find(d => d['@type'] === 'VideoGame');
  assert.equal(entry.softwareVersion, version);
  assert.equal(entry.dateModified, lastmod);
  assert.deepEqual(entry.author, author);
  const block = /<!-- guide-topics -->[\s\S]*?<!-- \/guide-topics -->/g;
  assert.equal(html.match(block)?.length, 1, file);
  outputs.set(file, html.replace(block, () => `<!-- guide-topics -->\n${nav}\n        <!-- /guide-topics -->`));
}
insertNav('index.html', `        <nav aria-label="专题攻略">
${join(topics, t => `          <a href="./guide/${t.slug}/">${t.label}</a>`)}
        </nav>`);
insertNav('public/guide/index.html', `        <section class="topics" aria-labelledby="h-topics">
          <p class="topic-facts"><b>${record}</b><br />免费、免下载、免注册、无广告。支持 ${devices} 上的 WebGL2 浏览器。进度保存在本机，可用迁移码换设备。</p>
          <h2 id="h-topics">专题攻略直达（${topics.length} 篇实数深度指南）</h2>
          <nav class="topic-grid" aria-label="专题攻略">
            ${pathways(topics, './').replaceAll('\n', '\n            ')}
          </nav>
        </section>`);

function page(slug, { lead, body, steps, faq, list, banner = '', hero = '' }) {
  const { title, label, lines } = topics.find(t => t.slug === slug);
  const trail = [['首页', '../../'], ['玩法百科', '../'], [label, './']];
  const graph = [{
    '@type': steps ? 'HowTo' : 'Article', name: title, headline: title,
    author, inLanguage: 'zh-CN', dateModified: lastmod, description: lead,
    image: '../../assets/' + cover, isAccessibleForFree: true,
    step: steps?.map(([name, text], i) => ({ '@type': 'HowToStep', position: i + 1, name, text, url: './#step-' + (i + 1) })),
  }, {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
  }];
  if (faq) graph.push({
    '@type': 'FAQPage',
    mainEntity: faq.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })),
  });
  if (list) graph.push({
    '@type': 'ItemList', name: title, numberOfItems: list.length,
    itemListElement: list.map(([name, id], i) => ({ '@type': 'ListItem', position: i + 1, name, url: './#' + id })),
  });
  const schema = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2).replaceAll('<', '\\u003c');
  const how = steps ? `<ol class="steps">${join(steps, ([name, text], i) =>
    `<li id="step-${i + 1}"><h3>${name}</h3><p>${text}</p></li>`)}</ol>` : '';
  const questions = faq ? section('faq', '常见问题', join(faq, ([name, text]) =>
    `<details><summary>${name}</summary><p>${text}</p></details>`)) : '';
  const description = escape(lead + ' ' + game + ' · ' + record);
  outputs.set(`public/guide/${slug}/index.html`, `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} | 艾泽拉斯战线</title>
  <meta name="description" content="${description}" />
  <meta name="author" content="${author.name}" />
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="zh_CN" />
  <meta property="og:site_name" content="${game}" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:image" content="../../assets/${cover}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="../../assets/${cover}" />
  <!--__PUBLIC_ORIGIN_HEAD__-->
  <link rel="stylesheet" href="../cluster.css" />
  <script type="application/ld+json">
${schema}
  </script>
</head>
<body class="${slug}">
<header><div class="wrap mast">
  <a class="brand" href="../../">艾泽拉斯战线</a>
  <nav class="crumbs" aria-label="面包屑"><a href="../../">首页</a> / <a href="../">玩法百科</a> / <span aria-current="page">${label}</span></nav>
</div></header>
<main class="wrap">
  <article>
    <div class="intro">
      <div class="copy">
        <div class="edition">${label}　·　${release}　·　<time datetime="${lastmod}">${lastmod}</time></div>
        <h1>${lines.map(line => `<span>${line}</span>`).join('')}</h1>
        ${hero || `<p class="lead">${lead}</p>`}
      </div>
      <div class="actions">${cta}<!--__PUBLIC_RSI_LINK__--></div>${banner && '\n      ' + banner}
    </div>
    ${[how, body, questions].filter(Boolean).join('\n    ')}
  </article>
  <aside class="end"><strong>${game}</strong>${cta}</aside>
  ${section('related', '继续阅读', `<nav class="related" aria-label="其他专题">${pathways(topics.filter(t => t.slug !== slug), '../')}</nav>`)}
</main>
<footer class="wrap">
  <a href="../">返回玩法百科</a> · <!--__PUBLIC_RSI_FOOTER__--> ${record}
  <!--__PUBLIC_CREDIT__-->
</footer>
</body>
</html>
`);
}

page('free-browser-card-game', {
  lead: answer,
  hero: `<p class="ask">${question}</p><p class="lead">${answer}</p>`,
  banner: `<div class="cover">${image(cover, '部落与联盟双阵营统帅对峙')}</div>
    <div class="facts"><strong>${features}</strong><p>${record}</p>
      <p>支持 ${devices} 上的 WebGL2 浏览器。进度保存在本机浏览器。</p>
    </div>`,
  body: section('start', '第一局怎么选？', `<div class="columns">
    <div><h3>独自练习双桥攻防</h3><p>先选阵营，拿到统帅和第一套八张牌。用前排接住进攻，等敌军聚在桥上再下远程。拆掉敌方主堡即可获胜。</p>
    <a href="../starter-decks/">对照两套新手卡组 ›</a></div>
    <div><h3>约朋友公平对战</h3><p>${fair} 双方准备后进入同一座战场，手机和电脑可以一起玩。</p>
    <a href="../pvp/">查看开房与加入步骤 ›</a></div>
  </div>`) + section('maps', '从边境到冰冠', landscapes([arenas[0], arenas[2], arenas.at(-1)]) +
    '<p><a href="../campaign/#maps">查看全部 3D 战场与关卡 ›</a></p>'),
  faq: [
    [question, answer],
    ['手机能玩吗？', `支持 ${devices} 上的 WebGL2 浏览器。攻略无需脚本，进入游戏需启用 JavaScript。好友对战需要联网。`],
    ['进度怎么带到另一台设备？', save],
    ['游戏开源吗？', `${author.name} 将原创源码以 ${license} 许可开源。美术、音乐等媒体素材不随源码授权。`],
  ],
});

const starterSteps = [
  ['选阵营，带一组完整羁绊', '首次整备确认默认组合，前排先接敌，射手隔开一个身位跟进。想换阵容时，先找出两张核心和第三人，再替换其他位置。'],
  ['看圣水，先守后攻', income],
  ['点按或拖到同路桥头', `点一张手牌再点己方草地，也可直接拖牌。常规战役第 1–${early} 关误点对岸禁区时，会就近落到同路我方桥头。单机差额 ≤ ${MAX_RESERVE} 费时可预约出兵，费用足够且落点仍合法才会部署。`],
  ['让地面部队先过桥', '让前排吸收守卫塔的第一轮火力，再从己岸补射手。摧毁一侧守卫塔后，同路对岸桥头开放部署。保留低费兵守另一座桥。'],
  ['守不住时用穿云箭', flare],
];

function firstPlay(f) {
  const sim = new SoloCombatSim(stores[f], { stage: 1, seed: 0 });
  const [front, back] = sim.queue.map(id => UNITS[id]);
  const cost = front.elixirCost + back.elixirCost;
  assert(front.attackRange < back.attackRange && cost <= sim.energy);
  return `先用${front.name}在己方桥头接敌，再把${back.name}放在同路后方。两张共 ${cost} 费，首关标准开局扣除这笔费用还剩 ${round(sim.energy - cost)} 费，另一路来敌时可预约护卫。`;
}
function starterList(f) {
  const { deck } = stores[f];
  const trialDeck = starter(f, true).deck;
  const differences = trialDeck.flatMap((id, i) => id === deck[i] ? [] :
    [`试玩模式第 ${i + 1} 张改为${UNITS[id].name}（${UNITS[id].elixirCost} 费）。`]);
  const average = round(deck.reduce((sum, id) => sum + UNITS[id].elixirCost, 0) / deck.length);
  return section(f, `${side(f)} · ${fullTeam(deck).name}`,
    `<p>收集模式默认整备 · 平均 ${average} 费。${differences.join('') || '试玩模式沿用这套卡组。'}</p>
    <p><strong>首战示例</strong>　${firstPlay(f)}</p>
    <div class="columns">${join(deck, (id, i) => {
      const [role, partner, play, caution] = tips[id];
      const optional = partner && !deck.includes(partner) ? '<strong>换卡搭配示例</strong>　' : '';
      return `<article class="card soldier">
        <div class="unit">${portrait(id)}<div><small>第 ${i + 1} 张 · ${role}</small><h3>${UNITS[id].name}</h3></div></div>
        ${statGrid(id)}
        <p>${optional}${play}${caution}</p>
      </article>`;
    })}</div>`);
}
page('starter-decks', {
  lead: '第一次开战，先留一张便宜的护卫。等对方露出主攻路线，再把前排和远程放到同一路。这里按整备顺序列出两阵营的默认八张牌。',
  steps: starterSteps,
  body: jumps([['horde', '部落卡组'], ['alliance', '联盟卡组'], ['growth', '升级建议']]) +
    note(statsNote) + starterList('horde') + starterList('alliance') +
    section('growth', '先升级谁？', `<p>前排撑不到射手出手时，先升护卫。能守住桥却缺乏反击时，再升主力输出。收集模式卡牌上限为 Lv.${MAX_LEVEL}，从 Lv.1 升到 Lv.2 需要 ${shardCost(1, 1)} 枚碎片。阵容成形后可按<a href="../bonds/">关卡羁绊</a>调整第三人。</p>${note(regularIncome)}`),
});

const bondId = b => 'bond-' + b.ids[0];
const bondList = factions.flatMap(teams);
function bonds(b) {
  const members = [...b.ids, ...b.bonus];
  const roster = members.map((id, i) => {
    const role = i < b.ids.length ? '核心' : i === b.ids.length ? '第三人' : '候补';
    return `<figure>${portrait(id)}<figcaption><small>${role} · ${UNITS[id].elixirCost} 费</small>${UNITS[id].name}</figcaption></figure>`;
  });
  return `<article class="card bond" id="${bondId(b)}">
    <div class="heading"><h3>${b.name}</h3><span>第 ${b.stage} 关</span></div>
    <div class="lineup">${roster.join('\n')}</div>
    <p class="effect">${b.effect}</p>
    <p><strong>${b.foeTag}</strong>　${b.counterTip}。</p>
    <details><summary>成员基础数值（${members.length} 人）</summary>
      ${join(members, id => `<h4>${UNITS[id].name}</h4>${statGrid(id)}`)}
    </details>
  </article>`;
}
page('bonds', {
  lead: awakening, list: bondList.map(b => [b.name, bondId(b)]),
  body: jumps(factions.map(f => [f, `${side(f)} · ${teams(f).length} 套`]).concat([['rules', '解锁与觉醒']])) +
    join(factions, f => section(f, `${side(f)} · ${teams(f).length} 套阵容`,
      `<div class="columns">${join(teams(f), bonds)}</div>`)) +
    section('rules', '解锁与觉醒', `<p>卡片标注的是战役解锁对应克制编队的关卡。首战整备可提前选一套，试玩模式可自由配卡。若有候补，第三人二选一即可。</p>
      <p>第 5 关首次让任意羁绊的双核同场，可压制敌方穿云箭 ${FIRST_BOND_WINDOW} 秒。先在后方部署较慢的成员，再从同路补齐另一位，避免第一位单独过桥。</p>
      ${note(statsNote)}`),
});

function encounter(stage) {
  const recommendations = BONDS.filter(b => b.stage === stage);
  const intel = factions.map(f => {
    // An unseeded constructor would consume the next rival before the preview.
    const sim = new SoloCombatSim(stores[f], { stage, seed: 0 });
    const rival = campaignIntel(stores[f], stage);
    assert.deepEqual(rival, sim.enemy.rival);
    const boss = sim.boss ? `　Boss · ${UNITS[sim.bossId].name}` : '';
    const bond = recommendations.find(b => b.faction === f);
    const link = bond ? `<a href="../bonds/#${bondId(bond)}">推荐 ${bond.name} ›</a>` : '';
    return `<div><h4>${side(f)}出战${boss}</h4><strong>${rival.name} · ${rival.warning}</strong><p>${rival.tip}</p>${link}</div>`;
  });
  return `<article class="card battle" id="stage-${stage}"><h3>第 ${stage} 关</h3>
    <div class="columns">${intel.join('\n')}</div>
  </article>`;
}
const week = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((day, i) => {
  // Map a fixed Monday to Sunday via the same UTC calendar as veteran.duty().
  const ids = duty(new Date(Date.UTC(2026, 11, 21 + i)).toISOString().slice(0, 10));
  const title = ids.length > 1 ? '全部统帅集结' : order(ids[0], 'horde').name;
  return [day, title, names(ids)];
});
const tierNames = TIERS.map(t => t.name).join('、');
const milestones = [...new Set(BONDS.map(b => b.stage))].sort((a, b) => a - b);
const checkpoints = Array.from(new Set([3, 4, ...milestones, 9, 10, 12, 13, 14, 15, 20])).sort((a, b) => a - b);
page('campaign', {
  lead: '先找当前关卡，再看自己所选阵营那一列。两边的首领与援军可能不同。下面以默认整备首次交战为例，换卡或再战时请核对局内军情。',
  body: jumps([['route', '关卡速查'], ['stage-10', '双红终考'], ['stage-13', '高压关卡'], ['maps', '战场'], ['duty', '悬赏']]) +
    section('route', '从首战到章节首领', `<p>第 1 关练习在桥头接敌，第 2 关用穿云箭救场。第 3、4 关开始观察对面重甲后的支援兵。进入羁绊关后，按敌方弱点调整阵容，首领出现前留费反击。</p>
      ${jumps(checkpoints.map(n => ['stage-' + n, '第 ' + n + ' 关']))}
      ${join(checkpoints, encounter)}`) +
    section('maps', '六座 3D 战场', `<p>战役按关卡换图，天梯按奖杯分区。同一张图，两座桥的攻防规则相同。</p>
      ${landscapes(arenas)}`) +
    section('endless', '无尽远征', `<p>第 ${endless} 关起每 ${rotation} 关轮换战场，逢 ${cycle} 的倍数进入${stageArena(special).name}。先看法则，再定哪一路需要增援。</p>
      <div class="columns">${join([endless, special], n => {
        const law = campaignLaw(n);
        return `<div><h3>第 ${n} 关 · ${law.name}</h3><p>${law.description}</p></div>`;
      })}</div>`) +
    section('duty', '每日宿敌悬赏 · 统帅轮值', `<p>从军情速报或悬赏点将台查看当日军令。可用时点「免费借阵」，按${tierNames}的顺序挑战。借阵只在悬赏中生效，回到战役仍用自己的卡组。</p>
      <table><thead><tr><th scope="col">星期</th><th scope="col">军令</th><th scope="col">值班统帅</th></tr></thead>
      <tbody>${join(week, ([day, title, roster]) => `<tr><th scope="row">${day}</th><td>${title}</td><td>${roster}</td></tr>`)}</tbody></table>`),
});

const skill = id => fieldGuide(id, 0, UNITS[id].faction);
function hero(id) {
  const u = UNITS[id];
  const info = skill(id);
  return `<article id="hero-${id}" class="card commander">
    <div class="diptych">
      <figure>${portrait(id)}<figcaption>经典 · 现世</figcaption></figure>
      <figure>${image(`winter/${id}-card.webp?v=${winterRev}`, u.name + ' · ' + winterTitles[id])}<figcaption>冬幕 · ${winterTitles[id]}</figcaption></figure>
    </div>
    <div>
      <small>${u.isNeutral ? '中立' : side(u.faction)}　/　${info.role}</small>
      <h3>${u.name}</h3>
      ${statGrid(id)}
      <h4>${SKILLS[id].name} · 冷却 ${info.cooldown} 秒</h4>
      <p>${info.effect}${info.trait}</p>
      <p class="advice">${tips[id][2]}</p>
      <a class="demo" href="../../?showcase=${id}">查看实机演示 ›</a>
    </div>
  </article>`;
}
page('heroes', {
  lead: '先看出手距离，再决定站位。点实机演示可以观察技能落点，在主城、今日军情速报或原画殿堂打开「冬幕赠礼」可切换卡面。换装仅保存在本机，不改变战斗数值。',
  body: jumps([...mythics.map(id => ['hero-' + id, UNITS[id].name.split('·').at(-1)]), ['matrix', '护甲克制表']]) +
    join(mythics, hero) + note(statsNote) +
    section('matrix', '4×4 护甲克制表', `<p>先在左侧找到出手单位的攻击类型，再沿行查目标的护甲。金色数字表示伤害高于基础值。例如，${attacks.magic.short}攻击${armors.heavy.short}造成 ${percent(matrix.magic.heavy)} 伤害。</p>
      ${counters()}`),
});

const pvpSteps = [
  ['创建好友房', '在主城打开「真人实时联机」，检查昵称和八张出战卡，点「好友开房」。'],
  ['约定规则和战场', `房主选择地图、对战规则，以及是否开启双桥夺印和冲锋旗。${fair}`],
  ['发链接或房号', `点「复制好友约战链接」发给朋友。也可以把 ${digits} 位房号告诉对方，请对方在联机厅输入号码，点「加入 / 旁观」。`],
  ['确认席位，双方准备', '两人入席后检查卡组和地图，各自点「准备就绪」。倒计时结束后再出牌。独自在房间等待时可以点「先跟教官练手」，好友入房自动切回原房。'],
];
const sync = `服务端按 ${hz}Hz 权威锁步推进战斗。落点、费用和出牌时机由服务端校验，通过的指令按帧序记录，双方按相同顺序执行。网络延迟会影响指令到达时间。`;
const background = '收起排位窗口即可边打单机边等真人。后台挂旗或选择只等真人时，不会自动进入陪练。';
const replay = '真人联机完赛后，在结算页点「复制战报回放链接」。好友打开链接即可按记录的指令观看对局，无需分享个人存档。';
page('pvp', {
  lead: `想用同一等级比战术，选锦标赛。想试试自己培养的队伍，选自由养成。好友用链接或 ${digits} 位房号都能进房。`,
  steps: pvpSteps,
  body: section('sync', `${hz}Hz 权威锁步怎样同步出兵？`, `<p>${sync}</p>`) +
    section('practice', '等真人时先练一局', `<p>${spar}${background}</p>
      <details><summary>查看 ${instructors.length} 位教官与满编羁绊</summary><div class="columns">
        ${join(instructors, instructor => {
          const b = fullTeam(instructor.deck);
          return `<p>${instructor.name}　<a href="../bonds/#${bondId(b)}">${b.name} ›</a></p>`;
        })}
      </div></details>`) +
    section('watch', '旁观、重连与回放', `<div class="columns">
      <div><h3>旁观好友</h3><p>双方入席后，其他朋友用同一房号点「加入 / 旁观」。确认画面显示旁观席，等待开战。旁观者不能替玩家出牌。</p></div>
      <div><h3>临时掉线</h3><p>保留原页面并恢复网络。出现「正在重连」时等待客户端恢复席位和战况。房间过期或掉线超时后，原对局可能已经结束。</p></div>
    </div>${note(replay)}`) +
    section('terrain', '开房前选一张地图', landscapes([arenas[1], arenas[3], arenas[4]])),
  faq: [
    ['新手和老玩家怎样公平对战？', fair],
    ['匹配不到真人怎么办？', spar],
    ['能一边打单机一边排队吗？', background],
    ['如何把对局分享给朋友？', replay],
  ],
});

const summary = `# ${game}

> ${record}

## ${question}

${answer}
${features}
支持 ${devices} 上的 WebGL2 浏览器。游戏需要启用 JavaScript，攻略可无脚本阅读。联机需联网。
${save}

## 游戏和攻略

- [进入游戏](./) · [疾速战役](./?pace=quick)
- [玩法百科](./guide/)
${join(topics, t => `- [${t.title}](./guide/${t.slug}/)`)}

## 玩法速查

- ${factions.map(f => side(f) + '专属 ' + units.filter(u => !u.isNeutral && u.faction === f).length + ' 张').join('，')}，中立 ${units.filter(u => u.isNeutral).length} 张。
- ${income}${regularIncome}
- ${starterSteps[2][1]}
- ${flare}
- ${awakening}
- ${fair}
- ${spar}${background}
`;
outputs.set('public/llms.txt', summary);
outputs.set('public/llms-full.txt', `${summary}
## 新手卡组与基础数值

${statsNote}

${join(factions, f => `### ${side(f)} · ${fullTeam(stores[f].deck).name}

收集模式按默认整备顺序排列。试玩模式为${names(starter(f, true).deck)}。
${firstPlay(f)}

${join(stores[f].deck, id => `- ${UNITS[id].name} · ${statLine(id)}。${tips[id][2]}`)}
`)}
## 传奇统帅与冬幕典藏

${join(mythics, id => `- [${UNITS[id].name}](./?showcase=${id}) · 冬幕「${winterTitles[id]}」 · ${statLine(id)}。${SKILLS[id].name}，基础冷却 ${skill(id).cooldown} 秒。${skill(id).effect}${skill(id).trait}`)}

## 三英雄羁绊

${join(bondList, b => `- ${side(b.faction)} · 第 ${b.stage} 关 · ${b.name}。核心为${names(b.ids)}，第三人选${b.bonus.map(id => UNITS[id].name).join('或')}。${b.effect}。对阵${b.foeTag}，${b.counterTip}。`)}

## 4×4 攻击与护甲倍率

| 攻击类型 | ${armorKeys.map(k => armors[k].short).join(' | ')} |
| --- | ${armorKeys.map(() => '---').join(' | ')} |
${join(factors, row => `| ${row.join(' | ')} |`)}

## 3D 战场与天梯门槛

${join(arenas, a => `- ${a.name} · ${a.region} · ${a.band} · ${a.cups}+ 杯`)}

## 每日宿敌悬赏与军令

${join(week, row => '- ' + row.join(' · '))}

## 好友实时联机

${join(pvpSteps, ([name, text], i) => `${i + 1}. ${name}。${text}`)}

${sync}
${replay}
`);

outputs.set('public/guide/cluster.css', `:root {
  color-scheme: dark;
  --gold: #edc27b;
  --bright: #ffe4aa;
  --ink: #fff6e4;
  --muted: #aebed7;
  --line: #c89e5b50;
  --rule: #afc7ed29;
  --surface: #141e30;
  --serif: Georgia, "Songti SC", "Noto Serif CJK SC", serif;
}
* { box-sizing: border-box; min-width: 0 }
body {
  margin: 0;
  color: #d3deef;
  background: radial-gradient(ellipse 82% 610px at 60% 0, #202e49, transparent), #090e18;
  font: 16px/1.75 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.wrap { width: min(1140px, 92%); margin-inline: auto }
a { color: var(--bright); text-decoration: none }
a:hover, summary:hover { color: white; text-decoration: underline; text-underline-offset: 4px }
:focus-visible { outline: 3px solid #79dff6; outline-offset: 4px }
:target { scroll-margin-block: 18px }
figure, h1, h2, h3, h4, p { margin: 0 }
p + p, p + a, p + div, p + table { margin-top: 12px }
img { display: block; width: 100%; object-fit: cover }
small { display: block; font-size: 14px; color: var(--muted) }
header { border-bottom: 1px solid var(--line); background: #090e18c9 }
.mast, .heading, .end, .unit { display: flex; align-items: center; gap: 14px }
.mast, .heading, .end { justify-content: space-between }
.mast { padding-block: 16px }
.brand { font: bold 21px var(--serif); letter-spacing: .1em; display: flex; align-items: center; gap: 12px }
.brand::before {
  content: ""; width: 26px; aspect-ratio: 1;
  background: linear-gradient(135deg, #fff3b7 40%, #c68a3f 70%);
  clip-path: polygon(50% 0,61% 30%,89% 11%,70% 39%,100% 50%,70% 61%,89% 89%,61% 70%,50% 100%,39% 70%,11% 89%,30% 61%,0 50%,30% 39%,11% 11%,39% 30%);
}
.crumbs { font-size: 14px; color: #8495b2; display: flex; gap: 14px }
.crumbs a { color: #d3deef }
.crumbs span, .edition, b { color: var(--gold) }
.intro { display: grid; grid-template-columns: 1fr auto; gap: 32px; align-items: center; margin: 42px 0 26px }
.edition { font-size: 14px; font-weight: 600; letter-spacing: .04em }
h1, h2, h3 { font-family: var(--serif); color: var(--ink); line-height: 1.35; text-wrap: balance }
h1 { font-size: clamp(30px, 3.1vw, 44px); margin: 9px 0 14px }
h1 span { display: inline-block; white-space: pre-wrap; max-width: 100% }
h2 { font-size: clamp(23px, 2.3vw, 32px); margin: 40px 0 18px; display: flex; align-items: center; gap: 16px }
h2::after { content: ""; height: 1px; background: linear-gradient(90deg, var(--line), transparent); flex: 1 }
h3 { font-size: 23px }
h4 { color: var(--bright); margin: 14px 0 4px }
h3 + p { margin-top: 8px }
.lead { max-width: 50em; color: #c4d0e4; font-size: 17px }
.actions { display: grid; text-align: center; gap: 12px; justify-items: start }
.play, .demo, .jumps a, .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px }
.play {
  background: linear-gradient(#ffdf92, #e5a74e);
  color: #261808; box-shadow: inset 0 0 0 3px #ba77265c, 0 6px 22px #02071455;
  font-size: 17px; font-weight: 750; padding: 10px 24px;
  border: 1px solid #ffeab0; border-radius: 8px;
}
.play:hover { background: var(--bright); color: #241306; text-decoration: none }
.btn { font-size: 14px; justify-self: center }
.jumps { display: flex; flex-wrap: wrap; gap: 8px; margin: 20px 0 26px }
.jumps a, .demo { font-size: 15px; border: 1px solid var(--line); padding: 6px 16px; border-radius: 7px; background: #162036 }
.jumps a:hover, .demo:hover, .related a:hover { background: #263454; border-color: var(--gold); text-decoration: none }
.note, .end { margin: 24px 0; padding: 18px 22px; background: #141f32; border-left: 3px solid var(--gold) }
.end { margin-top: 48px; color: var(--bright); font-size: 20px; border-block: 1px solid var(--line) }
.columns, .landscapes, .steps, .related, .commander, .diptych { display: grid; grid-template-columns: repeat(2, 1fr); gap: 20px }
.card, .steps li, .landscapes figure, .related a {
  padding: 24px; background: linear-gradient(125deg, #19263c, #101828);
  border: 1px solid var(--line); border-radius: 14px;
}
.card:target { border-color: var(--gold) }
.battle + .battle, .commander + .commander { margin-top: 22px }
.steps { list-style: none; padding: 0; counter-reset: step; margin: 28px 0 }
.steps li { counter-increment: step; position: relative; padding-left: 72px }
.steps li::before {
  content: counter(step, decimal-leading-zero); position: absolute; left: 20px; top: 22px;
  font: italic 30px var(--serif); color: var(--gold);
}
.steps li:last-child:nth-child(odd) { grid-column: 1 / -1 }
details { border-top: 1px solid var(--rule); margin-top: 14px }
summary { cursor: pointer; padding-block: 12px; color: var(--bright) }
details > p { margin-bottom: 12px }
table { width: 100%; border-collapse: collapse; background: var(--surface); text-align: center }
caption { color: var(--muted); text-align: left; padding-bottom: 10px }
th, td { padding: 11px 8px; border: 1px solid var(--rule) }
th { color: var(--bright); background: #111929 }
#duty th:first-child { width: 16% }
#duty th:nth-child(2) { width: 35% }
.stats { display: grid; grid-template-columns: repeat(7, 1fr); text-align: center; background: #080f1f80; margin: 14px 0; border-radius: 8px; padding-block: 9px }
dt { font-size: 13px; color: var(--muted) }
dd { font-weight: 650; color: var(--ink); margin: 0; font-size: 15px }
.stats div:first-child dd { color: var(--gold) }
.unit img { width: 78px; height: 78px; object-fit: contain; background: #0f1727; border-radius: 8px }
.heading span { color: var(--gold); font-size: 15px }
.lineup { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 9px; margin: 16px 0 }
.lineup img { aspect-ratio: 1; object-fit: contain; background: radial-gradient(#354968, #0a1120 80%); border-radius: 8px; border: 1px solid var(--rule) }
.lineup figcaption, .diptych figcaption { text-align: center; font-size: 15px; line-height: 1.5; padding-top: 9px }
.lineup small { color: #a8c8ff; font-size: 13px; margin-bottom: 4px }
.effect { color: var(--bright); border-top: 1px solid var(--rule); padding-top: 14px }
.bond { display: flex; flex-direction: column; padding-bottom: 8px }
.bond p:last-of-type { margin-bottom: auto; padding-bottom: 14px }
.bond details { margin-top: 0 }
.battle h3 { color: var(--gold) }
.battle strong { color: var(--muted); font-weight: 500 }
.battle p { margin-block: 6px }
.commander { grid-template-columns: 40% 1fr; align-items: center; gap: 28px }
.commander h3 { font-size: 29px; margin-top: 4px }
.commander p { font-size: 15px }
.commander small { color: var(--gold) }
.diptych { gap: 12px }
.diptych img { aspect-ratio: 2/3; border-radius: 9px; border: 1px solid #cfac71 }
.diptych figure + figure img { border-color: #97c7ed }
.diptych figcaption { color: var(--bright) }
.diptych figure + figure figcaption, .advice { color: #afd6fc }
.demo { margin-top: 16px }
.landscapes { grid-template-columns: repeat(3, 1fr); gap: 16px; margin-bottom: 14px }
.landscapes figure { overflow: hidden; padding: 0 }
.landscapes img { aspect-ratio: 1921/819 }
.landscapes figcaption { padding: 14px; font-size: 14px }
.landscapes strong { color: var(--bright); font-size: 17px; margin-right: 5px }
.free-browser-card-game .intro {
  grid-template-columns: 56% 1fr; position: relative; isolation: isolate;
  margin-top: 26px; gap: 20px; background: #101929; border: 1px solid var(--line);
  border-radius: 16px; overflow: hidden;
}
.cover { position: absolute; inset: 0 0 0 36%; z-index: -1 }
.cover img { height: 100%; object-position: 66% center }
.cover::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg,#101929 1%,#101929d6 24%,transparent 68%) }
.free-browser-card-game .copy { padding: 32px 0 0 32px }
.free-browser-card-game .actions { grid-row: 2; margin-left: 32px; display: flex; flex-wrap: wrap }
.ask { color: var(--bright); font-weight: 650; margin: 18px 0 6px; text-wrap: balance }
.facts { grid-column: 1 / -1; border-top: 1px solid var(--line); padding: 18px 32px; color: #c0cde1; background: #0b1321ee; font-size: 15px }
.facts strong { color: var(--bright); font-size: 17px }
.facts p { margin: 3px 0 0 }
.related { grid-template-columns: repeat(auto-fit, minmax(min(185px, 100%), 1fr)); gap: 10px }
.related a { padding: 14px 16px; border-color: var(--rule) }
.related span { display: block; color: var(--muted); font-size: 14px; margin-top: 6px }
footer { padding-block: 32px; font-size: 14px; color: var(--muted) }
[data-publisher] { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 12px }
@media (min-width: 1001px) {
  .lineup img { height: clamp(102px, 10vw, 138px); margin: auto; width: auto; max-width: 100%; object-fit: cover }
}
@media (max-width: 1000px) {
  .card { padding: 18px }
  .commander { gap: 16px }
  .stats { grid-template-columns: repeat(4, 1fr); row-gap: 7px }
  .free-browser-card-game .intro { grid-template-columns: 65% 1fr }
  .cover { left: 25% }
  .cover::after { background: linear-gradient(90deg,#101929 12%,#101929e6 44%,transparent 95%) }
}
@media (max-width: 760px) {
  .mast { flex-wrap: wrap; gap: 8px; padding-block: 12px }
  .crumbs, .jumps { gap: 8px }
  .intro, .columns, .commander, .landscapes, .steps, .free-browser-card-game .intro { grid-template-columns: 1fr; gap: 14px }
  .intro { margin: 22px 0 16px }
  .actions, .free-browser-card-game .actions { display: flex; flex-wrap: wrap; gap: 8px }
  .cover { position: relative; inset: auto; grid-row: 1; aspect-ratio: 2.35 }
  .cover::after { background: linear-gradient(transparent 65%, #101929) }
  .free-browser-card-game .intro { margin-top: 16px }
  .free-browser-card-game .copy { padding: 0 18px }
  .free-browser-card-game .actions { grid-row: auto; margin: 0 18px }
  .facts { padding: 16px 18px }
  .facts strong, .lead { font-size: 16px }
  .ask { margin: 10px 0 4px }
  .end { flex-direction: column; padding: 16px; text-align: center }
  .diptych { max-width: 440px; margin: auto }
  .steps li { padding: 16px 16px 16px 54px }
  .steps li::before { left: 12px; top: 16px; font-size: 24px }
  .jumps a { padding: 6px 12px }
  h1 { font-size: clamp(23px, 6.9vw, 32px) }
  h2 { margin: 26px 0 14px }
  .related { grid-template-columns: 1fr 1fr }
}
@media (max-width: 480px) {
  body { font-size: 15px }
  .mast { flex-direction: column; align-items: start }
  .brand { font-size: 18px }
  .brand::before { width: 20px }
  .card, .note { padding: 14px }
  .lineup:has(figure:nth-child(4)) { grid-template-columns: 1fr 1fr; grid-auto-flow: row }
  .lineup figcaption, .diptych figcaption { font-size: 14px }
  .lineup small { font-size: 12px }
  .commander h3 { font-size: 24px }
  .actions > *, .end .play, .demo { width: 100% }
  .jumps { margin: 14px 0 20px }
  .jumps a { font-size: 14px; padding: 5px 10px }
  th, td { padding: 8px 3px; font-size: 14px }
  .edition { font-size: 13px }
}
`);

const stale = [];
for (const [name, content] of outputs) {
  const file = path.join(root, name);
  const bytes = Buffer.from(content);
  if (fs.existsSync(file) && bytes.equals(fs.readFileSync(file))) continue;
  stale.push(name);
  if (verify) continue;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}
if (verify && stale.length) throw new Error('Run npm run generate:guides to refresh: ' + stale.join(', '));
console.log(`${verify ? 'Verified' : 'Generated'} ${outputs.size} files (${stale.length} changed), ${topics.length + 1} guides, ${units.length} cards, ${BONDS.length} bonds, ${mythics.length} commanders, ${arenas.length} arenas`);
