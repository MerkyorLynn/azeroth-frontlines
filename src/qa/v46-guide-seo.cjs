'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { probePage, fixtureOrigin, mountCandidate, fixtureURL } = require('./probe.cjs');
const { veteran } = require('./v40-pvp-ui.cjs');

const outRoot = process.env.AF_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'frontlines-v46-'));
const folder = path.join(outRoot, 'v46');
fs.mkdirSync(folder, { recursive: true });

const sizes = [
  [320, 568],
  [360, 640],
  [390, 844],
  [414, 896],
  [568, 320],
  [844, 390],
  [1440, 900],
];

// The crawler reads plain HTML. Compare the published values with the game's
// own constants without shipping the TypeScript modules to the guide.
function catalog() {
  const { buildSync } = require('esbuild');
  const { outputFiles } = buildSync({
    stdin: { contents: "export {BONDS} from './src/data/bonds'; export {WARCRAFT_COUNTER_MATRIX} from './src/data/counterMatrix'; export {ARENAS} from './src/data/arenas';", resolveDir: process.cwd() },
    platform: 'node', format: 'cjs', bundle: true, write: false,
  });
  const target = {};
  require('node:vm').runInNewContext(outputFiles[0].text, { module: target });
  return JSON.parse(JSON.stringify(target.exports));
}

async function verifyGuide(page) {
  const { BONDS, WARCRAFT_COUNTER_MATRIX: matrix, ARENAS } = catalog();
  const result = await page.evaluate(() => {
    const all = selector => [...document.querySelectorAll(selector)];
    return {
      exec: all('script:not([type="application/ld+json"])').length,
      schema: JSON.parse(document.querySelector('script').textContent)['@graph'],
      questions: all('details.faq').map(d => [d.querySelector('summary').textContent.trim(), d.querySelector('p').textContent.trim()]),
      teams: all('.bond-card').map(card => ({
        name: card.querySelector('.bond-top strong').textContent,
        stage: Number(card.querySelector('.bond-top .tag').textContent.match(/第 (\d+) 关/)[1]),
        ids: [...card.querySelectorAll('img')].map(img => Number(img.src.split('/').pop().match(/^\d+/)[0])),
        effect: card.querySelector('.bond-buff').textContent.replace(/^✦ /, ''),
      })),
      arenas: all('.arena-card strong').map(e => e.textContent),
      demos: all('.mythic-card a').map(a => a.getAttribute('href')),
      calls: all('.hero .btn').map(a => a.getAttribute('href')),
      factors: all('tbody tr').map(row => [...row.querySelectorAll('td')].map(cell => parseInt(cell.textContent, 10))),
      lazy: all('img[loading="lazy"][decoding="async"][alt]').length,
    };
  });
  assert.equal(result.exec, 0);
  assert.equal(result.lazy, 42);
  assert.deepEqual(result.calls, ['../','../?pace=quick','#commanders']);
  assert.equal(await page.locator('a[href*="hall=1"]').count(), 0);
  assert.equal(await page.locator('#commanders').count(), 1);
  assert.deepEqual(result.demos, [136,244,144,145,151,251].map(id => '../?showcase=' + id));
  assert(result.schema.some(entry => entry['@type'] === 'VideoGame'));
  const faq = result.schema.find(entry => entry['@type'] === 'FAQPage');
  assert.deepEqual(faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), result.questions);
  for (const {name, stage, ids, bonus, effect} of BONDS) {
    const found = result.teams.find(team => team.name === name);
    assert.deepEqual(found, {name, stage, ids:[...ids, bonus[0]], effect});
  }
  ARENAS.forEach(({name,cups}, i) => assert(result.arenas[i].includes(name+'（'+cups+'+ 杯')));
  assert.deepEqual(result.factors, ['normal','pierce','magic','siege'].map(attack =>
    ['light','medium','heavy','fort'].map(armor => Math.round(100 * matrix[attack][armor]))));
  return result.teams;
}

function verifyStaticMetadata(distDir) {
  const rootHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const guideHtml = fs.readFileSync(path.join(distDir, 'guide', 'index.html'), 'utf8');
  const llmsTxt = fs.readFileSync(path.join(distDir, 'llms.txt'), 'utf8');

  for (const [label, html] of [
    ['index.html', rootHtml],
    ['guide/index.html', guideHtml],
  ]) {
    assert(!html.includes('rel="canonical"') && !html.includes('property="og:url"'));
    assert(!html.includes('href="../rsi/"'));
    assert(!html.includes('class="site-credit"'));
    assert(!html.includes('__PUBLIC_'), label + ' left unreplaced template comment');
    assert(/<meta\s+name="description"\s+content="[^"]{40,}"/.test(html), label + ' missing meta description');
    assert(/<meta\s+property="og:title"\s+content="[^"]{10,}"/.test(html), label + ' missing og:title');
    assert(/<meta\s+property="og:description"\s+content="[^"]{30,}"/.test(html), label + ' missing og:description');
    assert(/<meta\s+property="og:image"\s+content="[^"]+warcraft-dual-faction-hall\.jpg"/.test(html), label + ' missing og:image');
    assert(/<meta\s+name="twitter:card"\s+content="summary_large_image"/.test(html), label + ' missing twitter:card');
    const ldMatches = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert(ldMatches.length >= 1, label + ' missing JSON-LD');
    for (const m of ldMatches) {
      const parsed = JSON.parse(m[1]);
      assert(parsed['@context'] === 'https://schema.org', label + ' JSON-LD context');
    }
  }
  assert(rootHtml.includes('<noscript>') && rootHtml.includes('href="./guide/"'), 'index.html noscript guide link');
  assert(!fs.existsSync(path.join(distDir, 'sitemap.xml')), 'default build must not emit host-bound sitemap.xml');
  assert(llmsTxt.includes('108 张卡牌') && llmsTxt.includes('./guide/'), 'llms.txt core summary');
}

function verifyOriginInjection() {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'frontlines-v46-origin-'));
  const sampleOrigin = 'https://game.example.test/azeroth-frontlines';
  try {
    execFileSync(
      process.execPath,
      [path.resolve('node_modules/vite/bin/vite.js'), 'build', '--outDir', tmpOut, '--emptyOutDir'],
      {
        stdio: 'pipe',
        env: {
          ...process.env,
          VITE_PUBLIC_ORIGIN: sampleOrigin + '/',
          VITE_PUBLIC_RSI: '1',
          VITE_PUBLIC_COPYRIGHT: '© 2026 Studio & Co',
          VITE_PUBLIC_ICP: '示例备案编号00000000号',
        },
      },
    );
    const rootHtml = fs.readFileSync(path.join(tmpOut, 'index.html'), 'utf8');
    const guideHtml = fs.readFileSync(path.join(tmpOut, 'guide', 'index.html'), 'utf8');
    const sitemap = fs.readFileSync(path.join(tmpOut, 'sitemap.xml'), 'utf8');
    const llms = fs.readFileSync(path.join(tmpOut, 'llms.txt'), 'utf8');

    assert(rootHtml.includes(`<link rel="canonical" href="${sampleOrigin}/" />`), 'root canonical');
    assert(rootHtml.includes(`content="${sampleOrigin}/assets/ui/warcraft-dual-faction-hall.jpg"`), 'root absolute og:image');
    assert(guideHtml.includes(`<link rel="canonical" href="${sampleOrigin}/guide/" />`), 'guide canonical');
    assert(guideHtml.includes(`content="${sampleOrigin}/assets/ui/warcraft-dual-faction-hall.jpg"`), 'guide absolute og:image');
    assert(guideHtml.includes('© 2026 Studio &amp; Co'));
    assert(guideHtml.includes('href="../rsi/"'), 'guide RSI button when VITE_PUBLIC_RSI=1');
    assert(sitemap.includes(`<loc>${sampleOrigin}/</loc>`) && sitemap.includes(`<loc>${sampleOrigin}/guide/</loc>`) && sitemap.includes(`<loc>${sampleOrigin}/rsi/</loc>`), 'sitemap urls');
    assert(llms.includes(`${sampleOrigin}/guide/`), 'llms.txt live urls');
    for (const [html, suffix] of [[rootHtml, '/'], [guideHtml, '/guide/']]) {
      assert(html.includes(`property="og:url" content="${sampleOrigin}${suffix}"`));
      assert(html.includes(`name="twitter:image" content="${sampleOrigin}/assets/ui/warcraft-dual-faction-hall.jpg"`));
    }
    assert(sitemap.includes(`<loc>${sampleOrigin}/llms.txt</loc>`));
    return tmpOut;
  } catch (err) {
    fs.rmSync(tmpOut, { recursive: true, force: true });
    throw err;
  }
}

async function mountSite(context, distDir) {
  const root = path.resolve(distDir);
  const base = fixtureOrigin + '/azeroth-frontlines/';
  const bad = [];
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (!url.startsWith(base)) {
      bad.push(url);
      return route.abort();
    }
    let sub = new URL(url).pathname.slice('/azeroth-frontlines/'.length);
    if (!sub || sub.endsWith('/')) sub += 'index.html';
    if (sub === 'pvp/index.html' || sub === 'pvp') {
      return route.fulfill({ json: { online: 0, waiting: 0, playing: 0 } });
    }
    if (sub === 'events' || sub === 'events/index.html') {
      return route.fulfill({ status: 204 });
    }
    const file = path.resolve(root, sub);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
      bad.push(sub);
      return route.fulfill({ status: 404, body: 'missing ' + sub });
    }
    return route.fulfill({ path: file });
  });
  return { base, bad };
}

(async () => {
  const distDir = process.env.AF_PVP_DIST || 'dist';
  verifyStaticMetadata(distDir);

  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
    args: ['--use-gl=angle', '--mute-audio'],
  });
  let injected;
  const summary = { out: folder, injectedViews: [], views: [], crawlerNoJs: null, inGameRecordsLink: null, errors: [] };

  try {
    injected = verifyOriginInjection();
    // 1. Spider / No-JS verification (Baiduspider / Bytespider simulation)
    {
      const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
      const { base, bad } = await mountSite(context, distDir);
      const page = await context.newPage();
      await page.goto(base);
      const noscriptHref = await page.locator('noscript a[href="./guide/"]').getAttribute('href');
      assert.equal(noscriptHref, './guide/');
      const guideLink = page.locator('noscript a[href="./guide/"]');
      await page.screenshot({ path: path.join(folder,'390x844-noscript.png') });
      await guideLink.click({timeout:5000});
      await page.waitForURL(base + 'guide/');
      summary.teams = await verifyGuide(page);
      const counts = await page.evaluate(() => ({
        h1: document.querySelector('h1')?.textContent?.trim() || '',
        mythics: document.querySelectorAll('.mythic-card').length,
        bonds: document.querySelectorAll('.bond-card').length,
        arenas: document.querySelectorAll('.arena-card').length,
        faqs: document.querySelectorAll('details.faq').length,
      }));
      assert(counts.h1.includes('艾泽拉斯战线'));
      assert.equal(counts.mythics, 6);
      assert.equal(counts.bonds, 10);
      assert.equal(counts.arenas, 6);
      assert.equal(counts.faqs, 3);
      assert.deepEqual(bad, []);
      summary.crawlerNoJs = counts;
      await context.close();
    }

    // 2. Multi-viewport DPR2 visual & asset verification on /guide/
    for (const [width, height] of sizes) {
      const page = await probePage(browser, {
        viewport: { width, height },
        deviceScaleFactor: 2,
        isMobile: width < 900,
        hasTouch: width < 900,
        reducedMotion: 'reduce',
      });
      const { base, bad } = await mountSite(page.context(), distDir);
      await page.addInitScript(() => localStorage.setItem('af.stats.choice', 'off'));
      const httpErrors = [];
      page.on('pageerror', (e) => summary.errors.push(e.message));
      page.on('response', (r) => {
        if (r.status() >= 400) httpErrors.push(r.status() + ' ' + r.url());
      });

      await page.goto(base + 'guide/');
      await page.evaluate(async () => {
        for (const img of document.images) {
          img.scrollIntoView({ behavior: 'instant', block: 'center' });
          await img.decode();
        }
        window.scrollTo(0, 0);
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      });

      const metrics = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll('img')];
        const broken = imgs.filter((i) => !i.naturalWidth || !i.naturalHeight).map((i) => i.getAttribute('src'));
        const ctas = [...document.querySelectorAll('.hero .cta-row .btn, .topbar .play-pill')].map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), cut: r.left < -1 || r.right > innerWidth + 1 };
        });
        return {
          overflowX: document.documentElement.scrollWidth - innerWidth,
          tableOverflow: document.querySelector('table').scrollWidth - document.querySelector('.table-wrap').clientWidth,
          imagesLoaded: imgs.length,
          broken,
          ctas,
        };
      });
      assert(metrics.overflowX === 0, `horizontal overflow at ${width}x${height}: ${metrics.overflowX}`);
      assert(metrics.tableOverflow <= 0, 'counter matrix should fit without panning');
      assert.equal(metrics.imagesLoaded, 42, 'all 6 mythic + 30 bond + 6 arena images loaded');
      assert.deepEqual(metrics.broken, []);
      assert.equal(metrics.ctas.length, 4);
      assert(metrics.ctas.every((c) => c.w > 40 && c.h >= 24 && !c.cut), JSON.stringify(metrics.ctas));
      assert.deepEqual(httpErrors, []);
      assert.deepEqual(bad, []);

      const topShot = `${width}x${height}-guide-hero.png`;
      await page.screenshot({ path: path.join(folder, topShot), animations: 'disabled' });
      if (width === 390 || width === 1440) {
        for (const section of ['gameplay','commanders','bonds','pvp','faq']) {
          await page.locator('#'+section).evaluate(el => el.scrollIntoView({block:'start',behavior:'instant'}));
          await page.screenshot({ path:path.join(folder, width+'x'+height+'-guide-'+section+'.png'), animations:'disabled' });
        }
        await page.locator('#arenas').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(folder, `${width}x${height}-guide-arenas.png`), animations: 'disabled' });
      }
      summary.views.push({ width, height, ...metrics, shot: topShot });
      const deployed = await browser.newContext({viewport:{width,height}, deviceScaleFactor:2, javaScriptEnabled:false});
      const live = await mountSite(deployed, injected);
      const preview = await deployed.newPage();
      await preview.goto(live.base + 'guide/');
      const buttons = preview.locator('.hero .cta-row a');
      assert.equal(await buttons.count(), 4);
      assert.equal(await buttons.last().getAttribute('href'), '../rsi/');
      const layout = await preview.evaluate(() => {
        const rects = [...document.querySelectorAll('.hero .btn')].map(el => el.getBoundingClientRect());
        const collision = rects.some((a,i) => rects.slice(i+1).some(b =>
          a.left < b.right && a.right > b.left && a.bottom > b.top && a.top < b.bottom));
        return { collision, overflow: document.documentElement.scrollWidth - innerWidth,
          visible: rects.every(r => r.width > 0 && r.height >= 40 && r.left >= 0 && r.right <= innerWidth) };
      });
      assert.deepEqual(layout, {collision:false,overflow:0,visible:true});
      assert.deepEqual(live.bad, []);
      summary.injectedViews.push({ width, height, ...layout });
      await preview.screenshot({ path: path.join(folder, `${width}x${height}-guide-rsi.png`) });
      const credit = preview.locator('footer .site-credit');
      assert.equal(await credit.locator('span').textContent(), '© 2026 Studio & Co');
      assert.equal(await credit.locator('a').textContent(), '示例备案编号00000000号');
      assert.equal(await credit.locator('a').getAttribute('href'), 'https://beian.miit.gov.cn/');
      assert(await credit.evaluate(el => {
        const r = el.getBoundingClientRect(), footer = el.parentElement.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth &&
          Math.abs(r.right - footer.right) < 1 && Math.abs(r.bottom - footer.bottom) < 1;
      }), 'credit at bottom right');
      await deployed.close();
      await page.context().close();
    }

    // Existing profiles must keep both armies. A first sound gesture should
    // start real playback instead of latching the mute preference.
    {
      const page = await probePage(browser, { viewport:{width:390,height:844}, deviceScaleFactor:2, reducedMotion:'reduce' });
      const verify = await mountCandidate(page, distDir);
      page.on('pageerror', e => summary.errors.push(e.message));
      await page.route(fixtureOrigin + '/pvp', r => r.fulfill({json:{online:1,waiting:0,playing:0}}));
      const profile = veteran('alliance');
      profile.muted = false;
      Object.assign(profile.alliance,{stage:9,wins:8,cards:{244:{level:7,owned:true,shards:30}}});
      await page.addInitScript(p => {
        if (!localStorage.getItem('azeroth.frontlines.v4')) localStorage.setItem('azeroth.frontlines.v4',JSON.stringify(p));
      }, profile);
      const state = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
      const button = page.locator('button.sound[data-action=mute]');
      const open = async hall => {
        await page.goto(fixtureURL + (hall ? '?hall=1' : ''));
        await page.locator(hall ? '.hall' : '.hub').waitFor();
        await page.locator('#boot-splash').waitFor({state:'hidden'});
      };
      const play = async () => {
        assert.equal(await button.getAttribute('aria-label'),'开启声音');
        await button.click();
        await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().audio.time > .15);
        const audio = (await state()).audio;
        assert(audio.playing && !audio.muted);
        assert.equal(await button.getAttribute('aria-label'),'关闭声音');
        return audio.track;
      };
      try {
        await open(true);
        assert.match(await page.locator('.choice.alliance .join').innerText(),/第9关/);
        assert.match(await page.locator('.choice.horde .join').innerText(),/第1关/);
        const title = await play();
        await button.click();
        assert((await state()).audio.muted);
        await open(true);
        assert((await state()).audio.muted && !(await state()).audio.playing);
        assert.equal(await play(),title);
        await page.locator('.choice.horde').click();
        assert.equal((await state()).stage,1);
        await open(true);
        await page.locator('.choice.alliance').click();
        assert.equal((await state()).stage,9);
        assert(!new URL(page.url()).searchParams.has('hall'));
        await open(false);
        const hub = await play();
        assert.equal((await state()).stage,9);
        const level = await page.evaluate(() => JSON.parse(localStorage.getItem('azeroth.frontlines.v4')).alliance.cards[244].level);
        assert.equal(level,7);
        summary.resume = {title,hub,level,stage:9};
        await verify();
      } finally { await page.close(); }
    }

    // 3. Verify in-game Records tab guide entry card
    {
      const page = await probePage(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
      const verify = await mountCandidate(page, distDir);
      page.on('pageerror', (e) => summary.errors.push(e.message));
      await page.addInitScript((p) => localStorage.setItem('azeroth.frontlines.v4', JSON.stringify(p)), veteran('alliance'));
      try {
        await page.goto(fixtureURL);
        await page.locator('.hub').waitFor();
        await page.locator('#boot-splash').waitFor({ state: 'hidden' });
        await page.locator('.home > header .records-btn').click();
        const link = page.locator('.records-layout .guide-link');
        await link.waitFor();
        await link.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        const box = await link.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return {
            href: el.getAttribute('href'),
            target: el.getAttribute('target'),
            left: r.left,
            right: r.right,
            width: r.width,
            height: r.height,
            inside: r.left >= 0 && r.right <= innerWidth + 1,
          };
        });
        assert.equal(box.href, './guide/');
        assert.equal(box.target, '_blank');
        assert(box.inside && box.width > 200 && box.height >= 44, JSON.stringify(box));
        await page.screenshot({ path: path.join(folder, '390x844-records-guide-entry.png'), animations: 'disabled' });
        assert.equal(await link.getAttribute('rel'), 'noopener');
        await page.context().route(fixtureOrigin+'/guide/', route =>
          route.fulfill({path:path.resolve(distDir,'guide/index.html')}));
        await page.context().route(fixtureOrigin+'/assets/ui/**', route => {
          const leaf = new URL(route.request().url()).pathname.slice(1);
          return route.fulfill({path:path.resolve(distDir, leaf)});
        });
        const [opened] = await Promise.all([page.waitForEvent('popup'), link.click()]);
        await opened.waitForURL(fixtureOrigin+'/guide/');
        await opened.locator('#guide-title').waitFor();
        assert.equal(await opened.evaluate(() => window.opener), null);
        await opened.close();
        summary.inGameRecordsLink = box;
      } finally {
        try {
          await verify();
        } finally {
          await page.context().close();
        }
      }
    }

    assert.deepEqual(summary.errors, []);
    fs.writeFileSync(path.join(folder, 'report.json'), JSON.stringify(summary, null, 2));
    console.log('PASS V46 guide + SEO + 7-viewport DPR2 verification', folder);
  } finally {
    if (injected) fs.rmSync(injected, {recursive:true, force:true});
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
