// Compile the actual client with and without a host list. The VM has no network.
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const vm = require('node:vm');
const crypto = require('node:crypto').webcrypto;

function compile(hosts) {
  return new vm.Script(buildSync({
    entryPoints:['src/platform/analytics.ts'],format:'cjs',bundle:true,write:false,
    define:{ 'import.meta.env.VITE_STATS_HOSTS':JSON.stringify(hosts) ?? 'undefined' }
  }).outputFiles[0].text);
}
async function run() {
  const empty = compile();
  const optIn = compile(' STATS.EXAMPLE.TEST, , backup.example.test ');
  let count = 0;
  async function sample(program, expects, {host='stats.example.test', match={}, privacy={}, choice}={}) {
    const bag = new Map(), calls = [], handlers = {};
    if (choice) bag.set('af.stats.choice',choice);
    const storage = {getItem:k=>bag.get(k),setItem:(k,v)=>bag.set(k,v),removeItem:k=>bag.delete(k)};
    const module = { exports:{} };
    const target = { addEventListener:(name,cb)=>{handlers[name]=cb;} };
    program.runInNewContext({module, crypto, Blob, performance, setInterval(){}, setTimeout(){}, clearTimeout(){},
      location:{hostname:host,protocol:'https:',pathname:'/azeroth-frontlines/',...match},
      navigator:{...privacy,sendBeacon:(url,body)=>{calls.push({url,body});return true;}},
      document:target, window:target, localStorage:storage, sessionStorage:storage});
    module.exports.metrics.init(()=> 'hall',()=> '');
    handlers.pagehide?.();
    assert.equal(bag.has('af.stats.browser'),expects);
    assert.equal(calls.length, Number(expects));
    count++;
    if (expects) {
      assert.equal(calls[0].url,'/azeroth-frontlines/events');
      const data = JSON.parse(await calls[0].body.text());
      assert.equal(data.rows[0][2],'enter');
      assert.equal(data.rows.at(-1)[2],'exit');
      return data;
    }
  }
  await sample(empty,false);
  const fixture=await sample(optIn,true);
  await sample(optIn,true,{host:'backup.example.test'});
  await sample(optIn,false,{host:'stats.example.test.unrelated.test'});
  await sample(optIn,false,{host:'frontlines.invalid'});
  await sample(optIn,false,{match:{pathname:'/azeroth-frontlines-copy/'}});
  await sample(optIn,false,{match:{protocol:'http:'}});
  for (const privacy of [{doNotTrack:'1'},{globalPrivacyControl:true},{webdriver:true}])
    await sample(optIn,false,{privacy});
  await sample(optIn,false,{choice:'off'});
  if (process.argv.includes('--fixture')) process.stdout.write(JSON.stringify(fixture));
  else console.log('PASS', count, 'telemetry cases, no network');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
