'use strict';
// Local certification only. No live origin, production bundle override or external probe.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const root=process.env.AF_QA_OUT||fs.mkdtempSync(path.join(os.tmpdir(),'frontlines-'));
const dir=path.join(root,'v47');
const env={...process.env,AF_QA_OUT:dir,PYTHONDONTWRITEBYTECODE:'1'};
for(const k of ['AF_PVP_URL','AF_PVP_CANDIDATE','AF_PVP_DIST','AF_QUEUE_PROBE','VITE_STATS_HOSTS','NODE_PATH'])delete env[k];
fs.mkdirSync(dir,{recursive:true});
const read=file=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
function run(exe,args,where=dir){
  console.log('Checking',args.join(' '));
  const result=spawnSync(exe,args,{stdio:'inherit',env:{...env,AF_QA_OUT:where}});
  if(result.error)throw result.error;
  assert.equal(result.status,0,args.join(' '));
}
const node=(file,...args)=>run(process.execPath,['src/qa/'+file,...args]);
node('stats-hosts.cjs');
node('probe-test.cjs');
run('python3',['-B','tools/insights/test_report.py']);
run(process.execPath,['src/qa/v47-balance.mjs'],root);
const cells=read('balance.json');
assert.equal(cells.length,32);
node('v42-stage9-rapid.mjs');
const {passed,pvp}=read('v42/balance.json');
assert(passed&&pvp.length===6&&pvp.every(m=>m.ticks===3600));
node('v43-pvp-bot-ui.cjs');
const ranking=read('v43/geometry.json');
assert(ranking.passed&&ranking.views.length===7&&ranking.views.every(v=>v.autoMs>=5800&&v.autoMs<9000&&v.preempted&&v.released));
run(process.execPath,['src/qa/v47-room.cjs'],root);
const {cases}=read('friends.json');
assert(cases.length===7&&cases.every(v=>v.pass&&v.life.peak===1));
node('stress.cjs','--ultimate');
const stress=['mobile','origin','desktop'].map(name=>{
  const r=read('stress-'+name+'.json');
  assert(r.pass&&!r.errors.length&&r.profile.name===name&&new Set(r.maps.map(m=>m.id)).size===6);
  for(const m of r.maps)assert(m.frames===540&&m.maxCalls<=10&&m.over25===0&&m.fps>=59.95&&m.p99<18&&m.minUnits>=30&&m.minBatched>=30&&m.cutinFrames>0);
  return r.maps;
}).flat();
const summary={games:cells.reduce((n,c)=>n+c.n,0),pvp,queueMs:ranking.views.map(v=>v.autoMs),
  friends:cases.map(v=>v.size),frames:stress.reduce((n,m)=>n+m.frames,0),maxCalls:Math.max(...stress.map(m=>m.maxCalls)),
  minFPS:Math.min(...stress.map(m=>m.fps)),over25:stress.reduce((n,m)=>n+m.over25,0)};
assert.equal(summary.frames,9720);
fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(summary,null,2));
console.log('PASS V47',summary);
