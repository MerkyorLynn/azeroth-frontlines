// All traffic goes to an ephemeral loopback listener. The control proves the
// listener sees beacons from the same browser, including during page teardown.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const { probePage, fixtureBundle } = require('./probe.cjs');
function checkAttribution(){
  const code=require('esbuild').buildSync({
    entryPoints:[require.resolve('../platform/analytics.ts')],bundle:true,write:false,globalName:'af',
    format:'iife',define:{'import.meta.env.VITE_STATS_HOSTS':JSON.stringify('stats.example.test')}
  }).outputFiles[0].text;
  function visit(flags={},off=false){
    const storage=new Map(),origin='https://stats.example.test';
    const mock={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
    if(off)mock.setItem('af.stats.choice','off');
    const state={URL,crypto,performance,innerWidth:390,innerHeight:844,
      location:new URL(origin+'/azeroth-frontlines/'),localStorage:mock,sessionStorage:mock,
      navigator:{userAgent:'iPhone MicroMessenger/8 secretUA',maxTouchPoints:5,...flags},
      window:{innerWidth:390,innerHeight:844,addEventListener(){}},setInterval(){},document:{referrer:'https://WWW.Ref.Example/path?private',
        addEventListener(){}}};
    require('node:vm').runInNewContext(code,state);
    state.af.metrics.init(()=>'hall',()=>'');
    const rows=JSON.parse(storage.get('af.stats.pending')||'[]');
    if(off||Object.keys(flags).length){assert.equal(rows.length,0);return}
    assert.equal(rows.length,1);
    assert.equal(rows[0].rows.length,1);
    const [i,,...fields]=rows[0].rows[0];
    assert.equal(i,1);
    assert.deepEqual(fields,['enter','hall','ref.example','hall','',1111,'']);
    assert.doesNotMatch(JSON.stringify(rows),/private|secretUA|path/);
    const {deviceClass,sourceHost}=state.af;
    assert.equal(deviceClass('HarmonyOS Android Zhihu',true,701),1322);
    assert.equal(deviceClass('Windows',false,420),1573);
    assert.equal(deviceClass('Macintosh',true,810),1172);
    assert.equal(sourceHost('',origin),'direct');
    assert.equal(sourceHost(origin+'/guide/',origin),'same');
    assert.equal(sourceHost('https://'+'abc.'.repeat(12)+'ref.example',origin).length<=40,true);
    for(const bad of ['file:///image.png','javascript:void(0)','https://127.0.0.1','https://bad..example','-'])
      assert.equal(sourceHost(bad,origin),'');
  }
  visit();visit({globalPrivacyControl:true});visit({doNotTrack:'1'});visit({webdriver:true});visit({},true);
}
async function run() {
  checkAttribution();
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
    for(const site of ['stats.example.test','192.0.2.1','frontlines.invalid.example'])
      assert.throws(()=>fixtureBundle('https://'+site+'/azeroth-frontlines/', ''),/requires/);
    console.log('PASS loopback control',count,'guarded requests received',hits.length-count);
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
