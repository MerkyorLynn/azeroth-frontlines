// Real browser clients against a disposable loopback server. Explicit AF_PVP_URL
// switches to one private friend match on that HTTPS origin, never its queue.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { chromium } = require('playwright');
const { probePage } = require('./probe.cjs');

const live = !!process.env.AF_PVP_URL;
const beaconSuite = require.main !== module;
const probe = live && beaconSuite ? process.env.AF_QUEUE_PROBE : '';
if(live && beaconSuite && !/^[0-9a-f]{64}$/.test(probe||'')) throw Error('Public test requires an isolated queue');
const candidate = live && process.env.AF_PVP_CANDIDATE;
if(candidate && !/^candidate-[0-9a-f]{28}\.html$/.test(candidate)) throw Error('Unexpected preview name');
const out = process.env.AF_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'af-pvp-ui-'));
const sizes = [[320,568],[568,320],[375,600],[390,844],[844,390],[1360,860],[1920,1080]];
const report = { transport:live?'WSS':'loopback', cases:[], errors:[] };
const loopback = '127.0.0.1';
// Parallel runs may pin a separate, already built offline bundle.
const dist = path.resolve(process.env.AF_PVP_DIST || 'dist');
if(!live&&process.env.AF_PVP_DIST)assert(fs.existsSync(path.join(dist,'index.html')),'missing pinned client');
if(!live&&!fs.existsSync(path.join(dist,'index.html')))
  require('node:child_process').execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build'],{stdio:'inherit'});
fs.mkdirSync(out, { recursive:true });
const instructorSuite=process.argv[1]?.endsWith('v43-pvp-bot-ui.cjs');
const flagSuite=instructorSuite||process.argv[1]?.endsWith('v41-pvp-ui.cjs');
const write = () => fs.writeFileSync(path.join(out,instructorSuite?'v43-ui.json':flagSuite?'v41-ui.json':beaconSuite?'v40-ui.json':'v39-ui.json'), JSON.stringify(report,null,2));

async function until(check, label, timeout=15000) {
  const start = Date.now();
  do {
    const value = await check();
    if (value) return value;
    await sleep(40);
  } while (Date.now()-start < timeout);
  throw Error('Timeout waiting for ' + label);
}

async function withServer(run) {
  if (live) {
    const home = new URL(process.env.AF_PVP_URL);
    assert(home.protocol === 'https:' && home.pathname.endsWith('/') &&
      !home.username && !home.password && !home.search && !home.hash,
      'AF_PVP_URL must be a clean HTTPS game directory ending in /');
    return run(home);
  }
  assert(fs.existsSync('dist-pvp/server.mjs') && fs.existsSync(path.join(dist, 'index.html')),
    'Build the client and server first');
  const lease = net.createServer();
  await new Promise((ok, fail) => lease.once('error',fail).listen(0,loopback,ok));
  const {port} = lease.address();
  await new Promise(ok=>lease.close(ok));
  // A real loopback document (not a synthetic fulfilled navigation) keeps
  // Chromium's local network access check intact.
  const web=require('node:http').createServer((req,res)=>{
    const leaf=new URL(req.url,'http://localhost').pathname.slice(1);
    if(leaf==='pvp' && (req.method==='GET'||req.method==='HEAD')){
      const peer=require('node:http').request({host:loopback,port,path:'/pvp',method:req.method},r=>{
        res.writeHead(r.statusCode,r.headers);
        r.pipe(res);
      });
      peer.on('error',()=>res.destroy()); peer.end(); return;
    }
    const file=path.resolve(dist,leaf||'index.html');
    if(!(leaf===''||leaf.startsWith('assets/'))||!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
    const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.svg':'image/svg+xml','.mp3':'audio/mpeg'};
    res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  web.on('upgrade',(req,s,buf)=>{
    const peer=net.connect(port,loopback,()=>{
      peer.write(req.method+' '+req.url+' HTTP/1.1\r\n'+Object.entries(req.headers).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');
      peer.write(buf);peer.pipe(s);s.pipe(peer);
    });
    peer.on('error',()=>s.destroy());s.on('error',()=>peer.destroy());s.on('close',()=>peer.destroy());
  });
  web.listen(0,loopback);
  await once(web,'listening');
  const home = new URL('http://'+loopback+':'+web.address().port+'/');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'af-pvp-db-'));
  const child = spawn(process.execPath,['dist-pvp/server.mjs'],{
    env:{PATH:process.env.PATH, PVP_PORT:String(port), PVP_ORIGIN:home.origin, PVP_DB:path.join(dir,'test.db')},
    stdio:['ignore','inherit','inherit']
  });
  const closed = once(child, 'exit');
  try {
    await until(()=>{
      assert(child.exitCode===null && child.signalCode===null, 'Local server exited');
      return new Promise(ok=>{
        const sock=net.createConnection({port,host:loopback});
        sock.once('connect',()=>{sock.end();ok(true)}).once('error',()=>ok(false));
      });
    },'local PvP endpoint');
    await run(home);
  } finally {
    web.close();web.closeAllConnections();
    if(child.exitCode===null && child.signalCode===null) child.kill('SIGTERM');
    const force=setTimeout(()=>child.kill('SIGKILL'),4000);
    try { await closed } finally { clearTimeout(force); fs.rmSync(dir,{recursive:true,force:true}) }
  }
}

function observeSockets(page, endpoint, id) {
  const stats = { opened:0, closed:0, packets:0, syncs:0, commands:{}, errors:[] };
  const syncs = new Map(), deployments = [];
  page.on('pageerror',e=>report.errors.push(id+' '+e.message));
  page.on('websocket',ws=>{
    stats.opened++;
    if(ws.url()!==endpoint.href) report.errors.push(id+' cross-origin or unexpected WS endpoint');
    ws.on('close',()=>stats.closed++);
    ws.on('socketerror',()=>{ if(!stats.simulatingOffline) stats.errors.push('socket error') });
    ws.on('framereceived',({payload})=>{
      stats.packets++;
      let msg;
      try { msg=JSON.parse(String(payload)) } catch { return }
      if (msg.type==='end') {
        stats.replayBytes=msg.bytes;
      } else if (msg.type==='sync') {
        stats.syncs++;
        syncs.set(msg.tick, msg.hash);
      } else if (msg.type==='cmd') {
        stats.commands[msg.kind]=(stats.commands[msg.kind]||0)+1;
        if(msg.kind==='deploy') deployments.push({side:msg.side,tick:msg.tick,x:msg.x,z:msg.z});
      }
    });
  });
  return {stats,syncs,deployments};
}

async function client(browser, home, view, id, veteran=false) {
  const [width,height]=view.size;
  const mobile=width<900;
  const page=await probePage(browser,{viewport:{width,height},deviceScaleFactor:2,isMobile:mobile,
    hasTouch:mobile,reducedMotion:'reduce'});
  page.setDefaultTimeout(live?30000:15000);
  const endpoint=new URL('pvp',home);
  endpoint.protocol=live?'wss:':'ws:';
  const observer=observeSockets(page,endpoint,id);
  view.clients[id]=observer.stats;
  await page.route('**/*',route=>{
    const req=route.request();
    const u=new URL(req.url());
    const leaf=u.pathname.slice(home.pathname.length);
    if(leaf==='pvp' && req.method()==='GET' && u.origin===home.origin && u.pathname===endpoint.pathname && !u.search){
      return probe ? route.continue({ headers:{...req.headers(),'x-af-probe':probe} }) : route.continue();
    }
    const asset=leaf.startsWith('assets/');
    if(req.method()!=='GET'||u.origin!==home.origin||!u.pathname.startsWith(home.pathname)||
       (leaf && !asset)) {
      report.errors.push(id+' blocked HTTP request: '+u.pathname);
      return route.abort();
    }
    if(candidate && !leaf && req.resourceType()==='document') return route.continue({url:new URL(candidate,home).href});
    if (live) return route.continue();
    // The WebSocket listener is the page origin. Serve only the unmodified
    // distribution from disk, never a live public document in local mode.
    const file=path.resolve(dist,leaf || 'index.html');
    if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)) {
      report.errors.push(id+' unavailable asset '+leaf);
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(({endpoint,veteran,local,probe})=>{
    localStorage.setItem('af.stats.choice','off');
    sessionStorage.removeItem('af.stats.pending');
    // Inspect the exact copy action without touching the computer's clipboard.
    Object.defineProperty(navigator,'clipboard',{value:{
      async writeText(text) {window.__copiedLink=String(text)}
    }});
    if(veteran) localStorage.setItem('azeroth.frontlines.v4',JSON.stringify(veteran===true?{
      factionChosen:true,faction:'alliance',firstStep:'done',levelScale:15,
      muted:true,talentPoints:0,deployTaught:true,rapidSeen:true,arrowTaught:true,
      alliance:{stage:4,wins:3,deck:[204,206,203,244,144,247,201,240]}
    }:veteran));
    const Native=window.WebSocket;
    const sockets=new Set();
    const gate={until:Infinity,held:[],close:()=>sockets.forEach(s=>s.close()),
      release(){this.until=Infinity; for(const [ws,event] of this.held.splice(0)) ws.dispatchEvent(event)}};
    if(local) window.__transportQA=gate;
    window.WebSocket=class extends Native {
      send(data) {
        if(!local && JSON.parse(data).type==='match' && (!probe || this.protocol!=='qa.'+probe))
          throw Error('Public matchmaking prohibited in QA');
        return super.send(data);
      }
      constructor(url,...args) {
        if(new URL(url,location.href).href!==endpoint) throw Error('Unexpected WebSocket destination');
        super(url,...(probe ? ['qa.'+probe] : args));
        if(!local) return;
        sockets.add(this);
        this.addEventListener('close',()=>sockets.delete(this));
        // Buffer only future messages while the mirrored boards are being
        // inspected. Never patch commands, the simulation or its clock.
        this.addEventListener('message',e=>{
          if (gate.until===Infinity) return;
          const packet=JSON.parse(e.data);
          if(gate.held.length || packet.tick>gate.until) {
            e.stopImmediatePropagation();
            gate.held.push([this,new MessageEvent('message',{data:e.data,origin:e.origin})]);
          }
        });
      }
    };
  },{endpoint:endpoint.href,veteran,local:!live,probe});
  const state=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.pvp());
  const control=(name,value)=>page.locator('[data-pvp="'+name+'"]'+
    (value===undefined?'':'[data-value="'+value+'"]')+':visible').first();
  const touch=el=>mobile?el.tap():el.click();
  const press=(name,value)=>touch(control(name,value));
  async function enter(url=home) {
    const response=await page.goto(String(url),{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    assert.equal(new URL(page.url()).origin,home.origin);
    if(live) {
      const cert=await response.securityDetails();
      assert(cert?.protocol?.startsWith('TLS'), 'HTTPS certificate not verified');
      observer.stats.tls=cert.protocol;
    }
    await page.waitForFunction(()=>typeof window.__AZEROTH_DEBUG__?.pvp==='function');
    await page.locator('#boot-splash').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>localStorage.getItem('af.stats.choice')),'off');
  }
  async function shot(label) {
    const name=view.size.join('x')+'-'+label+'.png';
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    const png=await page.screenshot({path:path.join(out,name),animations:'disabled',timeout:30000});
    assert.equal(png.readUInt32BE(16),width*2);
    assert.equal(png.readUInt32BE(20),height*2);
    view.shots.push(name);
  }
  async function finish() {
    assert.equal(await page.evaluate(()=>localStorage.getItem('af.stats.choice')),'off');
    assert.deepEqual(observer.stats.errors,[]);
    await page.context().close();
  }
  return { page,id,control,touch,press,state,enter,shot,finish,...observer };
}

const phase=(c,name,wait=live&&name==='battle'?35000:18000)=>until(async()=>{
  const s=await c.state();
  return s?.phase===name && s;
}, c.id+' '+name, wait);

async function visibleControls(c,names) {
  for(const name of names) {
    const button=c.control(name);
    await button.waitFor();
    const box=await button.evaluate(el=>{
      const {x,y,width:w,height:h}=el.getBoundingClientRect();
      return {x,y,w,h,ok:x>=-1 && y>=-1 && x+w<=innerWidth+1 && y+h<=innerHeight+1 &&
        el.contains(document.elementFromPoint(x+w/2,y+h/2))};
    });
    assert(box.ok,c.id+' unreachable control '+name+' '+JSON.stringify(box));
  }
}

async function openLobby(c) {
  await c.press('open');
  await phase(c,'lobby');
  await until(async()=> (await c.state())?.connected,'connection');
  assert.equal(c.stats.opened-c.stats.closed,1,'expected exactly one active socket');
}

async function lifecycle(c) {
  const baseline=c.stats.opened;
  for(let n=0;n<20;n++) {
    await openLobby(c);
    await c.press('close');
    await until(()=>c.stats.opened===c.stats.closed,'WebSocket cleanup #'+(n+1));
  }
  assert.equal(c.stats.opened-baseline,20);
  report.lobbyClosures=20;
}

async function queue(c,view) {
  await c.press('match');
  const started=Date.now();
  await phase(c,'queue');
  await visibleControls(c,['minimize','cancel']);
  await c.shot('03-search');
  await c.page.locator('.net-search-title',{hasText:'暂时无人应战'}).waitFor({timeout:18000});
  const elapsed=Date.now()-started;
  assert(elapsed>=3900&&elapsed<6000,'unexpected queue prompt time '+elapsed);
  view.waitMs=elapsed;
  // Inspect the same frame for all controls before the six-second auto transition.
  const controls=await c.page.locator('[data-pvp]:visible').evaluateAll(nodes=>nodes.map(el=>{
    const {x,y,width:w,height:h}=el.getBoundingClientRect();
    return {key:el.dataset.pvp,text:el.innerText,x,y,w,h,ok:w>0&&h>0&&x>=-1&&y>=-1&&
      x+w<=innerWidth+1&&y+h<=innerHeight+1&&el.contains(document.elementFromPoint(x+w/2,y+h/2))};
  }));
  for(const key of ['continue','spar','minimize','cancel']){
    const button=controls.find(b=>b.key===key);
    assert(button?.ok,c.id+' unreachable control '+key+' '+JSON.stringify(button));
  }
  assert(!controls.some(b=>b.key==='warmup'));
  assert.match(controls.find(b=>b.key==='spar').text,/AI 教官/);
  // Large DPR2 captures can take longer than the 4–6 s prompt window.
  await c.press('continue');
  await c.page.locator('.net-search-title',{hasText:'仅等真人统帅'}).waitFor();
  await c.shot('04-empty-queue');
  await sleep(Math.max(0,6250-(Date.now()-started)));
  await phase(c,'queue');
  await c.press('cancel');
  await phase(c,'lobby');
}

async function copyLink(c,home,name,key,id) {
  await c.page.evaluate(()=>{window.__copiedLink=null});
  await c.press(name);
  const href=await until(()=>c.page.evaluate(()=>window.__copiedLink),'copied '+key);
  const url=new URL(href);
  assert.equal(url.origin,home.origin);
  assert.equal(url.pathname,home.pathname);
  assert.equal(url.searchParams.get(key),String(id));
  assert.deepEqual([...url.searchParams.keys()],[key]);
  assert(!url.hash && !url.username && !url.password);
  return url;
}

async function friend(a,b,home,view,index) {
  await a.press('create');
  const host=await phase(a,'room');
  const room=String(host.room);
  assert.match(room,/^[0-9]{4}$/);
  assert.equal(host.side,0);
  await roomGeometry(a,view);
  const link=await copyLink(a,home,'room-copy','room',room);
  const header=a.page.locator('.net-panel > header');
  await header.locator('.net-alert').waitFor({state:'visible'});
  view.copyGap=await header.evaluate((el,code)=>{
    const title=el.querySelector('h2'), note=el.querySelector('.net-alert');
    const t=title.getBoundingClientRect(), n=note.getBoundingClientRect();
    const exit=el.querySelector('button').getBoundingClientRect();
    if(!title.textContent.endsWith(code) || note.textContent!=='已复制链接' ||
       title.scrollWidth>title.clientWidth+1 || t.height>parseFloat(getComputedStyle(title).lineHeight)+1 ||
       Math.max(t.right,n.right)>exit.left-7 || n.bottom>el.getBoundingClientRect().bottom+1)return -1;
    return Math.max(n.left-t.right,n.top-t.bottom);
  },room);
  assert(view.copyGap>=8,'room number / copy notice gap '+view.copyGap);
  await a.shot('05-host-room');
  const rule=a.control('rule'), map=a.control('map');
  assert.equal(await rule.inputValue(),'fair');
  assert.equal(await map.locator('option').count(),6);
  if(!live) {
    await rule.selectOption('free');
    await a.shot('06-free-rules');
    await rule.selectOption('fair');
    await map.selectOption({index:index%6});
  }
  await b.enter(link);
  const guest=await phase(b,'room');
  assert.equal(guest.side,1);
  assert.equal(String(guest.room),room);
  assert.equal(await b.page.locator('.starter-guide:visible,.starter-tabs:visible').count(),0,
    'new guest must bypass onboarding');
  await roomGeometry(b,view);
  await b.shot('07-guest');
  await b.press('faction',index%2?'alliance':'horde');
  assert.equal(await b.page.locator('[data-pvp="preset"]').count(),5);
  await b.press('preset',index%5);
  await b.shot('08-guest-team');
  await a.press('ready');
  await a.shot('09-host-ready');
  await b.press('ready');
  await phase(b,'countdown');
  await b.shot('10-countdown');
  const states=await Promise.all([phase(a,'battle'),phase(b,'battle')]);
  assert.deepEqual(states.map(s=>s.side),[0,1]);
  return link;
}

async function hand(c) {
  const energy=(await c.state()).elixir[0];
  const cards=await c.page.locator('[data-pvp="card"]').evaluateAll(nodes=>nodes.map(el=>({
    id:Number(el.dataset.id),slot:Number(el.dataset.value),cost:Number(el.dataset.cost)
  })));
  assert.equal(cards.length,4);
  assert(cards.every(card=>card.id>0 && card.cost>0),'hand id or cost missing');
  return {energy,cards};
}

async function tapBoard(c,card,x=.26,z=.69) {
  await c.press('card',card.slot);
  const field=c.page.locator('.pvp-field canvas').first();
  const b=await field.boundingBox();
  assert(b,'missing board');
  const p=[b.x+b.width*x,b.y+b.height*z];
  if(c.page.viewportSize().width<900) await c.page.touchscreen.tap(...p);
  else await c.page.mouse.click(...p);
}

async function deploy(c,side) {
  const {cards,energy}=await hand(c);
  const usable=cards.filter(k=>k.cost<=energy).sort((a,b)=>b.cost-a.cost);
  const card=usable.find(k=>cards.some(other=>other!==k &&
    k.cost+other.cost-energy>=1.8 && k.cost+other.cost-energy<=3.3)) || usable[0];
  assert(card,'no affordable first card');
  await tapBoard(c,card);
  const command=await until(()=>c.deployments.find(d=>d.side===side),'own accepted deploy');
  const sign=side===0?1:-1;
  assert(command.x*sign<0 && command.z*sign>0,'mirrored board input '+JSON.stringify(command));
  return command;
}

async function reserve(c,side) {
  const count=()=>c.deployments.filter(d=>d.side===side).length;
  const {card,prior}=await until(async()=>{
    const {cards,energy}=await hand(c);
    const card=cards.find(k=>k.cost-energy>1 && k.cost-energy<=3.45);
    if(card) return {card,prior:count()};
    if(cards.some(k=>k.cost-energy>3.45)) return false;
    const affordable=cards.filter(k=>k.cost<=energy).sort((a,b)=>b.cost-a.cost);
    if(affordable.length) {
      const n=count();
      await tapBoard(c,affordable[0],.73,.66);
      await until(()=>count()>n,'spender accepted');
    }
    return false;
  },'reservable hand card');
  await tapBoard(c,card,.74,.75);
  await until(async()=> (await c.state()).reserved,'reserve indicator');
  await c.shot('11-reserved');
  await until(async()=>count()>prior && !(await c.state()).reserved,'scheduled command');
  const command=c.deployments.filter(d=>d.side===side)[prior];
  assert(command.x*(side===1?-1:1)>0 && command.z*(side===1?-1:1)>0,'mirrored reserve');
  return command;
}

async function mirrored(a,b,view) {
  const clients=[a,b];
  const snapshots=()=>Promise.all(clients.map(c=>c.state()));
  const target=Math.ceil((Math.max(...(await snapshots()).map(s=>s.tick))+60)/30)*30;
  const release=c=>c.page.evaluate(()=>window.__transportQA.release());
  await Promise.all(clients.map(c=>c.page.evaluate(t=>{window.__transportQA.until=t},target)));
  try {
    await until(()=>clients.every(c=>c.syncs.has(target)), 'same authoritative tick');
    const pair=await until(async()=>{
      const states=await snapshots();
      if(states.every(s=>s.tick===target)) return states;
      assert(states.every(s=>s.tick<=target),'client advanced beyond the observed sync');
    },'both clients at sync '+target);
    const [x,y]=pair;
    assert(x.hash!=null && x.hash===y.hash && x.hash===a.syncs.get(target) && y.hash===b.syncs.get(target),
      'client/server checksum mismatch');
    assert.deepEqual(x.crowns,y.crowns.slice().reverse());
    assert.deepEqual(x.elixir,y.elixir.slice().reverse());
    const normalize=(s,reverse)=>s.sim.units.map(u=>[reverse?1-u.side:u.side,u.id,
      reverse?-u.x:u.x,reverse?-u.z:u.z,u.hp].join(':')).sort();
    assert(x.sim.units.length>0,'empty mirrored board');
    assert.deepEqual(normalize(x,false),normalize(y,true));
    await Promise.all([a.shot('12-side-0'),b.shot('13-side-1')]);
    assert((await snapshots()).every(s=>s.tick===target),'screenshots crossed a tick');
    view.mirror={tick:target,hash:x.hash,units:x.sim.units.length};
  } finally {
    await Promise.all(clients.map(release));
  }
}

async function hubGeometry(c,view) {
  await visibleControls(c,['open']);
  const distance=await c.control('open').evaluate(el=>{
    const a=el.getBoundingClientRect();
    const gaps=[];
    for (const other of document.querySelectorAll('button,a[href],[role="button"],input,select')) {
      if(el.contains(other)||other.contains(el)) continue;
      const b=other.getBoundingClientRect();
      if(!b.width || !b.height || b.right<0 || b.bottom<0 || b.left>innerWidth || b.top>innerHeight ||
          getComputedStyle(other).visibility!=='visible') continue;
      gaps.push(Math.hypot(Math.max(a.left-b.right,b.left-a.right,0),
        Math.max(a.top-b.bottom,b.top-a.bottom,0)));
    }
    return Math.min(...gaps);
  });
  assert(Number.isFinite(distance) && distance>=7.95, 'hub clearance '+distance);
  view.hubGap=distance;
}

async function roomGeometry(c,view) {
  const controls=await c.page.locator('dialog.pvp [data-pvp]:visible').evaluateAll(nodes=>{
    const scroll=new Map();
    const metrics=[];
    for(const el of nodes) {
      if(!el.matches('button,input,select,[role="button"]')) continue;
      for(let p=el.parentElement;p;p=p.parentElement)
        if(!scroll.has(p)) scroll.set(p,[p.scrollLeft,p.scrollTop]);
      el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const {left,top,right,bottom,width,height}=el.getBoundingClientRect();
      const hit=el.contains(document.elementFromPoint(left+width/2,top+height/2));
      const fits=width>0 && height>0 && left>=-1 && top>=-1 && right<=innerWidth+1 && bottom<=innerHeight+1;
      metrics.push({name:el.dataset.pvp,hit:hit || el.disabled===true,fits});
    }
    for(const [node,[left,top]] of scroll) node.scrollTo({left,top,behavior:'instant'});
    return metrics;
  });
  const bad=controls.filter(item=>!item.fits || !item.hit);
  assert(controls.length && !bad.length,c.id+' room boundary '+JSON.stringify(bad));
  view.roomControls[c.id]=controls.length;
}

async function reconnect(c,view) {
  const old=await c.state();
  const start=Date.now(), before=c.stats.opened;
  c.stats.simulatingOffline=true;
  await c.page.context().setOffline(true);
  try {
    await c.page.evaluate(()=>window.__transportQA.close());
    await until(async()=>!(await c.state())?.connected,'offline overlay',3000);
    await c.shot('17-reconnect');
    await sleep(Math.max(0,5050-(Date.now()-start)));
  } finally {
    await c.page.context().setOffline(false);
    c.stats.simulatingOffline=false;
  }
  const restored=await until(async()=>{
    const s=await c.state();
    return c.stats.opened>before && s?.connected && s.phase==='battle' && s.tick>old.tick+220 && s;
  },'same seat recovery',9500);
  assert.equal(restored.side,old.side);
  assert.equal(restored.room,old.room);
  view.reconnectMs=Date.now()-start;
  await c.shot('18-resumed');
}

// Inspect the real hand at both seats, including changes after consuming a slot.
async function inspectDuel(c,bottom,top){
  const report=await c.page.evaluate(()=>{
    const field=document.querySelector('.net-duel');
    const rect=el=>el.getBoundingClientRect();
    const buttons=Array.from(field.querySelectorAll('.net-hand button.hs-card'));
    const next=field.querySelector('.net-hand .upcoming');
    const hand=buttons.map(el=>({
      id:el.dataset.id,number:el.dataset.value,
      visible:['.hs-frame','.hs-portrait-well','.cost','.hs-atk','.hs-hp'].every(sel=>{
        const node=el.querySelector(sel);return node&&rect(node).width>0&&rect(node).height>0;
      }),
      atk:el.querySelector('.hs-atk').textContent,hp:el.querySelector('.hs-hp').textContent,
      level:el.querySelector('.hs-sub').textContent,quality:/\bq[1-5]\b/.test(el.className)
    }));
    const boxes=[...buttons,next,field.querySelector('[data-pvp=arrow]')].map(rect);
    return {bottom:field.dataset.bottom,top:field.dataset.top,hand,next:next.dataset.id,cost:next.innerText,
      fits:boxes.every((b,i)=>b.width>0&&b.height>0&&b.top>=0&&b.bottom<=innerHeight+1&&b.right<=innerWidth+1&&
        (i===0?b.left>=0:b.left>=boxes[i-1].right-1))};
  });
  assert.equal(report.bottom,bottom);assert.equal(report.top,top);
  assert.equal(report.hand.length,4);
  assert(report.hand.every(x=>x.visible&&x.quality&&+x.hp>0&&Number.isFinite(+x.atk)&&x.level.includes('Lv.9')),JSON.stringify(report));
  assert(report.fits&&+report.next>0&&/下张/.test(report.cost)&&/\d+\s*费/.test(report.cost),JSON.stringify(report));
  return report;
}

async function readScore(c){
  const score=c.page.locator('.net-final-score');
  await score.waitFor({state:'visible'});
  const text=await score.textContent();
  assert.match(text,/我方\s*\d+ – \d+\s*对手/);
  await sleep(150);
  assert.equal(await score.textContent(),text,'countdown clobbered settled score');
  assert.equal(await c.page.locator('.net-versus b').count(),2);
  assert.equal(await c.page.locator('.net-ledger table').count(),2);
  return text.match(/\d+/g).map(Number);
}

async function emote(a,b,view) {
  await a.press('emotes');
  assert.equal(await a.page.locator('[data-pvp="emote"]:visible').count(),6);
  await a.shot('14-quick-chat');
  await a.press('emote',2);
  await until(()=>b.stats.commands.emote===1,'one emote');
  await b.page.locator('.net-bubble.top:visible').waitFor();
  view.chat=await b.page.evaluate(()=>{
    const r=document.querySelector('.net-bubble.top').getBoundingClientRect();
    const cues=Array.from(document.querySelectorAll('.net-table .myth-cue'));
    // Short landscape uses a sidebar. Check real edge separation in either axis.
    const protectedNodes=document.querySelectorAll('.net-table,.net-duel header :is(b,.score,.rtt,button)');
    const gaps=[...cues,...protectedNodes].map(el=>el.getBoundingClientRect()).filter(b=>b.width&&b.height)
      .map(b=>Math.max(b.top-r.bottom,r.top-b.bottom,b.left-r.right,r.left-b.right));
    return {minGap:Math.min(...gaps),cues:cues.length};
  });
  assert(view.chat.minGap>=4,'battle cry overlaps the arena, cut-in or player controls '+JSON.stringify(view.chat));
  await b.shot('15-chat-received');
}

async function spectate(c,link) {
  await c.enter(link);
  const s=await phase(c,'battle');
  assert(s.spectator && s.side===2,'third visitor should spectate');
  await c.page.locator('.pvp-field canvas').first().waitFor();
  assert.equal(await c.page.locator('[data-pvp="card"]:visible,[data-pvp="arrow"]:visible').count(),0);
  await c.shot('16-audience');
}

// Use only visible controls, never a game hook, to play production friend rooms.
async function playThrough(a,b,view) {
  const started=Date.now(),samples=[[],[]];
  let milestone=-1;
  const turn=async(c,i)=>{
    const s=await c.state();
    if(s.phase==='end')return;
    assert(s.phase==='battle'&&s.connected,'public game disconnected');
    samples[i].push(s.rtt);
    const arrow=c.control('arrow');
    try{
      // V41 measures at least 200 paired syncs. Open defensively in one lane
      // before playing the full hand in the final minute.
      if(flagSuite&&s.tick<4200)return;
      if(await arrow.isEnabled({timeout:1500}))await c.press('arrow');
      else{
        const {cards,energy}=await hand(c);
        const card=cards.filter(x=>x.cost<=energy).sort((x,y)=>y.cost-x.cost)[0];
        if(card)await tapBoard(c,card,i?.73:.27,i?.69:.64);
      }
    }catch(err){
      if((await c.state()).phase!=='end')throw err;
    }
  };
  while((await a.state()).phase!=='end'){
    assert(Date.now()-started<200000,'natural battle timeout');
    await Promise.all([turn(a,0),turn(b,1)]);
    const t=Math.floor((Date.now()-started)/15000);
    if(t!==milestone){
      milestone=t;
      console.log('Duel',Math.round((Date.now()-started)/1000),'s, commands',a.stats.commands,'RTT ms',samples.map(l=>l.at(-1)));
      write();
    }
    await sleep(780);
  }
  await phase(b,'end');
  view.deployments=[0,1].map(side=>a.deployments.filter(d=>d.side===side).length);
  assert(view.deployments.every(n=>n>=2));
  assert(!a.stats.commands.surrender&&!a.stats.commands.timeout);
  view.latency=samples.map(values=>{
    values.sort((x,y)=>x-y);
    return {count:values.length,p50:values[Math.floor(values.length*.5)],p95:values[Math.floor(values.length*.95)]};
  });
}
async function finishMatch(a,b,view) {
  const natural=live||process.env.AF_PVP_FULL==='1';
  if(natural)await playThrough(a,b,view);
  await until(async()=> (await a.state()).tick>=360,'play enough frames for replay');
  const rtts=await Promise.all([a,b].map(async c=>(await c.state()).rtt));
  assert(rtts.every(t=>Number.isFinite(t)&&t>=0),'missing RTT data');
  view.rttMs=rtts;
  const ticks=[...a.syncs.keys()].filter(t=>b.syncs.has(t));
  assert(ticks.length>1);
  for(const tick of ticks) {
    assert(a.syncs.get(tick)!=null);
    assert.equal(a.syncs.get(tick),b.syncs.get(tick),'sync '+tick);
  }
  view.commonSyncs=ticks.length;
  if(!natural){
    await b.press('surrender');
    await b.shot('19-confirm-resign');
    await b.press('confirm');
  }
  const [x,y]=await Promise.all([phase(a,'end'),phase(b,'end')]);
  assert(x.replay && typeof x.replay==='string' && x.replay===y.replay);
  assert.equal(x.tick,y.tick);
  assert(x.hash!=null && x.hash===y.hash);
  const bytes=a.stats.replayBytes;
  assert(bytes>0 && bytes<16384,'invalid replay byte count');
  view.final={tick:x.tick,hash:x.hash,replay:x.replay,bytes};
  view.scores=await Promise.all([readScore(a),readScore(b)]);
  assert.deepEqual(view.scores[0],view.scores[1].slice().reverse());
  await Promise.all([a.shot('20-result-a'),b.shot('21-result-b')]);
  await b.page.locator('.net-ledger summary').click();
  await b.page.locator('.net-ledger table').first().waitFor({state:'visible'});
  view.mvp=await b.page.locator('.net-ledger [aria-label=MVP]').count();
  if(natural)assert(view.mvp>0);
  await b.shot('21b-damage');
  await b.page.locator('.net-ledger summary').click();
  return x;
}

async function replay(c,link,result,view) {
  await c.enter(link);
  await phase(c,'replay');
  await c.shot('22-replay');
  await c.press('speed');
  await c.shot('23-replay-fast');
  const end=await phase(c,'end',Math.max(18000,result.tick*1000/60+6000));
  assert.equal(end.hash,result.hash,'replay checksum');
  assert.equal(end.tick,result.tick,'replay final tick');
  await c.shot('24-replay-end');
  view.replayVerified=true;
}

async function rematch(a,b) {
  await a.press('rematch');
  await a.shot('25-rematch-request');
  await b.press('rematch');
  const [x,y]=await Promise.all([phase(a,'battle'),phase(b,'battle')]);
  assert.equal(x.room,y.room);
  assert(x.tick<180 && y.tick<180,'old match carried over');
  await a.shot('26-rematch');
  await a.press('surrender');
  await a.press('confirm');
  await Promise.all([phase(a,'end'),phase(b,'end')]);
}

async function paired(browsers,home,view) {
  assert(!live);
  const clients=[];
  try {
    for(const [i,browser] of browsers.entries()) {
      const c=await client(browser,home,view,'paired'+i,true);
      clients.push(c);
      await c.enter();
      await openLobby(c);
    }
    // Open both lobbies first. Once a player queues the hub CTA becomes instant accept.
    const [a,b]=clients;
    await a.press('match');
    await phase(a,'queue');
    await b.press('match');
    const states=await Promise.all(clients.map(c=>phase(c,'countdown')));
    assert.equal(states[0].room,states[1].room);
    assert.deepEqual(states.map(s=>s.side),[0,1]);
    await a.shot('00-paired');
    await Promise.all(clients.map(c=>phase(c,'battle')));
    await Promise.all([deploy(a,0),deploy(b,1)]);
    await a.press('surrender');
    await a.press('confirm');
    const [x,y]=await Promise.all(clients.map(c=>phase(c,'end')));
    assert(x.replay && x.replay===y.replay && x.hash===y.hash);
    for(const c of clients) await c.finish();
    report.paired=true;
  } finally {
    await Promise.allSettled(clients.map(c=>c.page.context().close()));
  }
}

async function runCase(browsers,home,size,index) {
  const view={size,shots:[],clients:{},roomControls:{}};
  report.cases.push(view);
  const clients=[];
  const join=async(which,id,veteran=false)=>{
    const c=await client(browsers[which],home,view,id,veteran);
    clients.push(c);
    return c;
  };
  try {
    if(!live && index===0) await paired(browsers,home,view);
    const a=await join(0,'host',true);
    await a.enter();
    await a.page.locator('.hub').waitFor();
    await hubGeometry(a,view);
    await a.shot('01-hub');
    if(!live && index===0) await lifecycle(a);
    await openLobby(a);
    await a.shot('02-lobby');
    if(!live) await queue(a,view);
    const b=await join(1,'guest');
    const roomLink=await friend(a,b,home,view,index);
    const [left,right]=await Promise.all([deploy(a,0),deploy(b,1)]);
    assert(left.x<0 && right.x>0);
    view.deployTick=[left.tick,right.tick];
    if(!live) {
      await reserve(b,1);
      await mirrored(a,b,view);
    } else {
      await Promise.all([a.shot('12-side-0'),b.shot('13-side-1')]);
    }
    view.hands=await Promise.all([inspectDuel(a,'alliance',index%2?'alliance':'horde'),
      inspectDuel(b,index%2?'alliance':'horde','alliance')]);
    await emote(a,b,view);
    if(!live) {
      const viewer=await join(0,'watch');
      await spectate(viewer,roomLink);
      await until(async()=> (await a.state()).spectators>=1,'audience count');
      if(index===0) await reconnect(b,view);
      else await a.shot('18-crowd');
    }
    const result=await finishMatch(a,b,view);
    const replayLink=await copyLink(a,home,'replay-copy','replay',result.replay);
    const reader=await join(1,'replay');
    await replay(reader,replayLink,result,view);
    if(!live) {
      await rematch(a,b);
      assert(view.shots.length>=20);
    }
    for(const c of clients) {
      assert(c.stats.opened>0 && c.stats.packets>0,c.id+' no real socket traffic');
      await c.finish();
    }
    assert.deepEqual(report.errors,[]);
    view.pass=true;
    console.log('PASS',size.join('x'),view.shots.length,'screens, RTT',view.rttMs,
      'ms, common syncs',view.commonSyncs,'replay tick',result.tick);
  } catch(e) {
    for(const c of clients) if(!c.page.isClosed()) {
      await c.shot('failure-'+c.id).catch(()=>{});
      const s=await c.state().catch(()=>null);
      console.error(c.id,s?.phase,s?.tick,c.stats,report.errors);
    }
    throw e;
  } finally {
    await Promise.allSettled(clients.map(c=>c.page.context().close()));
    write();
  }
}

module.exports={withServer,client,phase,until,visibleControls,openLobby,hubGeometry,inspectDuel,
  deploy,emote,finishMatch,copyLink,replay,sizes,report,write,live,out};

if(require.main===module)withServer(async home=>{
  const browsers=[];
  const opts={headless:true,executablePath:process.env.CHROME_PATH,
    args:['--use-gl=angle','--disable-background-networking','--disable-background-timer-throttling',
      '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']};
  try {
    for(let i=0;i<2;i++) browsers.push(await chromium.launch(opts));
    const selected=live?[[390,844]]:sizes;
    for(const [index,size] of selected.entries()) await runCase(browsers,home,size,index);
    const total=report.cases.reduce((n,v)=>n+v.shots.length,0);
    if(!live) assert(report.paired && report.lobbyClosures===20 && total>=140);
    console.log('PASS',report.transport,selected.length,'viewports,',total,'screens',out);
  } finally {
    await Promise.allSettled(browsers.map(browser=>browser.close()));
    write();
  }
}).catch(e=>{console.error(e);process.exitCode=1});
