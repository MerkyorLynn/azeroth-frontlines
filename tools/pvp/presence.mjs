import { createHash, randomBytes } from 'node:crypto';

// Insertion order is expiry order. Never persist these process-local keys.
export class Presence {
  #salt=randomBytes(32);
  #activePeers=new Map();
  constructor(now=()=>performance.now()){this.now=now}
  key(ip,agent=''){
    return createHash('sha256').update(this.#salt).update(ip||'').update('|').update(agent).digest('hex').slice(0,32);
  }
  touch(key){
    const peers=this.#activePeers;
    peers.delete(key);
    if(peers.size>=2048)peers.delete(peers.keys().next().value);
    peers.set(key,this.now());
  }
  prune(){
    const expiry=this.now()-90000;
    for(const [key,t] of this.#activePeers){
      if(t>expiry)break;
      this.#activePeers.delete(key);
    }
  }
  get size(){this.prune();return this.#activePeers.size}
}
