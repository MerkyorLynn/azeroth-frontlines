// Never run analytics fixtures on a routable origin, even with Playwright routing.
// Context routes alone cannot reliably stop a beacon queued during page teardown.
const fixtureOrigin = 'https://frontlines.invalid';

async function probePage(browser, options = {}) {
  const page = await browser.newPage({ ...options, serviceWorkers: 'block' });
  const context = page.context();
  await context.route(url => /\/events\/?$/.test(url.pathname), r => r.fulfill({ status: 204 }));
  await context.addInitScript(origin => {
    const fixture = location.origin === origin;
    if (!fixture) {
      try {
        localStorage.setItem('af.stats.choice', 'off');
        sessionStorage.removeItem('af.stats.pending');
      } catch { /* Sandboxed frames may have no storage. Keep the network guards. */ }
    }
    // Shut down the transport synchronously, including pagehide and visibilitychange.
    // Chromium may run the context initializer twice on a popup's initial
    // document. Keep the same non-configurable transport guard in that realm.
    const blocked = Symbol.for('frontlines.qa.blockedBeacon');
    if (!navigator[blocked]) Object.defineProperty(navigator, blocked, { value: () => true });
    Object.defineProperty(navigator, 'sendBeacon', { value: navigator[blocked] });
    const fetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      // The static fixture has no multiplayer backend. Socket tests run on their own origin.
      if (fixture && url.origin === origin && url.pathname==='/pvp' &&
          (init?.method ?? input?.method ?? 'GET')==='GET')
        return Promise.resolve(Response.json({online:0,waiting:0,playing:0}));
      if (/\/events\/?$/.test(url.pathname) && !(fixture && url.origin === origin))
        return Promise.resolve(new Response(null, { status: 204 }));
      return fetch(input, init);
    };
  }, fixtureOrigin);
  return page;
}

// Only the in-memory fixture can emit into a local route. No bundle is written.
// Keep Playwright's webdriver property untouched, even in the isolated origin.
function fixtureBundle(url, source) {
  if (new URL(url).origin !== fixtureOrigin) throw Error('Analytics fixture requires .invalid');
  const guard = '&&!navigator.webdriver';
  const hostGate = /[\w$]+\.includes\(location\.hostname\)/g;
  if (source.split(guard).length !== 2 || source.match(hostGate)?.length !== 1)
    throw Error('Unknown analytics gate');
  // Compile an isolated allowlist in memory. Never change a file or contact a real host.
  return source.replace(hostGate, '["stats.example.test","frontlines.invalid"].includes(location.hostname)')
    .replace(guard, '&&location.origin===' + JSON.stringify(fixtureOrigin));
}
// Serve the exact candidate from disk, never through a public or preview
// listener. Unlike the analytics fixtures, these tests opt out even locally.
const fixtureURL = fixtureOrigin + '/__frontlines_qa';
async function mountCandidate(page, dist = 'dist') {
  const path = require('node:path');
  const root = path.resolve(dist);
  const blocked = [];
  await page.addInitScript(() => {
    localStorage.setItem('af.stats.choice','off');
    sessionStorage.removeItem('af.stats.pending');
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const sub = url.pathname === '/__frontlines_qa' ? 'index.html' : url.pathname.slice(1);
    const file = path.resolve(root,sub);
    if (url.origin !== fixtureOrigin || !file.startsWith(root + path.sep) ||
        (sub !== 'index.html' && !sub.startsWith('assets/')) || route.request().method() !== 'GET') {
      blocked.push(url.origin + url.pathname);
      return route.abort();
    }
    return route.fulfill({ path:file });
  });
  return async () => {
    const optedOut = await page.evaluate(() => localStorage.getItem('af.stats.choice') === 'off');
    if (!optedOut || blocked.length || new URL(page.url()).origin !== fixtureOrigin)
      throw Error('Unexpected QA traffic or missing opt-out ' + JSON.stringify(blocked));
  };
}
module.exports = { probePage, fixtureOrigin, fixtureBundle, fixtureURL, mountCandidate };
