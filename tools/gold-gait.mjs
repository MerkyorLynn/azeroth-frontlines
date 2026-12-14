// Offline contact solver for the twenty-one V24 gold and bond heroes.
// Original right-facing painted plates are the only texture source. Bake the
// stance and swing as separate articulated layers, so one boot can cross the
// other in depth without folding either silhouette. No runtime mesh updates.
import { PNG } from 'pngjs';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { checkContours, cleanEdges } from './contours.mjs';

const S = 192, floor = 174, tau = 2 * Math.PI;
const profiles = {
  // hip X,Y; planted reference cell; knee row, ankle row, ankle X;
  // lower boundary of the mantle / tabard / prop in contact cell 0,
  // then the two silhouette edges of the leg at measured stations.
  133:[94,129,1,149,162,105,
    [0,129,62,129,73,137,85,142,94,146,108,134,120,128,129,119,192,119],
    [131,100,118,139,94,122,149,95,120,158,96,118,164,89,122,174,89,130]],
  134:[97,125,1,138,159,105,
    [0,141,61,139,73,122,93,129,102,124,98,136,90,150,101,151,102,157,112,150,120,127,132,123,144,118,192,117],
    [118,102,113,123,95,114,132,91,116,141,93,120,150,93,118,159,91,121,166,86,133,174,86,135]],
  135:[83,122,1,143,160,89,
    [0,128,53,129,68,134,81,130,89,123,91,117,101,118,110,120,117,112,133,133,192,133],
    [118,83,94,124,77,98,136,75,102,143,74,105,152,76,101,163,72,106,174,72,116]],
  138:[95,128,1,151,163,109,
    [0,158,52,149,63,143,75,141,80,159,85,156,99,143,87,165,96,169,116,154,127,143,140,141,192,139],
    [142,103,118,150,101,119,154,100,120,160,99,124,169,94,135,174,94,138]],
  142:[100,113,1,135,161,111,
    [0,168,50,158,58,148,72,144,80,151,96,136,106,119,112,110,117,113,129,128,128,141,143,146,192,127],
    [113,108,115,123,111,121,133,111,126,140,107,123,148,106,119,159,104,116,168,103,131,174,103,133]],
  237:[99,122,1,137,160,130,
    [0,140,51,146,65,132,84,130,94,118,94,145,108,154,121,141,117,128,132,122,145,114,192,114],
    [122,129,136,131,125,143,139,124,143,145,119,143,154,120,139,162,118,141,174,114,159]],
  238:[100,125,1,145,161,121,
    [0,158,44,157,54,148,70,150,87,146,97,164,107,151,117,151,125,143,131,143,134,151,145,152,150,146,192,147],
    [135,119,122,143,116,126,151,113,127,160,112,127,166,111,137,171,110,144,174,110,144]],
  240:[86,124,1,141,158,113,
    [0,130,44,129,59,122,72,122,82,116,80,132,86,145,100,137,106,128,119,133,143,142,163,151,192,153],
    [130,112,117,138,105,123,145,103,122,156,101,125,163,99,126,174,98,140]],
  243:[88,121,1,139,159,120,
    [0,126,49,122,54,120,70,127,89,137,85,144,100,149,115,141,118,130,124,124,141,116,162,121,192,116],
    [130,124,131,139,123,139,146,119,139,155,110,132,163,105,140,174,100,150]],
  245:[91,121,1,133,159,98,
    [0,138,46,138,56,127,72,118,82,132,93,128,108,114,118,120,121,120,164,135,192,135],
    [117,101,106,121,94,112,135,89,114,142,86,109,152,89,109,161,88,115,174,83,126]],
  125:[90,127,1,145,161,108,
    [0,144,43,143,53,138,65,141,78,135,88,137,81,154,94,149,101,155,108,141,118,136,133,128,141,135,192,136],
    [132,114,119,142,108,123,148,99,124,155,94,121,168,90,135,174,89,136]],
  126:[87,127,1,144,162,105,
    [0,137,39,147,50,136,67,145,72,154,82,150,81,163,91,155,95,160,100,138,100,126,112,122,127,140,192,143],
    [124,104,108,134,101,114,146,99,115,155,99,116,162,92,117,174,89,137]],
  127:[87,129,1,147,160,105,
    [0,144,42,143,51,134,70,142,80,142,91,162,102,153,103,136,119,139,124,130,192,129],
    [139,105,114,147,103,120,154,99,122,162,96,122,174,91,137]],
  139:[89,125,1,143,160,90,
    [0,146,49,158,53,142,64,135,77,127,93,129,93,141,104,153,114,134,128,128,135,117,192,117],
    [122,90,95,127,85,98,137,81,100,149,78,101,159,78,100,174,78,109]],
  140:[87,127,2,141,159,119,
    [0,146,39,146,48,135,59,129,76,144,86,145,96,155,107,149,115,160,127,142,141,144,192,137],
    [126,116,122,134,111,130,146,109,130,156,108,140,165,104,146,174,104,149]],
  143:[90,121,1,145,161,108,
    [0,151,48,146,59,153,73,152,74,141,83,133,92,135,100,147,114,135,129,144,139,146,192,146],
    [135,108,115,142,100,118,149,94,122,155,94,120,164,92,129,174,90,135]],
  226:[98,119,1,142,162,103,
    [0,150,43,150,54,138,75,153,89,157,93,131,99,113,112,113,119,113,138,145,144,146,192,130],
    [120,102,116,130,99,122,143,96,118,152,92,108,163,91,108,172,91,124,174,91,124]],
  227:[101,122,1,141,160,104,
    [0,154,53,151,61,145,69,149,77,134,92,126,99,119,113,127,127,135,143,146,146,139,151,122,192,126],
    [129,102,110,136,97,118,144,96,114,154,97,109,162,94,110,174,94,127]],
  229:[90,118,2,141,158,117,
    [0,138,43,140,55,129,65,127,73,132,100,164,108,166,103,148,94,125,108,108,119,108,132,115,159,112,192,115],
    [129,102,115,136,100,116,142,99,122,151,98,129,160,103,143,169,104,147,174,104,145]],
  236:[96,125,1,146,161,102,
    [0,146,49,147,64,139,75,124,92,116,99,123,94,154,103,148,112,141,125,145,134,152,151,151,167,137,192,128],
    [138,106,112,146,101,115,157,95,112,164,91,111,174,89,124]],
  242:[105,115,1,141,159,111,
    [0,152,52,156,68,140,78,140,82,150,101,161,105,134,113,118,119,118,127,135,135,142,149,134,172,119,192,121],
    [118,113,116,125,111,121,136,108,124,145,107,123,155,106,119,162,102,118,174,98,132]],
};

const offset=(x,y)=>4*(S*y+x), blank=()=>new Uint8Array(S*S*4);
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const smooth=x=>clamp(x)**2*(3-2*clamp(x));
const mix=(a,b,t)=>a+t*(b-a);
function sample(img, x, y, dst, k, level=1) {
  if(x<0||x>=191||y<0||y>=191)return;
  const X=Math.floor(x),Y=Math.floor(y),j=offset(X,Y),u=x-X,v=y-Y;
  const a=img[j+3]*(1-u)*(1-v),b=img[j+7]*u*(1-v),
    c=img[j+4*S+3]*(1-u)*v,d=img[j+4*S+7]*u*v;
  const coverage=a+b+c+d;
  if(coverage<1.5)return;
  const underneath=dst[k+3]*(1-coverage/255);
  for(let p=0;p<3;p++) dst[k+p]=clamp(Math.round(
    ((a*img[j+p]+b*img[j+p+4]+c*img[j+p+4*S]+d*img[j+p+4*S+4])*level+dst[k+p]*underneath) /
    (coverage+underneath)),0,255);
  dst[k+3]=Math.round(coverage+underneath);
}
function station(profile,y,c) {
  for(let i=3;i<profile.length;i+=3)
    if(y<=profile[i])return mix(profile[i-3+c],profile[i+c],clamp((y-profile[i-3])/(profile[i]-profile[i-3])));
  return profile.at(c-3);
}
function split(id) {
  const [,,planted,,,ax,hem,guide]=profiles[id];
  const source='public/assets/strides/'+id+'.webp';
  const file=existsSync(source)
    ?execFileSync('dwebp',[source,'-quiet','-o','-'],{maxBuffer:5000000})
    :readFileSync('tools/art/v17/march/'+id+'.png');
  const raw=PNG.sync.read(file),trunk=blank(),boot=blank();
  for(let y=0;y<S;y++)for(let x=0;x<S;x++) {
    let above=true;
    for(let i=2;i<hem.length;i+=2) {
      const x1=hem[i-2],x2=hem[i];
      if((x1>x)===(x2>x))continue;
      if(y>mix(hem[i-1],hem[i+1],(x-x1)/(x2-x1)))above=!above;
    }
    const j=(raw.width*y+x)*4,k=offset(x,y);
    if(above && !(id===138 && x>138 && y>140) && !(id===238 && x>143 && y>146))trunk.set(raw.data.subarray(j,j+4),k);
    const m=j+planted*S*4;
    if(y>=guide[0] && x>=station(guide,y,1) && x<=station(guide,y,2))boot.set(raw.data.subarray(m,m+4),k);
  }
  let base=floor;
  while(base>160 && !boot.subarray(offset(0,base),offset(0,base+1)).some((c,i)=>i%4===3 && c>120))base--;
  boot.fill(0,offset(0,base+1));
  return {trunk,boot,base};
}

function drawLeg(actor,parts,k,near,state,layer) {
  const [hx,hy,,knee,ankle,ax,,guide]=profiles[actor.id];
  const {boot,base}=parts;
  const phase=(k+(near?0:8))%16;
  const plant=phase<8, t=(phase%8)/8;
  const arc=plant?0:Math.sin(t*Math.PI);
  const u=plant?1-t:mix(smooth(t),t,.26);
  const span=384/(actor.roleClass==='tank'?2.47*3.05:2.23*(actor.assassinDash?3.7:3.4));
  const shift=near?-3:3;
  const ankleX=hx+shift+(u-.5)*span;
  const pitch=plant?0:.19*Math.cos(t*Math.PI);
  const cs=Math.cos(pitch),sn=Math.sin(pitch);
  const lift=plant?0:Math.max(6,6+arc*(actor.id===142?11:7));
  const ankleY=floor-(base-ankle)-lift;
  const hipX=hx+state.shift+shift*1.35;
  const hipY=hy+state.bob-5;
  // Positive-bend two-link solve in the projected sagittal plane.
  const dX=ankleX-hipX,dY=ankleY-hipY,dist=Math.hypot(dX,dY);
  const len=Math.hypot(ankle-hy+7,.54*span);
  const h=Math.sqrt(Math.max(0,len*len-dist*dist))*(plant?.20:.32);
  const kneeX=hipX+dX*.46+h*dY/dist+2;
  const kneeY=clamp(hipY+dY*.50-h*dX/dist,hipY+4,ankleY-5);

  const top=guide[0],shade=near?1:.74;
  const thickness=actor.id===142?11:actor.id===242?13:actor.id===238?14:actor.id===138?16:
    actor.id===245||actor.id===240?20:actor.id===134?24:actor.id===135||actor.id===243?25:20;
  const stationX=y=>y>knee?mix(.5*(station(guide,knee,1)+station(guide,knee,2)),ax,
      clamp((y-knee)/(ankle-knee))):.5*(station(guide,y,1)+station(guide,y,2));
  function segment(x1,y1,x2,y2,yStart,yEnd,front) {
    const L=Math.max(1,Math.hypot(y2-y1,x2-x1));
    const tx=(x2-x1)/L,ty=(y2-y1)/L;
    const xlow=Math.max(3,Math.floor(Math.min(x1,x2))-23),xhigh=Math.min(187,Math.ceil(Math.max(x1,x2))+23);
    for(let y=Math.floor(Math.min(y1,y2))-15;y<=Math.min(floor-lift+2,Math.max(y1,y2)+13);y++){
      for(let x=xlow;x<=xhigh;x++){
        const u=(x-x1)*tx+(y-y1)*ty,v=(x-x1)*ty-(y-y1)*tx;
        if (u<0 && u*u+v*v>thickness*thickness*.25)continue;
        if (u>L && (u-L)**2+v*v>thickness*thickness*.25)continue;
        if(front && u>L+2)continue;
        const z=clamp((u+Math.min(4,.25*L))/(L+Math.min(8,L*.5)));
        const sy=clamp(mix(yStart,yEnd,z),top,ankle+1);
        const width=station(guide,sy,2)-station(guide,sy,1);
        const extra=front?1.02:1.16;
        const radius=clamp(width/(thickness*extra),.36,1);
        sample(boot,stationX(sy)+v*radius,sy,layer,offset(x,y),shade);
      }
    }
  }
  segment(hipX,hipY,kneeX,kneeY,Math.min(top+3,knee-3),knee,false);
  segment(kneeX,kneeY,ankleX,ankleY,knee,ankle,true);
  for(let y=Math.floor(ankleY)-12;y<=floor;y++)for(let x=Math.floor(ankleX)-28;x<ankleX+35;x++){
    const xx=x-ankleX,yy=y-ankleY;
    const dx=ax+xx*cs+yy*sn,dy=ankle+yy*cs-xx*sn;
    if(dy<ankle-5)continue;
    sample(boot,dx,dy,layer,offset(x,y),shade);
  }
}
function compose(actor,parts,k) {
  const [hx,hy]=profiles[actor.id];
  const stride=k*tau/16, angle=Math.cos(stride-.21);
  const heavy=actor.roleClass==='tank';
  const state={bob:2.3*Math.sin(stride*2+.1)*(heavy?.77:1),shift:1.9*Math.sin(stride+.72)};
  const layer=blank(),back=blank(),front=blank();
  drawLeg(actor,parts,k,false,state,back);
  drawLeg(actor,parts,k,true,state,front);
  layer.set(back);
  for(let j=0;j<layer.length;j+=4)if(front[j+3])sample(front,j/4%S,Math.floor(j/4/S),layer,j);
  const torque=angle*(actor.id===134?.155:heavy?.081:.106);
  const sn=Math.sin(torque),cs=Math.cos(torque);
  const shoulder=hx+6, elbow=hy-35;
  const drift=Math.sin(stride-.4);
  for(let y=6;y<=175;y++)for(let x=2;x<190;x++) {
    const px=x-state.shift,py=y-state.bob;
    const torso=smooth((hy-py)/55);
    const edge=smooth(Math.min(186-x,x-5)/20);
    const mantle=smooth((hx-19-px)/42)*smooth((py-52)/46);
    const curling=Math.sin(stride*2-.023*(y-79)-1.65*mantle);
    const hem=smooth((py-hy+4)/44);
    const arm=smooth((px-hx+17)/54)*smooth((py-32)/55);
    const dx=(px-shoulder),dy=(py-elbow);
    const reach=arm*((cs-1)*dx+sn*dy);
    const swing=arm*((cs-1)*dy-sn*dx);
    const sx=px+edge*(reach+2.85*torso*angle-4.4*mantle*curling-hem*3.7*drift);
    const sy=py+swing+torso*drift*.017*(x-hx)+5.2*mantle*Math.sin(stride-1.85*mantle)+hem*Math.abs(2.5*angle);
    sample(parts.trunk,sx,sy,layer,offset(x,y));
  }
  return {back,front,layer};
}
const result=await build({stdin:{contents:"export {UNITS} from './src/data/units'",resolveDir:process.cwd()},write:false,bundle:true,format:'esm'});
const {UNITS}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const root='tools/art/v24/';
const verify=process.argv.includes('--verify') || process.argv.includes('--masters');
const output=process.env.GAIT_AUDIT;
if(output)mkdirSync(output,{recursive:true});
if(!verify)mkdirSync(root,{recursive:true});

function readSaved(file) {
  return PNG.sync.read(execFileSync('dwebp',[file,'-quiet','-o','-'],{maxBuffer:10000000}));
}
// Measure at ground y=173..174. The launch frame belongs to the next
// half-step, so never subtract the newly planted foot from its predecessor.
function support(png,k) {
  const size=png.width/8,scale=size/S;
  let sum=0,xSum=0;
  for(let y=Math.floor(173*scale);y<=Math.floor(floor*scale);y++)
    for(let x=0;x<size;x++) {
      const j=4*((y+(k>>3)*size)*png.width+(k%8)*size+x);
      const weight=png.data[j+3]/255;
      xSum+=(x+.5)*weight;
      sum+=weight;
    }
  assert(sum>=1,'no contact '+k);
  return +(xSum/sum/scale-.5).toFixed(3);
}
function deltas(xs) {
  return xs.map((x,k)=>k%8===0?null:+(x-xs[k-1]).toFixed(3)).filter(x=>x!==null);
}
function track(image,id,source) {
  const x=Array.from({length:16},(_,k)=>support(image,k));
  const dx=deltas(x);
  assert(dx.every(v=>v<0), 'sliding support '+source+' '+id+' '+dx);
  const u=UNITS[id];
  const frameStep=384/8/(u.roleClass==='tank'?2.47*3.05:2.23*(u.assassinDash?3.7:3.4));
  const rms=Math.sqrt(dx.reduce((s,v)=>s+(v+frameStep)**2,0)/dx.length);
  return {x,dx,rms:+rms.toFixed(3)};
}
const report={};
for(const id of Object.keys(profiles).map(Number)) {
  const parts=split(id),sheet=new PNG({width:S*8,height:S*2});
  const samples=[];
  for(let k=0;k<16;k++) {
    const {layer,front,back}=compose(UNITS[id],parts,k);
    // Crossovers can fully occlude a far boot. Measure its raster before
    // depth composition and record how many pixels survived in the final.
    const swing=k<8?back:front;
    let xSum=0,w=0,visible=0,lowest=0;
    for(let y=S-1;y>118 && !lowest;y--)
      for(let x=0;x<S;x++)if(swing[offset(x,y)+3]>=100){lowest=y;break;}
    assert(lowest>=135 && lowest<174,'no boot clearance '+id+' / '+k);
    cleanEdges(layer,id,k);
    checkContours(layer,id,k);
    for(let y=lowest-14;y<=lowest;y++)for(let x=0;x<S;x++){
      const j=offset(x,y),alpha=swing[j+3]/255;
      if(alpha<.25)continue;
      xSum+=x*alpha;w+=alpha;
      if(layer[j+3]>120 && Math.abs(layer[j]-swing[j])+Math.abs(layer[j+1]-swing[j+1])+Math.abs(layer[j+2]-swing[j+2])<=10)visible+=alpha;
    }
    samples.push({x:+(xSum/w).toFixed(3),bottom:lowest,visible:+(visible/w).toFixed(3)});
    for(let y=0;y<S;y++)sheet.data.set(layer.subarray(offset(0,y),offset(0,y+1)),4*(sheet.width*(y+(k>>3)*S)+(k%8)*S));
  }
  const dx=deltas(samples.map(x=>x.x));
  assert(dx.every(v=>v>0),'reverse swing '+id+' '+dx);
  const name=root+id+'.png';
  if (!verify) writeFileSync(name,PNG.sync.write(sheet));
  const master=PNG.sync.read(readFileSync(name));
  assert(master.data.equals(sheet.data),'rebuild mismatch '+id);
  const record=report[id]={master:track(master,id,'png'),swing:{samples,dx}};
  if (process.argv.includes('--verify')) {
    const path='public/assets/motion/v24/'+id;
    record.study=track(readSaved(path+'.study.webp'),id,'study');
    record.battle=track(readSaved(path+'.webp'),id,'battle');
  }
  console.log('PASS',id,record.master.rms,record.study?.rms,record.battle?.rms);
}
if (output) writeFileSync(output+'/gait.json',JSON.stringify(report,null,2)+'\n');
