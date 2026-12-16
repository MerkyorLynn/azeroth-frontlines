import { battleImage, warmMotion, velocityFor } from '../engine/motion';
import { portraitUrl } from './common';
import type { PvpArmy } from '../engine/CombatSim';

// The current lobby owns the decoded portraits. Reuse in-flight work across
// seat/ready messages. Drop stale presets as soon as the roster changes.
export class PvpAssets {
  private cache=new Map<string,Promise<HTMLImageElement>>();
  state={ids:[] as number[],urls:[] as string[],cards:0,images:0,motion:0,ready:false};
  warmPvpAssets(armies: PvpArmy[], origins:readonly number[]) {
    const ids=Array.from(new Set(armies.flatMap(a=>a.deck)));
    const urls=Array.from(new Set(ids.flatMap(id=>[portraitUrl(id),portraitUrl(id,origins.includes(id))])));
    if(this.state.ready && urls.join('|')===this.state.urls.join('|'))return;
    const state=this.state={ids,urls,cards:ids.length,images:0,motion:0,ready:false};
    const images=new Map<string,Promise<HTMLImageElement>>();
    for(const url of urls){
      let task=this.cache.get(url);
      if(!task){
        const img=new Image();
        img.decoding='async';img.fetchPriority='high';img.src=url;
        task=img.decode().then(()=>img);
        const current=task;
        void task.catch(()=>{if(this.cache.get(url)===current)this.cache.delete(url)});
      }
      images.set(url,task);
    }
    this.cache=images;
    warmMotion(ids,[],true);
    const ready=()=>{this.state.ready=this.state.images===this.state.urls.length&&this.state.motion===this.state.cards};
    for(const task of images.values())void task.then(()=>{
      if(this.state===state){this.state.images++;ready()}
    }).catch(()=>{});
    for(const id of ids)void Promise.all([battleImage(id),velocityFor(id)]).then(([,vectors])=>{
      if(this.state===state&&vectors){this.state.motion++;ready()}
    }).catch(()=>{});
  }
}
