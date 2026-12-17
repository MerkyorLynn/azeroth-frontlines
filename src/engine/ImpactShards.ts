export const SUB_CAP = 112;
export const enum Element { Ember, Frost, Fel, Star, Storm, Leaf }

export function elementOf(id: number, ice = false, bolt = false) {
  switch (id) {
    case 244: case 144: case 234: case 208: case 901: return Element.Frost;
    case 145: case 138: return Element.Fel;
    case 134: case 252: case 142: case 136: case 153: case 154: return Element.Storm;
    case 238: case 242: case 235: case 239: return Element.Leaf;
    case 243: case 237: case 253: case 240: case 245: case 254: return Element.Star;
    case 151: case 251: case 114: case 150: return Element.Ember;
    default: return ice ? Element.Frost : bolt ? Element.Storm : Element.Ember;
  }
}
export const spellInk = [0xff6921, 0x40cbff, 0x80ff24, 0xffbc45, 0x9374ff, 0x3afab0];
const hot = [0xfff7be, 0x35cfff, 0xdcff82, 0xfffbe0, 0xb7fdff, 0xebffb1];
const cool = [0xff3412, 0xf2ffff, 0x1caa38, 0xffac32, 0x8545ff, 0x32eaa0];
const floor = .05, gravity = 21;
function mix(a:number,b:number,t:number) {
  const red = a >> 16, green = a >> 8 & 255, blue = a & 255;
  return ((red + ((b >> 16) - red) * t) << 16) |
    ((green + ((b >> 8 & 255) - green) * t) << 8) | (blue + ((b & 255) - blue) * t);
}

// Each slot is born once at field construction. Analytical contact time
// avoids a second bounce or ground tunnelling after a long render frame.
export class ImpactShards {
  readonly slots = Array.from({length: SUB_CAP}, () => ({
    x:0,z:0,h:0,vx:0,vz:0,vy:0,age:0,life:0,contact:0,rebound:0,
    spin:0,scale:0,shape:0,kind:Element.Ember,
  }));
  cursor = 0;
  clear() {
    for (let i=0;i<SUB_CAP;i++) this.slots[i].life=0;
    this.cursor=0;
  }
  burst(x:number,z:number,h:number,kind:Element,strong:boolean) {
    const height=Math.max(floor,h), n=strong?8:4;
    const offset=this.cursor*2.39996+x*.53-z*.37;
    for(let i=0;i<n;i++) {
      const p=this.slots[this.cursor];
      this.cursor=(this.cursor+1)%SUB_CAP;
      const angle=offset+i*6.283185/n, seed=(i*7+this.cursor*3)%13/13;
      const radial=(strong?2.9:1.94)*(.55+seed*.68);
      p.x=x; p.z=z; p.h=height;
      p.kind=kind; p.age=0;
      p.vx=radial*Math.cos(angle); p.vz=radial*Math.sin(angle);
      p.vy=1.85+seed*2.4;
      p.spin=(i%2?-1:1)*(3+seed*7);
      p.shape=kind===Element.Frost ? (i%3===0?6:2) :
        kind>=Element.Star ? (i===0?1:8) : (i%2?2:0);
      p.scale=(strong?1:.78)*(.78+seed*.4)*
        (p.shape===6?.42:p.shape===2?.24:p.shape===8?.33:.29);
      const impact=Math.sqrt(p.vy*p.vy+2*gravity*(height-floor));
      p.contact=(p.vy+impact)/gravity;
      p.rebound=impact*.32;
      p.life=p.shape===1?.33:p.contact+2*p.rebound/gravity;
    }
  }
  // No temporary vector, colour, callback or per-particle object.
  sample(i:number,dt:number) {
    const p=this.slots[i];
    if(p.age>=p.life || (p.age+=dt)>=p.life)return false;
    const t=p.age, k=t/p.life, after=t-p.contact;
    const travel=after>0?p.contact+.53*after:t;
    this.x=p.x+p.vx*travel;
    this.z=p.z+p.vz*travel;
    this.h=Math.max(floor,after>0?floor+after*(p.rebound-.5*gravity*after):p.h+t*(p.vy-.5*gravity*t));
    this.color=mix(hot[p.kind],cool[p.kind],k);
    this.alpha=.96*(1-k*k);
    this.size=p.scale*(1-.42*k);
    if(p.shape===1){
      this.x=p.x;this.z=p.z;this.h=floor;this.size=.32+1.23*k;
    }
    return true;
  }
  x=0; z=0; h=0; color=0; alpha=0; size=0;
}
