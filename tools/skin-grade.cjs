const sat=v=>Math.min(1,Math.max(0,v)),ss=x=>sat(x)**2*(3-2*sat(x))
const l=Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4)
const f=x=>x>216/24389?Math.cbrt(x):(841/108*x+4/29)
const g=t=>t>6/29?t**3:108/841*(t-4/29)
const u=v=>255*sat(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055)
function lab(r,g,b){
 r=l[r];g=l[g];b=l[b]
 const X=f((.4124564*r+.3575761*g+.1804375*b)/.95047),Y=f(.2126729*r+.7151522*g+.072175*b),Z=f((.0193339*r+.119192*g+.9503041*b)/1.08883)
 return [116*Y-16,500*(X-Y),200*(Y-Z)]
}
function rgb(L,a,b){
 const k=(L+16)/116,X=.95047*g(k+a/500),Y=g(k),Z=1.08883*g(k-b/200)
 return [u(3.2404542*X-1.5371385*Y-.4985314*Z),u(-.969266*X+1.8760108*Y+.041556*Z),u(.0556434*X-.2040259*Y+1.0572252*Z)]
}
function apply(src,mask,out,c=3){
 let n=0,hi=[0,0,0],mid=[0,0,0]
 for(let i=0;i<mask.length;++i){
  const q=c*i,p=mask[i]/255
  if(!p)continue
  const [L,a,b]=lab(src[q],src[q+1],src[q+2]),lum=ss((L-58)/29),fade=ss((L-11)/25)
  const dest=rgb(L*(1-p*(.158+.053*lum)*(.67+.33*fade)),a+(1.2+.355*a-a)*fade*p,b+(-11.3+Math.min(b,4)*.26-b)*fade*p)
  for(let j=0;j<3;j++)out[q+j]=Math.round(dest[j])
  if(p>.97&&L>=36){
   let bucket=L>=75?hi:L<65?mid:null
   if(bucket){bucket[0]++;bucket[1]+=L;bucket[2]+=lab(out[q],out[q+1],out[q+2])[0]}
  }n++
 }
 const describe=([n,orig,now])=>[n,...[orig/n,now/n,100*(1-now/orig)].map(x=>+x.toFixed(2))]
 return {changed:n,high:describe(hi),mid:describe(mid)}
}
module.exports={apply,ss,lab}
