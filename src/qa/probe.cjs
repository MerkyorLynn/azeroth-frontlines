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
    Object.defineProperty(navigator, 'sendBeacon', { value: () => true });
    const fetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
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
  if (source.split(guard).length !== 2 || !source.includes('dl.merkyorlynn.com')) throw Error('Unknown analytics gate');
  return source.replaceAll('dl.merkyorlynn.com', 'frontlines.invalid')
    .replace(guard, '&&location.origin===' + JSON.stringify(fixtureOrigin));
}
module.exports = { probePage, fixtureOrigin, fixtureBundle };
