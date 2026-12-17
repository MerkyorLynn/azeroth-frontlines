type Counts={online:number;waiting:number;playing:number};
export class PvpBeacon {
  private active?:HTMLElement;
  private timer=0;
  private request?:AbortController;
  private unsupported=false;
  private started=false;
  private proven=false;
  private retried=false;
  constructor(private target:()=>HTMLElement|undefined){
    for(const event of ['visibilitychange','pageshow','online','offline'])
      window.addEventListener(event,()=>this.refresh());
    window.addEventListener('pagehide',()=>this.stop());
  }
  private paint(el:HTMLElement,c?:Counts){
    const n=c?.waiting??0;
    if(el.dataset.pvp==='match-now'){
      const idle=el.parentElement?.querySelector<HTMLElement>('.net-icebreaker');
      if(idle)idle.hidden=!c||n>0;
      el.hidden=!n;
      el.textContent=n?'⚔ 恰有 '+n+' 位真人统帅正在求战 · 立即应战 ›':'';
    }else{
      el.classList.toggle('net-demand',n>0);
      el.querySelector('small')!.textContent=n?'● '+n+' 人求战秒开':c?.playing?'● '+c.playing+' 人激战中':
        c&&c.online>=2?'● '+c.online+' 位统帅在线':c?'● 联机就绪':
        navigator.onLine?'● 网络在线':'网络离线';
    }
  }
  stop(){
    clearTimeout(this.timer);this.request?.abort();this.request=undefined;
    if(this.active?.isConnected)this.paint(this.active);
    this.active=undefined;
  }
  refresh(){
    const el=this.target();
    if(el && el===this.active && document.visibilityState==='visible' && navigator.onLine)return;
    this.stop();
    if(!el||document.visibilityState!=='visible')return;
    this.paint(el);
    if(this.unsupported||!navigator.onLine||!/^https?:$/.test(location.protocol))return;
    this.active=el;
    if(!this.started&&performance.now()<2500){
      this.timer=window.setTimeout(()=>void this.poll(el),180);
    }else void this.poll(el);
  }
  private async poll(el:HTMLElement){
    if(this.active!==el)return;
    if(this.target()!==el||document.visibilityState!=='visible'){this.stop();return}
    this.started=true;
    const controller=this.request=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),this.proven?4000:6500);
    try{
      const res=await fetch('./pvp',{cache:'no-store',signal:controller.signal,priority:'high'});
      if(this.request!==controller)return;
      if(res.status===404 || res.status===405 || (res.ok&&!res.headers.get('content-type')?.includes('application/json'))){
        this.unsupported=true;this.stop();return;
      }
      if(!res.ok)throw Error();
      const values:Counts=await res.json();
      if(![values.waiting,values.playing,values.online].every(n=>Number.isInteger(n)&&n>=0&&n<=2048)||
        values.waiting+values.playing>512||values.waiting+values.playing>values.online)throw Error();
      if(this.request===controller&&this.target()===el){
        this.paint(el,values);
        this.proven=true;
      }
    }catch{
      if(this.request===controller)this.paint(el);
    }finally{
      clearTimeout(timeout);
      if(this.request===controller){
        this.request=undefined;
        // A cold failure gets one short retry. Hiding the page or changing
        // screens clears request ownership, so cancellation never spends it.
        const fast=!this.proven&&!this.retried;
        if(fast)this.retried=true;
        this.timer=window.setTimeout(()=>void this.poll(el),fast?2200:10000);
      }
    }
  }
}
