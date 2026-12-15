// Import four 4-pose rows. Row-specific gutters accommodate extended casts.
// Only the normalized 192px key tiles are required to reproduce the bake.
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { cleanEdges, checkContours } from './contours.mjs';
const dir=process.argv[2];
if(!dir) throw Error('Pass the transparent key-painting directory');
const ids = [151,152,153,154,251,252,253,254,903,904];
const selected = process.argv.slice(3).map(Number);
if (selected.some(id => id !== 119 && !ids.includes(id))) throw Error('Unknown key painting');
for(const id of selected.length ? selected : ids) {
 const {width:w,height:h,data}=PNG.sync.read(readFileSync(dir+'/keys-'+id+'.png'));
 const out=new PNG({width:1536,height:384});
 const alpha=(x,y)=>data[4*(y*w+x)+3];
 function gaps(length,weight){
   const result=[0];
   for(let cut=1;cut<=3;cut++){
     const mid=length*cut/4;
     let best=Infinity,at;
     for(let i=Math.floor(mid-length/17);i<=mid+length/17;i++){
       const cost=weight(i)+Math.abs(i-mid)*.025;
       if(cost<best){at=i;best=cost}
     }
     result.push(at);
   }
   return [...result,length];
 }
 const bands=gaps(h,y=>{let n=0;for(let x=0;x<w;x++)n+=alpha(x,y)>95;return n});
 const boxes=[];
 for(let row=0;row<4;row++){
   const cols=gaps(w,x=>{let n=0;for(let y=bands[row];y<bands[row+1];y++)n+=alpha(x,y)>115;return n});
   for(let col=0;col<4;col++){
     let l=w,r=0,t=h,b=0;
     for(let y=bands[row];y<bands[row+1];y++)for(let x=cols[col];x<cols[col+1];x++){
       if(alpha(x,y)<95)continue;
       l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
     }
     if(r-l<65||b-t<65)throw Error('Empty source '+id);
     boxes.push({l,r,t,b,x0:cols[col],x1:cols[col+1],y0:bands[row],y1:bands[row+1]});
   }
 }
 const scale=Math.min(...boxes.slice(0,8).map(({l,r,t,b})=>Math.min(166/(r-l+1),151/(b-t+1))));
 for(const [k,{l,r,t,b,x0,x1,y0,y1}] of boxes.entries()){
   const ratio=Math.min(scale,166/(r-l+1),151/(b-t+1));
   // During travel a leading toe can project well beyond the staff. Register
   // against its upright finial instead of recentering on the moving toe.
   let centerX=(l+r)/2;
   if ((id===151 || id===253) && k<8) {
     let finial=l;
     for (let y=t; y<=t+(b-t)*.18; ++y)
       for (let x=r; x>finial; --x) if (alpha(x,y)>140) {finial=x;break}
     centerX=finial-(150-95.5)/ratio;
     if ((r-centerX)*ratio>87 || (centerX-l)*ratio>87) throw Error('Walk margin '+id+' / '+k);
   }
   const tile=Buffer.alloc(192*192*4);
   for(let y=8;y<182;y++)for(let x=6;x<186;x++){
     const sy=b+(y-174)/ratio,sx=centerX+(x-95.5)/ratio;
     let sum=0,red=0,green=0,blue=0;
     for(let j=Math.ceil(sy-1/ratio);j<=sy+1/ratio;j++)for(let i=Math.ceil(sx-1/ratio);i<=sx+1/ratio;i++){
       if(i<x0||i>=x1||j<y0||j>=y1)continue;
       const p=4*(j*w+i),a=data[p+3],v=a*(1-Math.abs(i-sx)*ratio)*(1-Math.abs(j-sy)*ratio);
       sum+=v;red+=v*data[p];green+=v*data[p+1];blue+=v*data[p+2];
     }
     const a=Math.min(255,Math.round(sum*ratio*ratio));if(a<24)continue;
     const off=4*(y*192+x);tile[off]=Math.round(red/sum);tile[off+1]=Math.round(green/sum);tile[off+2]=Math.round(blue/sum);tile[off+3]=a;
   }
   cleanEdges(tile,id,k);checkContours(tile,id,k);
   PNG.bitblt({data:tile,width:192,height:192},out,0,0,192,192,(k%8)*192,(k>>3)*192);
 }
 writeFileSync('tools/art/v33/'+id+'.png',PNG.sync.write(out));console.log('keys',id,scale.toFixed(3));
}
