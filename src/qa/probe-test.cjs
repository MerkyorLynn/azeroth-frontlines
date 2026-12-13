// All traffic goes to an ephemeral loopback listener. The control proves the
// listener sees beacons from the same browser, including during page teardown.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const { probePage, fixtureBundle } = require('./probe.cjs');
async function run() {
  const hits = [];
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/azeroth-frontlines/events')) {
      hits.push(req.url);
      req.resume();
      res.writeHead(204).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<script>
      window.pref = localStorage.getItem('af.stats.choice');
      for (const k of ['pagehide','visibilitychange']) {
        window.addEventListener(k, () => {
          navigator.sendBeacon('/azeroth-frontlines/events?hook='+k, 'test');
          fetch('/azeroth-frontlines/events?fetch='+k, {method:'POST',keepalive:true});
        });
      }
    </script>`);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:'+server.address().port+'/azeroth-frontlines/';
  let browser;
  try {
    browser = await chromium.launch({ headless:true, executablePath: process.env.CHROME_PATH });
    const control = await browser.newPage();
    await control.goto(url);
    await control.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await control.waitForTimeout(200);
    await control.close();
    await new Promise(resolve => setTimeout(resolve,250));
    assert(hits.some(path => path.endsWith('hook=pagehide')));
    const count = hits.length;
    const page = await probePage(browser);
    await page.goto(url);
    assert.deepEqual(await page.evaluate(() => [window.pref,navigator.webdriver]), ['off',true]);
    await page.evaluate(async () => {
      localStorage.clear();
      sessionStorage.setItem('af.stats.pending','fake');
      window.dispatchEvent(new PageTransitionEvent('pagehide'));
      await fetch('/azeroth-frontlines/events',{method:'POST',keepalive:true});
      await new Promise((resolve,reject) => {
        const x=new XMLHttpRequest();
        x.onload=()=>x.status===204?resolve():reject(Error('XHR'));
        x.onerror=reject;
        x.open('POST','/azeroth-frontlines/events?xhr=1'); x.send('test');
      });
    });
    await page.reload();
    assert.deepEqual(await page.evaluate(() => [window.pref,sessionStorage.getItem('af.stats.pending')]), ['off',null]);
    await page.goto(url+'?hall=1');
    await page.close();
    await browser.close(); browser=null;
    await new Promise(resolve => setTimeout(resolve,350));
    assert.equal(hits.length,count);
    for(const site of ['dl.merkyorlynn.com','129.204.3.47','frontlines.invalid.example'])
      assert.throws(()=>fixtureBundle('https://'+site+'/azeroth-frontlines/', ''),/requires/);
    console.log('PASS loopback control',count,'guarded requests received',hits.length-count);
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
