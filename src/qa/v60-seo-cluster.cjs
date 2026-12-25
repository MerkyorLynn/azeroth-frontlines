'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { probePage, fixtureOrigin } = require('./probe.cjs');

const out = path.resolve(process.env.AF_V60_OUT || 'artifacts/qa/v60');
const origin = 'https://dl.merkyorlynn.com/azeroth-frontlines';
const base = fixtureOrigin + '/azeroth-frontlines/';
const cover = 'assets/ui/warcraft-dual-faction-hall.jpg';
const date = '2026-12-25';
const types = {
  'free-browser-card-game': ['Article', 'FAQPage'],
  'starter-decks': ['HowTo'],
  bonds: ['Article', 'ItemList'],
  campaign: ['Article'],
  pvp: ['HowTo', 'FAQPage'],
  heroes: ['Article'],
};
const topics = Object.keys(types);
const sections = ['', 'guide/', ...topics.map(t => 'guide/' + t + '/')];
const indexes = ['llms.txt', 'llms-full.txt'];
const views = [[320, 568], [390, 844], [1024, 768], [1440, 900]];
const report = { builds: [], views: [], errors: [] };
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');

async function catalog() {
  const { outputFiles } = await require('esbuild').build({
    stdin: { resolveDir: process.cwd(), contents: `
      export { UNITS } from './src/data/units';
      export { BONDS } from './src/data/bonds';
      export { ARENAS } from './src/data/arenas';
      export { WARCRAFT_COUNTER_MATRIX, ATTACK_TYPE_META, ARMOR_TYPE_META } from './src/data/counterMatrix';
      export { SKILLS } from './src/data/skills';
      export { myths, winterTitles } from './src/ui/Epoch';
      export { memoryStore, PlayerStore } from './src/state/PlayerStore';
    ` },
    bundle: true, write: false, platform: 'node', format: 'esm',
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}

async function checkContent(page, slug, game) {
  const { UNITS, BONDS, ARENAS, SKILLS, myths, winterTitles, PlayerStore, memoryStore,
    WARCRAFT_COUNTER_MATRIX: matrix, ATTACK_TYPE_META: attacks, ARMOR_TYPE_META: armors } = game;
  const text = await page.locator('body').textContent();
  const ids = [];
  if (slug === 'starter-decks') {
    for (const faction of ['horde', 'alliance']) {
      const player = new PlayerStore(() => date, memoryStore(), false);
      player.beginGuide(faction);
      player.acceptCommander();
      ids.push(...player.deck);
    }
    for (const term of ['5.5 费', '6.5 费', '60 秒', '3.5 费', '72%', '28 秒']) assert(text.includes(term), term);
  } else if (slug === 'bonds') {
    for (const faction of ['alliance', 'horde']) {
      const teams = BONDS.filter(b => b.faction === faction).sort((a, b) => a.stage - b.stage);
      const cards = page.locator('#' + faction + ' .bond');
      assert.equal(await cards.count(), teams.length);
      for (const [i, b] of teams.entries()) {
        const content = await cards.nth(i).textContent();
        for (const expected of [b.name, b.foeTag, b.counterTip, b.effect, `第 ${b.stage} 关`])
          assert(content.includes(expected), expected);
        ids.push(...b.ids, ...b.bonus);
      }
    }
  } else if (slug === 'heroes') {
    ids.push(...myths);
    for (const id of myths) {
      for (const term of [UNITS[id].name, SKILLS[id].name, winterTitles[id]]) assert(text.includes(term), term);
      assert.equal(await page.locator(`img[src="../../assets/winter/${id}-card.webp?v=59"]`).count(), 1);
      assert.equal(await page.locator(`a[href="../../?showcase=${id}"]`).count(), 1);
    }
    const rows = await page.locator('.matrix tbody tr').evaluateAll(rows =>
      rows.map(row => [...row.cells].map(cell => cell.textContent)));
    assert.deepEqual(rows, ['normal', 'pierce', 'magic', 'siege'].map(a => [attacks[a].short,
      ...['light', 'medium', 'heavy', 'fort'].map(d => Math.round(100 * matrix[a][d]) + '%')]));
  } else if (slug === 'campaign') {
    for (const a of ARENAS) assert(text.includes(a.name) && text.includes(a.cups + '+ 杯'));
    for (const n of [10, 13, 14, 15, 20]) {
      const info = await page.locator('#stage-' + n).textContent();
      assert.equal(info.includes('Boss'), n % 5 === 0);
    }
  } else if (slug === 'pvp') {
    for (const term of ['4 位房号', '60Hz', 'Lv.9', '6 秒', '10 位', '自由养成', '重连', '旁观', '回放']) assert(text.includes(term), term);
  } else {
    for (const term of ['108 张卡牌', '6 位传奇统帅', '10 组三英雄羁绊', '6 座 3D 战场', '60Hz', 'HarmonyOS', 'MIT']) assert(text.includes(term), term);
  }
  if (!ids.length) return;
  const stats = await page.locator('.stats').evaluateAll(nodes => nodes.map(n =>
    [...n.querySelectorAll('dd')].map(el => el.textContent)));
  assert.deepEqual(stats, ids.map(id => {
    const u = UNITS[id];
    assert(text.includes(u.name), u.name);
    return [u.elixirCost, u.baseHp, u.baseAtk, Number((u.baseAtk / u.atkInterval).toFixed(2)),
      attacks[u.attackType].short, armors[u.armorType].short, Number(u.attackRange.toFixed(2))].map(String);
  }));
  assert.deepEqual(await page.locator('img[src*="/retina/"]').evaluateAll(imgs => imgs.map(img =>
    parseInt(img.src.split('/').pop(), 10))), ids);
}

function publicBuild(dir) {
  execFileSync(process.execPath, [path.resolve('node_modules/vite/bin/vite.js'),
    'build', '--outDir', dir, '--emptyOutDir'], {
    env: { ...process.env, VITE_PUBLIC_ORIGIN: origin, VITE_PUBLIC_RSI: '1',
      VITE_PUBLIC_COPYRIGHT: '© QA & Co', VITE_PUBLIC_ICP: '测试备案号' },
    stdio: 'pipe',
  });
}

// All navigation, including the game CTA, stays on the isolated origin.
async function mount(browser, dir, width, height) {
  const page = await probePage(browser, {
    viewport: { width, height }, javaScriptEnabled: false, reducedMotion: 'reduce',
    isMobile: width < 760, hasTouch: width < 760,
  });
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') report.errors.push(message.text());
  });
  await page.context().setOffline(true);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const sub = decodeURIComponent(url.pathname.slice(new URL(base).pathname.length));
    const file = path.resolve(dir, sub + (!sub || sub.endsWith('/') ? 'index.html' : ''));
    if (url.href.startsWith(base) && file.startsWith(dir + path.sep) &&
        fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
    report.errors.push('Unresolved request ' + url.href);
    return route.abort();
  });
  return page;
}

function inspect() {
  const all = sel => [...document.querySelectorAll(sel)];
  const attrs = (sel, attr) => all(sel).map(a => a.getAttribute(attr));
  const scripts = all('script');
  return {
    ids: attrs('[id]', 'id'), links: attrs('a', 'href'), images: attrs('img', 'src'),
    styles: attrs('link[rel=stylesheet]', 'href'), credit: all('.site-credit').map(e => e.textContent),
    canonical: attrs('link[rel=canonical]', 'href'),
    url: attrs('meta[property="og:url"]', 'content'),
    og: attrs('meta[property="og:image"]', 'content'),
    twitter: attrs('meta[name="twitter:image"]', 'content'),
    badImages: all('img').filter(i => !i.alt.trim() || i.loading !== 'lazy' || i.decoding !== 'async').length,
    exec: scripts.filter(s => s.type !== 'application/ld+json' || s.src).length,
    handlers: all('*').filter(el => el.getAttributeNames().some(a => a.startsWith('on'))).length,
    ld: scripts.filter(s => s.type === 'application/ld+json').map(s => JSON.parse(s.textContent)),
    faq: all('details.faq, #faq details').map(d => [d.querySelector('summary').textContent.trim(), d.querySelector('p').textContent.trim()]),
    steps: all('.steps li').map(s => [s.querySelector('h3').textContent, s.querySelector('p').textContent]),
    siblings: attrs('nav.related a', 'href'), calls: attrs('a.play', 'href'),
    heading: document.querySelector('h1')?.textContent,
  };
}

function checkGraph(data, section, slug) {
  assert.equal(data.ld.length, 1, section);
  const schema = data.ld[0];
  assert.equal(schema['@context'], 'https://schema.org');
  const graph = schema['@graph'] || [schema];
  const byType = type => graph.find(g => g['@type'] === type);
  for (const type of slug ? [...types[slug], 'BreadcrumbList'] : ['VideoGame']) {
    assert(byType(type), section + ' missing ' + type);
  }
  const main = graph[0];
  assert.equal(main.dateModified, date);
  assert.deepEqual(main.author, { '@type': 'Person', name: 'MerkyorLynn' });
  if (slug) {
    assert.equal(main.name, data.heading);
    assert.deepEqual(byType('BreadcrumbList').itemListElement.map(i => [i.position, i.item]),
      [[1, '../../'], [2, '../'], [3, './']]);
  } else assert.equal(main.softwareVersion, '0.26.0');
  if (byType('FAQPage')) {
    assert(data.faq.length);
    assert.deepEqual(byType('FAQPage').mainEntity.map(q => [q.name, q.acceptedAnswer.text]), data.faq);
  }
  if (byType('HowTo')) {
    assert(data.steps.length);
    assert.deepEqual(main.step.map(s => [s.name, s.text]), data.steps);
  }
  if (byType('ItemList')) {
    const entries = byType('ItemList').itemListElement;
    assert.equal(new Set(entries.map(e => e.name)).size, 10);
    entries.forEach(e => assert(data.ids.includes(e.url.split('#')[1])));
  }
  return graph.length;
}

function localPath(section, ref) {
  assert(ref && !ref.startsWith('/') && !/^\w+:/.test(ref), 'Expected relative URL ' + ref);
  const url = new URL(ref, base + section);
  assert(url.href.startsWith(base), 'Path escaped game mount ' + ref);
  return [decodeURIComponent(url.pathname.slice(new URL(base).pathname.length)), decodeURIComponent(url.hash.slice(1))];
}

function checkLinks(dir, pages, live) {
  let images = 0, links = 0, anchors = 0, rsi = 0;
  for (const [section, data] of pages) {
    const depth = section ? '../'.repeat(section.split('/').length - 1) : './';
    for (const ref of [...data.images, ...data.styles, depth + cover]) {
      const [file] = localPath(section, ref);
      assert(fs.statSync(path.join(dir, file)).isFile(), section + ref);
    }
    images += data.images.length;
    for (const href of data.links) {
      if (live && href === 'https://beian.miit.gov.cn/') continue;
      const [target, id] = localPath(section, href);
      // RSI is supplied by the hosting site. Test its mount path separately
      // without writing a stand-in page to the candidate or requesting it.
      if (live && target === 'rsi/') {
        assert.equal(href, depth + 'rsi/');
        rsi++;
        continue;
      }
      assert(pages.has(target), section + ' missing page ' + href);
      if (id) {
        assert(pages.get(target).ids.includes(id), section + ' missing anchor ' + href);
        anchors++;
      }
      links++;
    }
    if (live) assert.equal(data.links.filter(h => h === depth + 'rsi/').length, section ? 2 : 1);
  }
  return { images, links, anchors, rsi };
}

async function checkIndexes(page, dir, live) {
  const sitemap = path.join(dir, 'sitemap.xml');
  assert.equal(fs.existsSync(sitemap), live);
  const online = [...sections, 'rsi/'];
  let entries = [];
  if (live) {
    entries = await page.evaluate(xml => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'urlset' ||
          doc.documentElement.namespaceURI !== 'http://www.sitemaps.org/schemas/sitemap/0.9') throw Error('Invalid sitemap');
      return Array.from(doc.documentElement.children, item => [item.localName,
        ...Array.from(item.children, e => [e.localName, e.textContent])]);
    }, read(dir, 'sitemap.xml'));
    assert.deepEqual(entries, [...online, ...indexes].map(s =>
      ['url', ['loc', origin + '/' + s], ['lastmod', date]]));
  }
  for (const file of indexes) {
    const text = read(dir, file);
    const refs = Array.from(text.matchAll(/\]\(([^)]+)\)/g), m => m[1]);
    for (const s of sections) assert(refs.includes('./' + s), file + ' missing ' + s);
    for (const term of ['108 张卡牌', '60Hz', 'MerkyorLynn', 'MIT', 'v0.26', date,
      '有什么不用下载、能和朋友实时对战的免费策略游戏？']) assert(text.includes(term), file + ' missing ' + term);
    if (file === 'llms-full.txt') {
      assert.equal(refs.filter(ref => ref.startsWith('./?showcase=')).length, 6);
      assert.equal((text.match(/核心为/g) || []).length, 10);
      assert.equal((text.match(/\+ 杯/g) || []).length, 6);
      assert.equal((text.match(/^\| (?:普通|穿刺|魔法|攻城) .*% \|$/gm) || []).length, 4);
      assert(text.includes('星穹冬宴'));
    }
    if (live) {
      for (const s of online) assert(refs.includes(origin + '/' + s), file + ' missing online ' + s);
      assert(text.startsWith(read('public', file)));
    } else assert.equal(text, read('public', file));
  }
  return entries.length;
}

async function checkBuild(browser, dir, live, game) {
  const pages = new Map();
  const page = await mount(browser, dir, 1024, 768);
  let nodes = 0;
  try {
    for (const section of sections) {
      const slug = section.split('/')[1];
      const html = read(dir, section + 'index.html');
      assert(!html.includes('__PUBLIC_'), section);
      if (!live) assert(!/canonical|og:url|\/rsi\/|site-credit|sitemap\.xml/.test(html), section);
      const response = await page.goto(base + section);
      assert.equal(response.status(), 200);
      const data = await page.evaluate(inspect);
      pages.set(section, data);
      const absolute = live ? [origin + '/' + section] : [];
      const image = (live ? origin + '/' : slug ? '../../' : section ? '../' : './') + cover;
      assert.deepEqual(data.canonical, absolute);
      assert.deepEqual(data.url, absolute);
      assert.deepEqual(data.og, [image]);
      assert.deepEqual(data.twitter, [image]);
      assert.deepEqual(data.credit, live ? ['© QA & Co测试备案号'] : []);
      assert.equal(new Set(data.ids).size, data.ids.length, section + ' duplicate ID');
      if (section) {
        assert.equal(data.exec + data.handlers, 0, section + ' executable script');
        assert.equal(data.badImages, 0, section + ' image attributes');
        assert(data.images.length);
      }
      if (slug) {
        await checkContent(page, slug, game);
        assert.deepEqual(data.siblings.sort(), topics.filter(t => t !== slug).map(t => '../' + t + '/').sort());
        assert.deepEqual(data.calls, ['../../', '../../']);
      } else {
        for (const t of topics) assert(data.links.includes((section ? './' : './guide/') + t + '/'));
      }
      nodes += checkGraph(data, section, slug);
    }
    const urls = await checkIndexes(page, dir, live);
    const counts = checkLinks(dir, pages, live);
    const result = { mode: live ? 'public' : 'portable', pages: pages.size, zeroJS: pages.size - 1,
      nodes, urls, ...counts };
    report.builds.push(result);
    console.log('PASS', JSON.stringify(result));
  } finally {
    await page.context().close();
  }
}

async function review(browser, dir, width, height) {
  const page = await mount(browser, dir, width, height);
  try {
    for (const topic of topics) {
      await page.goto(base + 'guide/' + topic + '/');
      const metrics = await page.evaluate(async () => {
        const imgs = [...document.images];
        for (const img of imgs) {
          img.scrollIntoView({ block: 'center' });
          await img.decode();
        }
        scrollTo(0, 0);
        await document.fonts.ready;
        return {
          images: imgs.length, broken: imgs.filter(i => !i.naturalWidth || !i.naturalHeight).length,
          overflow: document.documentElement.scrollWidth - innerWidth,
          clipped: [...document.querySelectorAll('table, .stats, .lineup, .play, .related, .jumps')].filter(el =>
            el.scrollWidth > el.clientWidth + 1).length,
        };
      });
      const view = { topic, width, height, ...metrics };
      assert(metrics.images && !metrics.broken && !metrics.clipped && metrics.overflow <= 0, JSON.stringify(view));
      const primary = page.locator('.intro a.play');
      assert.equal(await primary.getAttribute('href'), '../../');
      assert.equal(await primary.textContent(), '⚔️ 立即免费开战');
      const box = await primary.boundingBox();
      assert(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= width + 1);
      if ([390, 1440].includes(width) && ['free-browser-card-game', 'bonds', 'heroes'].includes(topic)) {
        view.shot = topic + '-' + width + 'x' + height + '.png';
        await page.screenshot({ path: path.join(out, view.shot), animations: 'disabled' });
      }
      await page.evaluate(() => {
        for (const d of document.querySelectorAll('details')) d.open = true;
      });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Expanded ' + topic);
      await primary.click();
      await page.waitForURL(base);
      assert.equal(await page.locator('noscript a[href="./guide/"]').count(), 1, topic);
      report.views.push(view);
    }
    console.log('PASS', width + 'x' + height, topics.length, 'pages and game links');
  } finally {
    await page.context().close();
  }
}

async function run() {
  fs.mkdirSync(out, { recursive: true });
  const temp = path.resolve('artifacts/qa');
  fs.mkdirSync(temp, { recursive: true });
  const injected = fs.mkdtempSync(path.join(temp, 'v60-origin-'));
  let browser;
  try {
    publicBuild(injected);
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
    report.browser = browser.version();
    const game = await catalog();
    await checkBuild(browser, path.resolve('dist'), false, game);
    await checkBuild(browser, injected, true, game);
    for (const [width, height] of views) await review(browser, injected, width, height);
    assert.deepEqual(report.errors, []);
    console.log('PASS V60', report.views.length, 'views,', report.views.reduce((sum, v) => sum + v.images, 0),
      'decoded images,', report.views.filter(v => v.shot).length, 'screenshots, 0 errors', out);
  } catch (error) {
    report.failure = error.message;
    throw error;
  } finally {
    if (browser) await browser.close();
    fs.rmSync(injected, { recursive: true, force: true });
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
