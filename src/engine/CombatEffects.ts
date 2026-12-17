import { SKILLS } from '../data/skills';
import { airbornePose } from './motion';
import * as T from 'three';
import { UNITS } from '../data/units';
import { SpellLights } from './SpellLights';
import { Element, ImpactShards, SUB_CAP, elementOf, spellInk } from './ImpactShards';
import { Actor, type Effect, type CombatSim } from './CombatSim';
import type { Architecture } from './Architecture';
import { BANK, BRIDGE_X, clamp, type Point } from './geometry';

const height = (p: Point) => (p instanceof Actor ? (!p.unit ? 1.85 : p.isFlying ? 1.93 : 0.78) : 0);
const capacity = 768,
  tau = 2 * Math.PI;
// Compile the fixed palette once. Parsing CSS on every active impact creates
// avoidable strings and regex captures during large volleys.
const palette: Record<number, number> = {};
for (const [id, spec] of Object.entries(SKILLS)) {
  if (spec.color) palette[+id] = Number.parseInt(spec.color.slice(1), 16);
}
const arcChain = (id: number) =>
  id === 134 || id === 220 || id === 241 || id === 232 || id === 146 || id === 115 || id === 207;
const corridor = (id: number) => id === 235 || id === 234 || id === 221 || id === 250;
const pool = <V>(n: number, fn: () => V) => Array.from({ length: n }, fn);

// Identity travels with the existing shape attribute. No texture, geometry
// or new render pass is needed for the legendary crests.
const crest: Readonly<Partial<Record<number, number>>> = {
  133: 23, 134: 24, 135: 25, 138: 26, 142: 27,
  237: 28, 238: 29, 240: 30, 243: 31, 245: 32,
  152: 33, 153: 34, 252: 35, 253: 36,
};

// One submission for tracers, rings, debris, bridge signals and footprint dust.
// World-space arc height is projected along the camera's up vector.
export class CombatEffects {
  private props = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  private mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      vertexShader: `
      attribute vec3 shape;
      varying vec3 vShape;
      varying vec2 xy;
      varying vec3 ink;
      void main(){
        vShape=shape;
        xy=uv*2.-1.;
        ink=instanceColor;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec3 vShape;
      varying vec2 xy;
      varying vec3 ink;
      void main(){
        float r=length(xy);
        float alpha=0.;
        vec3 col=ink;
        if(vShape.x<.5) {
          alpha=pow(max(0.,1.-r*r),2.);
          col=mix(ink,vec3(1.),.65*pow(alpha,4.));
        } else if(vShape.x<1.5) {
          float a=atan(xy.y,xy.x);
          float rim=1.-smoothstep(.018,.067,abs(r-.89));
          float inner=(1.-smoothstep(.01,.04,abs(r-.71)))*smoothstep(-.1,.35,sin(a*8.+vShape.z));
          alpha=rim+.64*inner+.19*max(0.,1.-r);
        } else if(vShape.x<2.5) {
          alpha=1.-smoothstep(.73,.98,abs(xy.x)+abs(xy.y));
          col=mix(ink,vec3(1.),max(0.,1.-r));
        } else if(vShape.x<3.5) {
          alpha=1.-smoothstep(.09,.19,abs(xy.y-.52+abs(xy.x)*.91));
          alpha*=1.-smoothstep(.65,.98,abs(xy.x));
        } else if(vShape.x<4.5) {
          alpha=pow(max(0.,1.-r*r),1.7);
        } else if(vShape.x<5.5) {
          float theta=fract(atan(xy.x,xy.y)/6.2831853+1.);
          float ring=1.-smoothstep(.04,.10,abs(r-.80));
          alpha=ring*(.18+.82*step(theta,vShape.z));
          alpha+=.48*step(.89,cos(75.39822*theta))*(1.-smoothstep(.02,.07,abs(r-.59)));
        } else if(vShape.x<6.5) {
          // Six-fold polar symmetry, bifurcating crystal branches and a broken rim.
          float a=atan(xy.y,xy.x)+vShape.z;
          float d=abs(mod(a+.5235988,1.0471976)-.5235988);
          vec2 q=vec2(cos(d),sin(d))*r;
          float vein=min(q.y,abs(q.y-(q.x-.38)*.86)+max(0.,q.x-.66));
          float rim=abs(r-.92)+.028*step(.64,cos(a*18.));
          float line=min(abs(q.x-.71),min(vein,rim));
          alpha=(1.-smoothstep(.004,.024,line))*(1.-smoothstep(.91,.99,r));
          alpha+=.42*(1.-smoothstep(.03,.09,line))*(1.-r);
          col=mix(ink,vec3(1.),.58*max(0.,1.-r));
        } else if(vShape.x<7.5) {
          float t=clamp(1.-xy.x*xy.x,0.,1.);
          float line=abs(xy.y-.94*t+.47);
          alpha=(1.-smoothstep(.005,.04+.195*t,line))*smoothstep(.0,.18,t);
          alpha+=.25*(1.-smoothstep(.0,.41,line))*t;
          col=mix(ink,vec3(1.),.84*(1.-smoothstep(.01,.079,line)));
        } else if(vShape.x<8.5){
          vec2 q=abs(xy);
          alpha=1.-smoothstep(.032,.088,min(q.x,q.y)*max(.3,r)+.08*r*r);
          col=mix(ink,vec3(1.),1.-smoothstep(.04,.4,r));
        } else if(vShape.x<9.5){
          // Layered, scalloped membranes. Mirror the two sides around the caster.
          float u=abs(xy.x), crest=1.-(u-.72)*(u-.72)*2.;
          float hook=crest-.3*pow(u,8.);
          float rib=abs(fract(3.6*u)-.5);
          float hem=-.62+u*u+.45*(.25-rib*rib)*4.;
          float d=min(hook-xy.y,xy.y-hem);
          float edge=max(1.-smoothstep(.0,.09,d),smoothstep(.41,.5,rib));
          alpha=smoothstep(-.03,.01,d)*smoothstep(.06,.35,u)*(1.-smoothstep(.95,1.,u))*(.61+.37*edge);
          col=mix(ink*.084,ink,edge);
        } else if(vShape.x>36.5 && vShape.x<37.5) {
          // One billboard, including the gait, muzzle, horns, and a scalloped wool rim.
          // Motion sign carries facing; the original unit stays on its own navigation layer.
          vec2 p=vec2(xy.x*sign(vShape.z),xy.y);
          float trot=sin(abs(vShape.z));
          float foot=abs(abs(abs(p.x+.11)-.33+.045*trot)-.09)-.057;
          float hooves=max(foot,abs(p.y+.50)-.25);
          float wool=length((p+vec2(.12,.01))*vec2(.78,1.))-.493
                    -.041*cos(11.*atan(p.y+.01,p.x+.12));
          vec2 head=p-vec2(.46,.025);
          float face=length(head*vec2(1.25,.94))-.324;
          float ear=length((head-vec2(.22,.095))*vec2(.63,1.25))-.134;
          float horn=length(head-vec2(-.218,.037));
          float curl=length((head-vec2(-.042,.247))*vec2(.65,1.))-.184-.033*cos(head.x*33.);
          float eye=length(head-vec2(.078,.008));
          float outline=min(min(hooves,wool),min(min(ear,face),min(horn-.177,curl)));
          vec3 dark=vec3(.029,.016,.055);
          col=mix(vec3(.076,.036,.106),vec3(.19,.13,.25),smoothstep(-.8,.24,p.y));
          vec3 fleece=mix(vec3(.41,.29,.59),vec3(1.,.955,.82),smoothstep(-.43,.21,p.y-.22*p.x));
          fleece+=.13*(1.-smoothstep(.0,.066,abs(wool+.064)));
          col=mix(col,fleece,1.-smoothstep(-.04,.007,wool));
          col=mix(col,vec3(.48,.205,.239),1.-smoothstep(-.049,.02,ear));
          col=mix(col,vec3(.098,.061,.128),1.-smoothstep(-.04,.008,face));
          col=mix(col,vec3(.84,.48,.14),1.-smoothstep(.015,.066,abs(horn-.111)));
          col=mix(col,vec3(1.,.971,.93),1.-smoothstep(-.038,.01,curl));
          col=mix(col,vec3(1.),1.-smoothstep(.032,.075,eye));
          col=mix(col,dark,1.-smoothstep(.014,.041,length(head-vec2(.098,.003))));
          col=mix(col,vec3(.66,.38,.44),1.-smoothstep(.042,.083,length(head-vec2(.13,-.16))));
          col=mix(col,dark,smoothstep(-.018,.045,outline));
          alpha=1.-smoothstep(.027,.078,outline);
        } else if(vShape.x>37.5 && vShape.x<38.5) {
          // Twin hooked sun edges joined by a gold hub.
          vec2 p=abs(xy);
          float d=max(abs(r-.76)-.135,p.x*.64-p.y);
          float rim=1.-smoothstep(.0,.065,abs(d));
          float haft=max(p.x-.077,p.y-.73);
          float gem=p.x+p.y-.275;
          alpha=1.-smoothstep(-.014,.054,min(gem,min(d,haft)));
          col=mix(ink*.58,vec3(1.,.58,.125),1.-smoothstep(-.03,.035,haft));
          col=mix(col,vec3(1.,.958,.695),max(rim,1.-smoothstep(.006,.07,abs(gem))));
        } else if(vShape.x>38.5 && vShape.x<39.5) {
          // Raven viewed from above. Distinct primary feathers sweep behind the leading edge.
          float y=abs(xy.y);
          float blade=.57*sqrt(max(0.,1.-y))-.18*y+.09*sin(vShape.z)*y;
          float feathers=.32*(1.-smoothstep(.0,.45,abs(fract(y*6.5)-.5)))*y;
          float wing=max(y-.94,max(xy.x-blade,blade-xy.x-(.83-.51*y)+feathers));
          float core=y-.18*(1.-.9*abs(xy.x))-.15*max(0.,-xy.x);
          float hull=min(wing,max(core,abs(xy.x)-.83));
          float mark=min(abs(hull),abs(xy.x-blade+.15)+.22*step(.0,hull));
          col=mix(ink*.073,ink,1.-smoothstep(.008,.105,mark));
          col+=vec3(.7,.69,.87)*(1.-smoothstep(.016,.089,length(xy-vec2(.47,.01))));
          alpha=1.-smoothstep(-.018,.055,hull);
        } else if(vShape.x>39.5 && vShape.x<40.5) {
          float drop=length(vec2(xy.x,xy.y+.29))-.55;
          drop=min(drop,max(xy.y-.9,abs(xy.x)-.56*(.97-xy.y)+.055));
          float edge=1.-smoothstep(.015,.136,abs(drop));
          float glint=1.-smoothstep(.024,.173,length(xy+vec2(.235,.18)));
          col=mix(ink*.45,ink,edge)+vec3(1.,.55,.51)*glint;
          alpha=1.-smoothstep(-.055,.067,drop);
        } else if(vShape.x>40.5 && vShape.x<41.5) {
          float strand=abs(abs(xy.y)-.42*abs(sin(xy.x*6.283))*cos(xy.x*1.43));
          float ray=1.-smoothstep(.014,.105,strand);
          float pulse=pow(.5+.5*cos(xy.x*9.-vShape.z),4.);
          alpha=(.81*ray+.39*(1.-smoothstep(.0,.35,strand)))*(1.-smoothstep(.83,1.,abs(xy.x)));
          col=mix(ink,vec3(1.,.94,.77),pulse*ray);
        } else if(vShape.x>41.5) {
          // Spinning basalt facets with incandescent seams. The existing ink
          // controls both infernal green and the hot orange of volcanic rock.
          float a=atan(xy.y,xy.x)+vShape.z;
          float rim=.77+.054*cos(7.*a)+.027*cos(13.*a)-r;
          float cut=abs(fract(a*.955+.1*sin(r*14.)+.28*r)-.5)*r;
          float seam=min(cut,abs(r-.49-.081*cos(6.*a)));
          float bright=1.-smoothstep(.008,.074,min(seam,abs(rim)));
          vec3 rock=ink*(.029+.19*max(.0,xy.y-xy.x));
          col=mix(rock,ink,bright);
          col+=vec3(.99,.95,.51)*(1.-smoothstep(.0,.027,abs(rim)));
          alpha=1.-smoothstep(.0,.11,-rim);
        } else if(vShape.x>22.5) {
          // One world-space radius, fourteen heraldic silhouettes. Rotate in
          // local coordinates to preserve the perspective of the footprint.
          float a=atan(xy.y,xy.x)+vShape.z;
          float seal=vShape.x;
          float edge=abs(r-.915);
          float notch=cos(12.*a);
          float lip=abs(r-.815)+.24*step(notch,.35);
          float d;
          if(seal<23.5) {              // three wind scythes
            d=abs(r-.545-.18*sin(3.*a+2.8*r))+.19*step(.7,cos(3.*a));
          } else if(seal<24.5) {       // chain lightning
            float fork=abs(fract(a*.63662+r*.53+.17*step(.46,r))-.5)*r;
            d=min(fork,abs(r-.49)+.085*step(.0,cos(4.*a)));
          } else if(seal<25.5) {       // jagged aftershock
            d=abs(r-.54-.132*sin(5.*a)-.062*cos(15.*a));
          } else if(seal<26.5) {       // meteor crater
            float g=abs(fract(a*.95493+.5)-.5);
            d=min(abs(r-.48-.35*g),abs(r-.62)+.19*step(.19,g));
          } else if(seal<27.5) {       // eight sun facets
            d=abs(abs(r-.53)+.43*abs(fract(a*1.27324+.5)-.5)-.205);
          } else if(seal<28.5) {       // consecrated star
            d=abs(r-.315-.385*pow(abs(cos(2.*a)),5.));
          } else if(seal<29.5) {       // five folded leaves
            d=abs(r-.49-.24*cos(5.*a));
          } else if(seal<30.5) {       // double-bordered healing cross
            vec2 q=abs(xy);
            d=abs(max(min(q.x,q.y)-.151,max(q.x,q.y)-.605));
          } else if(seal<31.5) {       // interlocking squared wards
            vec2 q=abs(xy);
            d=min(abs(max(q.x,q.y)-.50),abs((q.x+q.y)*.7071-.50));
          } else if(seal<32.5) {       // paired spirals
            d=abs(r-.49-.218*sin(2.*a+4.28*r));
          } else if(seal<33.5) {       // opposed axe arcs
            vec2 p=abs(vec2(cos(a),sin(a))*r);
            float edgeA=abs(r-.627)+.24*step(p.y,p.x*.87);
            d=min(edgeA,min(max(p.x-.015,p.y-.63),abs(p.x+p.y-.202)));
          } else if(seal<34.5) {       // twin mirrored blood lenses
            vec2 p=vec2(abs(cos(a))*r,sin(a)*r);
            float lens=abs(length((p-vec2(.275,.0))*vec2(1.,.61))-.327);
            d=min(lens,abs(abs(p.x-.26)+abs(p.y)*.63-.176));
          } else if(seal<35.5) {       // pairs of raven pinions
            vec2 p=vec2(abs(cos(a))*r,sin(a)*r);
            float wing=abs(abs(p.y-.41*p.x+.19)-.326+.23*p.x);
            float vane=abs(fract(6.*p.x+1.57*p.y)-.5)*.13;
            d=min(wing,vane+.14*step(.0,abs(p.y-.41*p.x+.19)-.326+.23*p.x));
            d+=.23*step(.75,r);
          } else {                      // rose window crossed by a sun ray
            vec2 p=abs(vec2(cos(a),sin(a))*r);
            d=min(abs(r-.477-.104*cos(8.*a)),abs(min(p.x,p.y)+.21*max(p.x,p.y)-.142));
          }
          float crestLine=min(min(d,lip),edge);
          float bright=1.-smoothstep(.007,.032,crestLine);
          float aura=1.-smoothstep(.008,.11,crestLine);
          alpha=(.83*bright+.39*aura)*(1.-smoothstep(.94,1.,r));
          col=mix(ink*.66,vec3(1.,.96,.83),.53*bright);
        } else if(vShape.x>21.5) {
          // The small fingers and the main arc share their two exact endpoints.
          float u=xy.x*.5+.5;
          float t=u*8.;
          float j=floor(t);
          float bend=mix(sin(j*19.7+vShape.z),sin((j+1.)*19.7+vShape.z),fract(t));
          float center=bend*.56*min(1.,min(u,1.-u)*8.);
          float fine=abs(xy.y-center-.32*sin(12.56637*u)*sin(18.*u));
          float d=min(abs(xy.y-center),fine+.078);
          float core=1.-smoothstep(.021,.114,d);
          alpha=core+.92*(1.-smoothstep(.012,.38,d));
          col=mix(ink,vec3(.97,1.,1.),core);
        } else if(vShape.x>20.5) {
          // Fan blade in the local +X direction with an asymmetric cutting edge.
          float a=atan(xy.y,xy.x);
          float taper=smoothstep(-1.27,-.26,a)*(1.-smoothstep(.36,1.17,a));
          float d=.91-r-.043*a;
          float width=.036+.21*taper;
          float edge=1.-smoothstep(.008,.069,abs(d));
          float steel=smoothstep(-.07,.015,d)*(1.-smoothstep(.0,width,d));
          float echo=1.-smoothstep(.007,.036,abs(d-.315+.056*a));
          alpha=(steel+.88*edge+.58*echo+.17*max(0.,1.-abs(d)*2.))*taper;
          col=mix(ink,vec3(1.,.99,.88),edge);
        } else if(vShape.x>19.5) {
          // A travelling front of light. The cross and both thin wings are one sprite.
          float u=xy.x+.67*xy.y*xy.y;
          float wave=abs(u-.44);
          float rim=min(wave,abs(u-.095)+.035);
          float crossD=min(abs(xy.y)+.24*abs(xy.x-.24),abs(xy.x-.24)+.14*abs(xy.y));
          float d=min(rim,crossD);
          float core=1.-smoothstep(.017,.102,d);
          alpha=(core+.83*(1.-smoothstep(.023,.32,d)))*(1.-smoothstep(.59,1.,abs(xy.y)));
          col=mix(ink,vec3(1.,1.,.95),core);
        } else if(vShape.x>18.5) {
          // Forged crescent, hollow on the inboard edge.
          float edge=max(r-.88,.83-length(xy+vec2(.39,0.)));
          float core=1.-smoothstep(.02,.105,abs(edge));
          alpha=1.-smoothstep(-.045,.085,edge)+.46*(1.-smoothstep(.0,.25,abs(edge)));
          col=mix(.54*ink,vec3(.95,1.,1.),core);
        } else if(vShape.x>17.5) {
          // Capped round with two copper bands and a tapering exhaust.
          float u=xy.x-.37;
          float shell=length(vec2(max(abs(u)-.19,0.)*1.95,xy.y));
          float belt=min(abs(u+.18),abs(u-.08));
          float edge=1.-smoothstep(.03,.15,abs(shell-.52));
          float tail=abs(xy.y+.07*sin(15.*xy.x+vShape.z));
          float fire=(1.-smoothstep(.01,.61,tail))*smoothstep(-.99,-.12,xy.x)*(1.-smoothstep(-.13,.21,xy.x));
          float metal=1.-smoothstep(.50,.582,shell);
          vec3 hull=mix(.064*ink,ink,1.-smoothstep(.02,.092,belt));
          alpha=metal+.76*edge+fire;
          col=mix(mix(ink,vec3(1.,.92,.53),fire),hull,metal);
          col+=edge*vec3(1.,.78,.39);
        } else if(vShape.x>16.5) {
          // A faceted lance, unequal split planes catch light on the raised ridge.
          float v=abs(xy.y);
          float k=xy.x*.5+.5;
          float w=min(1.7*k,2.32*(1.-k));
          float d=v-w*.72;
          float ridge=min(abs(d),abs(xy.y+.17*w));
          float light=1.-smoothstep(.01,.092,ridge);
          alpha=1.-smoothstep(-.044,.08,d)+.29*(1.-smoothstep(.0,.31,abs(d)));
          col=mix(ink*(.34+.58*step(-.17*w,xy.y)),vec3(1.),light);
        } else if(vShape.x>15.5) {
          // Inward-pointing kites sit between a bright lip and a broken inner wheel.
          float a=atan(xy.y,xy.x)+vShape.z;
          float x=abs(fract(a*1.2732395+.5)-.5);
          float outer=abs(r-.868);
          float wheel=abs(r-.665)+.15*step(.3,x);
          float kite=abs(r-.681)+.69*x;
          float edge=min(outer,min(wheel,abs(kite-.184)));
          float hot=1.-smoothstep(.004,.054,edge);
          float body=1.-smoothstep(.037,.249,kite);
          alpha=hot+.54*body+.52*(1.-smoothstep(.02,.154,outer));
          col=mix(ink,vec3(1.,1.,.94),hot*.80);
        } else if(vShape.x>14.5) {
          // Column, rim and arcing motes in one billboard; xy.y runs from base to sky.
          float y=xy.y*.5+.5;
          float u=abs(xy.x);
          float core=1.-smoothstep(.014,.075,u);
          float edge=1.-smoothstep(.006,.025,abs(u-.14-y*y*.45));
          float rays=pow(max(0.,cos(xy.x*55.+y*2.+vShape.z)),12.);
          float beam=core+edge*.61+(.68+.19*rays)*(1.-smoothstep(0.,.53,u));
          alpha=beam*smoothstep(0.,.04,y)*(1.-smoothstep(.24,1.,y));
          col=mix(ink,vec3(1.,1.,.93),core);
        } else if(vShape.x>13.5) {
          // Dark feathered contrail edged with violet fire. Tip at +X.
          float k=xy.x*.5+.5;
          float v=abs(xy.y-.12*sin(10.*k+vShape.z)*(1.-k));
          float barb=fract(k*7.+v*.82-vShape.z*.2);
          float band=.28+.35*barb*(1.-k);
          float silhouette=max(band,.92*smoothstep(.67,.69,k))*(1.-smoothstep(.66,1.,k));
          float edge=1.-smoothstep(.015,.12,abs(v-silhouette));
          alpha=((1.-smoothstep(silhouette,silhouette+.07,v))+.55*edge)*smoothstep(.0,.47,k);
          col=mix(vec3(.012,.002,.035),ink,edge);
          col+=vec3(.64,.18,.74)*(1.-smoothstep(.005,.055,v))*k;
        } else if(vShape.x>12.5) {
          // Two discrete hot cores, with a shared translucent plasma corona.
          float u=xy.x*.5+.5;
          float d=abs(abs(xy.y)-(.13+.23*u));
          float core=1.-smoothstep(.027,.102,d);
          float halo=1.-smoothstep(.015,.48,d);
          float ripple=.86+.14*cos(41.*u-vShape.z);
          alpha=(core+.87*halo*ripple)*smoothstep(.0,.05,u)*(1.-smoothstep(.91,1.,u));
          col=mix(ink,vec3(.94,1.,.87),core);
        } else if(vShape.x>11.5) {
          // Broken radial fissures on the floor, with tapered, offset forks.
          float a=atan(xy.y,xy.x);
          float u=fract(a*1.7507044+.5+.045*sin(a*9.)+.054*sin(27.*r+vShape.z))-.5;
          float fissure=min(abs(u),abs(abs(u)-.31*abs(r-.57))+.009);
          float cut=(1.-smoothstep(.003,.052-.036*min(1.,r),fissure))*smoothstep(.12,.36,r);
          float runes=(1.-smoothstep(.0,.025,abs(r-.735-.043*sin(a*11.))))*step(.27,cos(33.*a));
          alpha=(cut+.81*runes+.34*max(0.,1.-r))*(1.-smoothstep(.62,1.,r));
          col=mix(ink,vec3(1.),.63*cut);
        } else if(vShape.x>=10.5) {
          float a=atan(xy.y,xy.x)+vShape.z;
          float theta=abs(mod(a+.392699, .785398)-.392699);
          vec2 q=r*vec2(cos(theta),sin(theta));
          float ray=abs(q.y)+.42*abs(q.x-.65);
          float mark=min(abs(ray-.078),abs(r-.78));
          float ticks=abs(r-.92)+.065*step(.0,sin(24.*a));
          float edge=min(min(mark,ticks),abs(r-.54-.045*cos(8.*a)));
          alpha=(1.-smoothstep(.006,.028,edge))+.24*max(0.,1.-edge*9.);
          col=mix(ink,vec3(1.,.96,.82),.45*alpha);
        } else {
          float cut=min(abs(xy.x-xy.y),abs(xy.x+xy.y));
          alpha=max(.8*(1.-smoothstep(.58,.79,r)),
            1.-smoothstep(.03,.15,min(abs(r-.78),cut+max(0.,r-.86))));
          col=mix(vec3(.061,.004,.11),ink,1.-smoothstep(.055,.145,min(abs(r-.78),cut)));
        }
        gl_FragColor=vec4(col,alpha*vShape.y);
        #include <colorspace_fragment>
      }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
    capacity,
  );
  // Put persistent fields and wings under the cast, leaving actors and impacts legible.
  private floor = new T.InstancedMesh(new T.PlaneGeometry(), this.mesh.material, 128);
  private floorShapes = new T.InstancedBufferAttribute(new Float32Array(128 * 3), 3);
  private frontLimit = capacity;
  private stamp = new T.Object3D();
  private color = new T.Color();
  private rings = pool(40, () => ({ x: 0, z: 0, age: 1, r: 0, ink: 0 }));
  private bolts = pool(52, () => ({
    x: 0,
    z: 0,
    dx: 0,
    dz: 0,
    h: 0,
    dh: 0,
    age: 3,
    life: 0,
    size: 0,
    ink: 0,
    element: Element.Ember,
    flare: false,
    ice: false,
    zap: false,
    style: 0,
  }));
  private bursts = pool(24, () => ({ id: 0, age: 2, x: 0, z: 0, dx: 0, dz: 0, h: 0, dh: 0, caster: null as Actor | null,
    seal: 0, centered: false, quiet: false, bearing: 0, radius: 0, jumps: 0 }));
  private cursor = 0;
  private crestLife = 0;
  private shake = 0;
  // The simulation decides if a strike is awake. Sampling only its rising edge
  // keeps a delayed frame, pause or repeatedly rendered snapshot from replaying the cue.
  private charging = new WeakSet<Actor>();
  private footprints = new WeakMap<Actor, number>();
  private sparks = pool(64, () => ({ id: 0, x: 0, z: 0, h: 0, age: 1, color: 0 }));
  private si = 0;
  private readonly debris = new ImpactShards();
  private readonly wards = new Array<Actor | undefined>(134);
  private wardCount = 0;
  private readonly upZ: number;
  private point(x:number,z:number,h:number,r:number,color:number,power:number,rank=1) {
    this.lights.offer(x,h*this.C,z-h*this.upZ,r,color,power,rank);
  }
  private impact(x:number,z:number,h:number,kind:Element,strong:boolean) {
    if (this.motion.matches && this.mesh.count+8 < this.frontLimit)
      this.debris.burst(x,z,h,kind,strong);
  }
  private fragments(dt:number) {
    const d = this.debris;
    if (!this.motion.matches) { d.clear(); return; }
    for (let i=0; i<SUB_CAP; ++i) {
      if (!d.sample(i,dt) || this.mesh.count>=this.frontLimit-4) continue;
      const p=d.slots[i];
      this.draw(d.x,d.z,d.size*(p.shape===2?.44:1),d.size*(p.shape===1?this.C:1),
        d.color,d.alpha,p.shape,p.spin*p.age,p.age*5,d.h);
    }
  }
  get activeInstances() {
    return this.mesh.count + this.floor.count;
  }
  // Stage replay resets the presentation only. No simulation tick or new GPU allocations.
  resetStage() {
    for (const q of this.bursts) { q.age = 2; q.caster = null; }
    for (const p of this.bolts) p.age = 3;
    for (const p of this.rings) p.age = 1;
    for (const p of this.sparks) p.age = 1;
    this.lights.clear();
    this.debris.clear();
    this.wards.fill(undefined);
    this.wardCount = 0;
    this.charging = new WeakSet();
    this.footprints = new WeakMap();
    this.mesh.count = this.floor.count = this.crestLife = this.shake = 0;
    this.mesh.visible = this.floor.visible = false;
  }
  get trauma() {
    // A quick impact with a soft tail. Repeated collapses restart, never stack.
    return this.motion.matches ? .18 * this.shake * this.shake : 0;
  }
  private ri = 0;
  private bi = 0;
  private motion = matchMedia('(prefers-reduced-motion:no-preference)');
  constructor(
    scene: T.Scene,
    private tilt: number,
    private C: number,
    private light: Architecture,
    private origins:readonly number[]=[],
    private audio?: Pick<import('../audio/SymphonicAudioEngine').SymphonicAudioEngine, 'charge'>,
    readonly lights = new SpellLights(),
  ) {
    this.upZ = Math.sin(tilt);
    this.mesh.geometry.setAttribute('shape', this.props);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.props.setUsage(T.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.color);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5.4;
    this.floor.geometry.setAttribute('shape', this.floorShapes);
    this.floor.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.floor.setColorAt(0, this.color);
    this.floor.renderOrder = 3.6;
    this.floor.frustumCulled = false;
    this.floor.count = 0;
    scene.add(this.mesh, this.floor);
  }
  private accent(id:number) {
    if(!this.origins.includes(id))return 0;
    return id===244?0xc58aff:id===136?0x74f0a2:id===144?0xffcd58:0x80ff32;
  }
  private element(id: number) {
    const tint = this.accent(id);
    if (tint) return tint;
    switch (id) {
      case 151: return 0xff7936;
      case 251: return 0x65ffbb;
      case 136: return 0xc070ff;
      case 244: case 144: return 0x54e3ff;
      case 145: return 0x85ff35;
      case 240: return 0xffc236;
      case 206: return 0x81aaff;
      case 204: case 214: case 221: return 0xffdc6e;
      case 222: return 0xb172ff;
      case 220: case 241: return 0x77ceff;
      case 209: case 211: return 0x8bf5ea;
      case 235: return 0x43ffc0;
      case 107: case 208: return 0xff8332;
    }
    const skill = SKILLS[id];
    return skill?.color ? palette[id]
      : skill?.action === 'heal_wave' ? 0x65ffbb
      : skill?.action === 'chain' ? 0xb58aff
      : skill?.action === 'bombard' ? 0xff8638 : 0xffbe55;
  }
  private gathering(a: Actor) {
    const u = a.unit!;
    const grade = u.rarity;
    const great = grade >= 4;
    const k = this.motion.matches ? a.windup : .68;
    if (!this.charging.has(a)) {
      this.charging.add(a);
      this.audio?.charge(u, a.x, (u.isApex ? .30 : .24) * (1 - a.windup));
    }
    const ink = this.element(u.id);
    const d = (3.22 + grade * .27) * (1 - .31 * k);
    const h = height(a) + (great ? .48 : .31);
    const x = a.x + (a.right ? 1 : -1) * (great ? .71 : .53);
    const hot = .57 + grade * .04 + .23 * k;
    this.draw(a.x,a.z,d,d*this.C,ink,hot,16,0,-.65*k);
    this.draw(x,a.z,1.16+k,1.16+k,ink,.78,0,0,0,h);
    this.draw(x,a.z,.78+k,.96+k,0xffffec,hot,8,k*.62,0,h);
    const action = SKILLS[u.id].action;
    const rune = crest[u.id] ?? (u.id === 234 || u.id === 228 || u.id === 244 ? 6
      : action === 'stomp' ? 12 : action === 'whirlwind' ? 32
      : action === 'cleave_wave' ? 23 : action === 'chain' && arcChain(u.id) ? 24 : 11);
    this.draw(a.x,a.z,d*1.16,d*1.16*this.C,ink,.88*hot,rune,0,k*1.31);
    for (let i=0;i<4;i++) {
      const angle=i*Math.PI*.5+k*1.38, radius=(1-k)*1.45+.09;
      this.draw(x+radius*Math.cos(angle),a.z,.13,.46,ink,hot,2,angle-1.57,0,h+radius*Math.sin(angle));
    }
  }
  emit(e: Effect) {
    const a = e.from,
      b = e.to ?? a;
    // Anchor recipient effects to the simulation's actual heal/damage events. No
    // second area query or stale target references when a unit dies or moves.
    if (e.kind === 'heal' && a instanceof Actor && a.casting && a.unit &&
        SKILLS[a.unit.id].action === 'heal_wave' && this.motion.matches) {
      // Tranquility can restore health twice to the same ally in one tick.
      for (const hit of this.sparks)
        if (hit.age === 0 && hit.id === a.unit.id && hit.x === b.x && hit.z === b.z) return;
      const hit = this.sparks[this.si++ % this.sparks.length];
      hit.age = 0;
      hit.id = a.unit.id;
      hit.color = this.element(hit.id);
      hit.x = b.x;
      hit.z = b.z;
      hit.h = height(b);
      return;
    }
    if (e.kind === 'hit') {
      if (e.signature) {
        const color = this.element(e.signature);
        this.light.ripple(b.x, b.z, color, 1.32);
        this.light.flash(b, '#' + color.toString(16).padStart(6, '0'), 4, 0.78);
      } else {
        if (/^\d/.test(e.text ?? '')) {
          const spark = this.sparks[this.si++ % this.sparks.length];
          spark.x = b.x;
          spark.z = b.z;
          spark.h = height(b);
          spark.age = 0;
          const id = e.sourceId;
          spark.id = id && (corridor(id) || id === 152 || SKILLS[id]?.action === 'chain') ? id : 0;
          spark.color = spark.id ? this.element(spark.id) : this.color.set(e.color).getHex();
          this.light.ripple(b.x, b.z, 0xaff1ff, 0.41);
        }
        return;
      }
    }
    const collapse = e.kind === 'ring' && a instanceof Actor && !a.unit && a.hp <= 0;
    if (collapse || e.signature) {
      const seal = e.signature && crest[e.signature];
      // Signatures communicate the affected area even in reduced motion.
      if (e.signature || this.motion.matches) {
        const q = this.bursts[this.cursor++ % this.bursts.length];
        q.id = e.signature ?? 0;
        q.centered = false;
        q.caster = q.id === 144 && a instanceof Actor ? a : null;
        q.seal = seal ?? 0;
        q.quiet = !this.motion.matches;
        q.jumps = 0;
        q.radius = a instanceof Actor
          ? (a.post ? a.range : q.id === 251 ? a.range + .8 : Math.max(5, a.range + 1))
          : 0;
        if (seal) {
          // Whirls, stomps, heals and intrinsic cleaves originate at the
          // caster. The ambush cleave switches to self with the cleave talent.
          q.centered = seal < 33 && q.id !== 134 && q.id !== 138 &&
            (q.id !== 133 || (a instanceof Actor && a.has(9)));
          q.bearing = Math.atan2(b.z - a.z, b.x - a.x);
          this.crestLife = .64;
        }
        q.age = 0;
        q.x = a.x;
        q.z = a.z;
        q.dx = b.x - a.x;
        q.dz = b.z - a.z;
        q.h = height(a);
        q.dh = height(b) - q.h;
        if (collapse && this.motion.matches) this.shake = 1;
      }
      if (e.signature) return;
    }
    if (e.kind === 'ring') {
      const r = this.rings[this.ri++ % this.rings.length];
      r.x = a.x;
      r.z = a.z;
      r.age = 0;
      r.r = e.size ?? 1;
      r.ink = this.color.set(e.color).getHex();
      if (r.r > 1.25) this.light.ripple(a.x, a.z, r.ink, 0.78);
      if (r.r > 1.25) this.light.flash(a, e.color, 1.6 * r.r);
      return;
    }
    const u = a instanceof Actor ? a.unit : undefined;
    // For a live link, use one persistent ribbon sampled at both endpoints each frame.
    if (e.chain && e.sourceId === 153) return;
    const p = this.bolts[this.bi++ % this.bolts.length];
    p.flare = e.kind === 'flare';
    p.ice = e.kind === 'shot' && !e.chain && !!u?.frost;
    p.zap = e.kind === 'shot' && (e.chain || !!u?.zap);
    p.element = p.flare ? Element.Star : elementOf(e.sourceId ?? u?.id ?? 0,p.ice,p.zap);
    p.size = (e.size ?? 5) * 0.069;
    p.x = a.x;
    p.z = a.z;
    p.dx = b.x - a.x;
    p.dz = p.flare ? (a.z > 0 ? -16 : 16) : b.z - a.z;
    p.h = height(a);
    p.dh = p.flare ? 0 : height(b) - p.h;
    p.life = p.flare ? 0.88 : p.zap ? 0.12 : p.size > 0.6 ? 0.32 : 0.21;
    p.ink = p.flare ? 0xffcf59 : p.ice ? 0x6adeff : p.zap ? 0xbc9aff : this.color.set(e.color).getHex();
    p.style = 0;
    if (e.kind === 'shot' && (e.chain || (a instanceof Actor && a.casting && u))) {
      const id = e.chain ? e.sourceId : u!.id;
      if (id) p.ink = this.element(id);
      p.style = id === 152 ? 38 : id === 252 ? 39 : id === 153 ? 40
        : id === 206 ? 19 : id === 136 ? 14 : id === 240 ? 20
        : p.zap ? 22 : p.ice ? 17
        : u?.artillery || u?.projectileKind === 'siege' || id === 107 || id === 208 ? 18 : 17;
      p.zap = p.style === 22;
      p.life = p.zap ? .18 : e.chain ? .16 : p.style === 18 ? .32 : .24;
      if (p.style === 38) { p.dh = 0; p.life = .4; }
    }
    p.age = 0;
    if (e.chain && e.sourceId && e.sourceId !== 252) {
      const cast = this.bursts[(this.cursor + this.bursts.length - 1) % this.bursts.length];
      if (cast.id === e.sourceId && cast.age === 0) p.age = -.07 * ++cast.jumps;
      if (arcChain(e.sourceId)) {
        p.style = 22;
        p.zap = true;
        p.life = .34;
      } else {
        p.zap = false;
        p.style = e.sourceId === 206 || e.sourceId === 116 ? 19 : 17;
        p.life = .25;
      }
    }
    this.light.flash(b, e.color, p.flare ? 6 : p.style ? 2.7 : 1.68, p.flare ? 1.6 : p.style ? .7 : .39);
  }
  private draw(
    x: number,
    z: number,
    w: number,
    h: number,
    color: number,
    opacity: number,
    shape = 0,
    angle = 0,
    phase = 0,
    alt = 0,
  ) {
    const behind = (shape >= 23 && shape <= 36) || shape === 16 || shape === 9 || shape === 12 || (shape === 11 && alt === 0) || (alt === 0 && w > 1.85 && (shape === 6 || shape === 4 || shape === 1));
    const target = behind ? this.floor : this.mesh;
    if (target.count >= (behind ? target.instanceMatrix.count : this.frontLimit) || opacity <= 0) return;
    const slot = target.count++,
      o = this.stamp;
    o.position.set(x, alt * this.C, z - alt * Math.sin(this.tilt));
    o.rotation.set(-Math.PI / 2 + this.tilt, 0, angle);
    o.scale.set(w, h, 1);
    o.updateMatrix();
    target.setMatrixAt(slot, o.matrix);
    target.setColorAt(slot, this.color.setHex(color));
    (behind ? this.floorShapes : this.props).setXYZ(slot, shape, opacity, phase);
  }
  // All tails sample the original arc rather than extrapolating beyond the caster.
  // Body scale and hit radius are independent of travel time and the simulation.
  private missile(p: (typeof this.bolts)[number], t: number, x: number, z: number,
                  h: number, arc: number, heading: number) {
    const {style, ink} = p;
    const moving = this.motion.matches;
    if (style === 38) {
      // The crossing of the returning blades coincides with the second damage test at 400 ms.
      const spread = .42 * Math.sin(t * Math.PI);
      for (let dir = -1; dir <= 1; dir += 2) {
        const px = x - Math.sin(heading) * spread * dir;
        const lift = h + Math.cos(heading) * spread * dir;
        const turn = heading + dir * (moving ? t * tau * 2.4 : .45);
        this.draw(px,z,1.63,1.63,0xff641d,.83,1,0,turn,lift);
        this.draw(px,z,1.34,1.34,ink,1,38,turn,0,lift);
        this.draw(px,z,.65,.65,0xffef96,.9,8,turn,0,lift);
      }
      return;
    }
    if (style === 39) {
      this.draw(x,z,1.52,2.16,ink,.7,0,heading,0,h);
      this.draw(x,z,1.41,1.98,ink,1,39,heading,moving ? t * tau : 0,h);
      if (moving) for (let i=1; i<5; i++) {
        const k=t-i*.05;
        if (k<=0) break;
        this.draw(p.x+p.dx*k,p.z+p.dz*k,.44,.16,i%2?0xeadeff:ink,
          .89-.13*i,2,heading+.36*Math.sin(i*4),0,p.h+p.dh*k+4*arc*k*(1-k)+.21*Math.cos(i*3));
      }
      return;
    }
    if (style === 40) {
      this.draw(x,z,1.44,1.44,ink,.64,0,0,0,h);
      this.draw(x,z,.88,1.54,ink,1,40,heading+Math.PI/2,0,h);
      return;
    }
    if (style === 22) {
      const rise = p.dh - p.dz*this.C;
      const reach = Math.max(.15, Math.hypot(rise,p.dx));
      const power = Math.min(1,(1-t)*4);
      this.draw(p.x+p.dx*.5,p.z+p.dz*.5,reach,1.52,ink,power,22,Math.atan2(rise,p.dx),
        moving ? Math.floor(t*4)*2.1 : 0,p.h+p.dh*.5);
      this.draw(p.x+p.dx,p.z+p.dz,1.8,1.8,ink,power,8,0,0,p.h+p.dh);
      return;
    }
    const scale = style === 14 ? 2.6 : style === 18 ? 1.84 : style === 19 ? 2 : 2.26;
    const breadth = Math.max(.34,p.size)*scale;
    if (moving) for (let i=1;i<=4;i++) {
      const k=t-.062*i;
      if (k<=0) break;
      const lift=p.h+p.dh*k+4*arc*k*(1-k);
      const color=style===18 ? 0xffab38 : ink;
      this.draw(p.x+p.dx*k,p.z+p.dz*k,1.63,breadth*(1-.13*i),color,.81-.145*i,0,heading,0,lift);
      this.draw(p.x+p.dx*k-.24*Math.sin(heading+i*2.7),p.z+p.dz*k,.38,.125,
        i%2?ink:0xfff9cf,.94-.12*i,2,heading,0,lift+.3*Math.cos(heading+i*2.7));
    }
    // Moon blades fan out, then reunite on the marked target. Branches use the same silhouette.
    if (style === 19) {
      const spread = moving ? .73*Math.sin(Math.PI*t) : 0;
      for (let i=moving?-1:0;i<=(moving?1:0);i++) {
        const offset=i*spread;
        this.draw(x-Math.sin(heading)*offset,z,1.08,1.08,ink,i ? .86 : 1,19,
          heading+offset*.64+(moving?t*tau:0),0,h+Math.cos(heading)*offset);
      }
    } else if (style === 20) {
      this.draw(x,z,2.1,2.68,ink,1,20,heading,0,h);
      this.draw(x,z,1.43,1.43,0xfffae2,.86,8,heading,0,h);
    } else {
      this.draw(x,z,1.05*scale,breadth,ink,1,style,heading,moving?t*13:0,h);
      if (style===17) this.draw(x,z,1.22,.106,0xf3fdff,.96,2,heading,0,h);
    }
  }
  private projectiles(dt: number) {
    for (const p of this.bolts) {
      if (p.age >= p.life + 0.24) continue;
      // A returning axe contacts its target at the apex, not on return.
      const contact=p.style===38 ? .5*p.life : p.life;
      if (p.age < contact && p.age + dt >= contact) {
        this.impact(p.x+p.dx,p.z+p.dz,p.h+p.dh,p.element,!!p.style || p.flare || p.size>.6);
        this.light.ripple(p.x + p.dx, p.z + p.dz, p.ink, p.ice || p.zap ? 1 : 0.62);
      }
      p.age += dt;
      if (p.age < 0) continue;
      const t = clamp(p.age / p.life, 0, 1),
        path = p.style === 38 ? 1 - Math.abs(2 * t - 1) : t,
        x = p.x + p.dx * path,
        z = p.z + p.dz * path;
      const arc = p.zap || p.style===14 || p.style===20 || p.style===38 ? 0 : p.size > 0.6 ? 2.15 : p.flare ? 0.4 : 0.59;
      const h = p.h + p.dh * t + 4 * arc * t * (1 - t);
      const heading = Math.atan2(p.dh - p.dz * this.C + 4 * arc * (1 - 2 * t), p.dx);
      if (this.motion.matches && (p.flare || p.style || p.ice || p.zap || p.size>.36)) {
        const strength=p.flare?1.7:p.style?1.13:.62;
        this.point(x,z,h,p.flare?5.6:3.2,p.flare?0xffb926:spellInk[p.element],
          strength*(t<1?.74:1.28*(1-(p.age-p.life)/.24)));
      }
      if (p.flare && this.motion.matches && t < 1) {
        const strength = Math.min(1, t * 13, (1 - t) * 2);
        this.draw(p.x, p.z, 3.1, 7.6, 0xffbc36, strength, 15, 0, t * 9, 3.78);
        this.draw(p.x, p.z, 3.8, 1.7, 0xffde67, strength, 8, 0, 0, 2.26);
      }
      if (t < 1) {
        if (p.style) {
          this.missile(p,t,x,z,h,arc,heading);
        } else {
          for (let i = 1; i <= 5; i++) {
            const k = Math.max(0, t - 0.032 * i);
            this.draw(
              p.x + p.dx * k,
              p.z + p.dz * k,
              p.flare ? 3 : 1.16,
              p.size * (1.14 - i * 0.135),
              p.ink,
              0.85 - i * 0.135,
              0,
              heading,
              0,
              p.h + p.dh * k + 4 * arc * k * (1 - k),
            );
          }
          this.draw(x, z, p.flare ? 3 : 1.05, p.flare ? 0.33 : p.size * 0.61, 0xfff5da, 1, 2, heading, 0, h);
        }
      } else {
        const q = (p.age - p.life) / 0.24;
        const radius = p.flare ? 4.2 : p.style ? Math.max(.95, p.size * 2.61) : p.size * 1.36;
        if (p.style) {
          const d = radius * (1.3 + 1.2 * Math.sqrt(q));
          this.draw(x,z,d,d,p.ink,.92*(1-q),1,0,q*4,h);
          this.draw(x,z,d*.63,d,0xffffe1,1-q,8,heading,0,h);
        }
        this.draw(x, z, radius * 2, radius * 2, p.ink, 1 - q, 0, 0, 0, h);
        for (let i = 0; i < (p.style && p.ice ? 12 : p.style || p.flare ? 7 : 4); i++) {
          const angle = i * 2.4;
          this.draw(
            x + Math.cos(angle) * q * radius,
            z,
            0.11,
            p.ice && p.style ? 0.58 : 0.26,
            p.ink,
            1 - q,
            2,
            angle,
            0,
            h + Math.sin(angle) * q * radius - 0.4 * q * q,
          );
        }
      }
    }
  }
  // Palette variants use the same geometry, material, pools and hit timing.
  private originCast(id:number,t:number,x:number,z:number,sx:number,sz:number,h:number,ink:number){
    const k=t/(id===244?1.46:1.1);
    if(k>=1)return;
    const light=Math.min(1,k*8,(1-k)*4);
    if(id===145){
      const a=Math.atan2((sz-z)*this.C,x-sx);
      for(let i=0;i<4;i++){
        const u=clamp(k*1.9-i*.1,0,1);
        if(u<=0||u>=1)continue;
        this.draw(sx+(x-sx)*u,sz+(z-sz)*u,3.6,1.5, i%2?ink:0xbafb82,Math.sin(u*Math.PI),7,
          a+(i%2?-1:1)*(.42+u*2.1),0,h+.38*i);
      }
      this.draw(x,z,3.2,3.2*this.C,ink,light*.76,11,-k*2);
      return;
    }
    const diameter=id===144?4.6:id===244?6:4.8;
    this.draw(x,z,diameter,diameter*this.C,ink,light*.84,11,0,k*1.25);
    if(id===144){
      const rise=Math.min(1,k*6);
      this.draw(x,z,.68*light,6*rise,0xffeb94,light,2,0,0,2.63*rise);
      this.draw(x,z,2.5*light,5*rise,ink,light*.48,0,0,0,2.28*rise);
      this.draw(x,z,1.25,1.85,0xffffff,light,8,0,0,1.09);
      this.draw(x,z,7*k,7*k*this.C,ink,light,1,0,k*13);
    }
    for(let i=0;i<16;i++){
      const a=i*2.4, r=diameter*.46*Math.sqrt((i+.5)/16);
      const u=(k*(id===144?1:2)+i*.087)%1;
      const up=id===144, arrow=id===136;
      const px=x+Math.sin(a)*r+(up?0:(1-u)*(arrow?1.8:-.8)),pz=z+Math.cos(a)*r;
      const alt=up?.15+2.2*u:4*(1-u*u)+.12, opacity=Math.sin(u*Math.PI)*light;
      this.draw(px,pz,up?.1:arrow?.135:.24,up?.36:1.44,i%3?ink:0xffdf79,opacity,2,up?0:arrow?-.42:.2,0,alt);
      if(!up)this.draw(px,pz,.42,.59,i%2?0xfff3b7:0xffffff,opacity,arrow?3:8,arrow?2.72:t*3,0,alt-.43);
    }
  }
  private contact(p: (typeof this.sparks)[number]) {
    const { x, z, h, id, color: hue, age } = p;
    const heal = SKILLS[id].action === 'heal_wave';
    const k = age / (heal ? .86 : .58);
    if (k >= 1) return;
    const power = Math.min(1, .55 + k*5, (1-k)*2.3);
    const d = .74 + 1.59*Math.sqrt(k);
    if (heal) {
      const high = Math.max(3.2, h+1.86) * Math.min(1, .46+k*3);
      this.draw(x,z,1.86,high,hue,power*.61,15,0,k*10,high*.5);
      this.draw(x,z,d,d*this.C,hue,power*.89,1,0,-k*6);
      for (let i=0; i<5; i++) {
        const angle = i*tau/5 + k*2.3;
        const px = x+.61*Math.cos(angle), pz = z+.61*Math.sin(angle);
        const lift = k*(1.48+.27*i)+.17;
        this.draw(px,pz,.29,.72,i%2 ? hue : 0xfffee2,power, i%2 ? 17 : 8,
          1.57+.57*Math.sin(angle),0,lift);
      }
      return;
    }
    if (arcChain(id)) this.draw(x,z,1.82,1.8,hue,power*.83,15,0,k*9,h+.52);
    if (id === 221) this.draw(x,z,1.63,4.9,hue,power*.89,15,0,k*11,2.45);
    this.draw(x,z,d,d,hue,power*.85,1,0,k*7,h);
    this.draw(x,z,d*1.08,d*1.36,hue,power,8,k*.32,0,h);
    this.draw(x,z,d*.67,d*.79,0xfffff4,power,8,.78+k*.32,0,h);
    for (let i=0; i<4; i++) {
      const angle = i*1.57 + x, r = .35 + k*.96;
      this.draw(x+Math.cos(angle)*r,z,.53,.13,hue,power,2,angle,0,h+Math.sin(angle)*r);
    }
  }

  private sanctuary(q: (typeof this.bursts)[number], hue: number, radius: number) {
    const k = q.age/.94;
    if (k >= 1) return;
    const { x, z, h, id } = q;
    const power = Math.min(1, .36+k*6, (1-k)*3.3);
    const d = radius * 2, wave = d*(1-(1-k)**3);
    this.draw(x,z,d,d*this.C,hue,power*.72,11,0,-k*.79);
    this.draw(x,z,wave,wave*this.C,0xfff4b7,power*.91,1,0,k*7);
    this.draw(x,z,1.84,3.95,hue,.52*power,15,0,k*9,1.97);
    this.draw(x,z,1.47,2.34,0xfffae3,power,8,0,0,h+.37+k*.96);
    // Druid rain falls at the outer ring while the recipient plumes rise.
    const rain = id === 238 || id === 239;
    for (let i=0;i<14;i++) {
      const a = i*2.4+k*.48, r = radius*(.41+.48*((i*5)%14)/14);
      const f = (k+i/14)%1, glow = power*Math.sin(Math.PI*f);
      const px = x+Math.cos(a)*r, pz = z+Math.sin(a)*r;
      const lift = rain ? 3.35*(1-f) : .24+1.9*f;
      this.draw(px,pz,rain ? .21 : .52,rain ? 1.22 : .86,i%3 ? hue : 0xfff7b7,glow,
        rain ? 2 : 8,rain ? -.17 : k*.43,0,lift);
      if (rain) this.draw(px,pz,.44,.56,0xc6ffdd,glow,8,0,0,lift);
    }
  }

  // Work in the camera plane for the spread so a vertical lane reads as
  // clearly as a horizontal shot. The centerline itself stays in world space.
  private corridorCast(q: (typeof this.bursts)[number], hue: number) {
    const { x, z, h, age: t, id } = q;
    const k = t/.82;
    if (k >= 1) return;
    const dist = Math.hypot(q.dx,q.dz);
    if (dist < .01) return;
    const scale = Math.max(1, q.radius/dist);
    const dx = q.dx*scale, dz = q.dz*scale, rise = q.dh-dz*this.C;
    const length = Math.hypot(dx,rise), aim = Math.atan2(rise,dx);
    const nx = -Math.sin(aim), ny = Math.cos(aim);
    const power = Math.min(1,.5+k*7,(1-k)*3);
    const d = 2.36 + 2.35*Math.sqrt(k);
    this.draw(x,z,d,d*this.C,hue,power,16,0,k*3);
    this.draw(x,z,d*.83,d*.83*this.C,0xfaffdc,power*.81,11,0,-k*3);
    if (id === 235) {
      // Two braided winds. Each crest and trough is a curved ribbon.
      const head = Math.min(1,k*3.8+.16);
      for (let j=0; j<5; j++) {
        const f = (j+.5)*head/5;
        const turn = Math.cos(k*7+j*Math.PI);
        for (let side=-1; side<=1; side+=2) {
          const off = .44*side*turn;
          this.draw(x+dx*f+nx*off,z+dz*f,length*head*.25,1.44,hue,power*.76,7,
            aim+(off < 0 ? Math.PI : 0),0,h+q.dh*f+ny*off);
        }
      }
      for (let j=-4; j<=4; j++) {
        const f = (k-.038*((j+4)*5%9))/.68;
        if (f <= 0 || f >= 1) continue;
        const hot = power*Math.min(1,f*12,(1-f)*8);
        const off = j*.30*(.45+.55*Math.sin(Math.PI*f));
        const px = x+dx*f+nx*off, pz = z+dz*f, lift = h+q.dh*f+ny*off;
        const angle = aim + j*.038*Math.cos(Math.PI*f);
        this.draw(px,pz,2.6,.41,hue,hot*.72,0,angle,0,lift);
        this.draw(px,pz,2.12,.31,j%2 ? hue : 0x25dfa1,hot,17,angle,0,lift);
        this.draw(px+.49*Math.cos(angle),pz,1.24,.09,0xf2fff4,hot,2,angle,0,lift+.49*Math.sin(angle));
      }
    } else if (id === 250) {
      for (let j=0; j<3; j++) {
        const f = (k-j*.19)/.62;
        if (f<=0 || f>=1) continue;
        const px=x+dx*f, pz=z+dz*f, lift=h+q.dh*f;
        const turn=aim+f*9.4+j, hot=Math.min(1,.26+f*5,(1-f)*6);
        this.draw(px,pz,2.63,2.63,hue,.53*hot,1,0,turn,lift);
        this.draw(px,pz,2.44,2.44,hue,hot,19,turn,0,lift);
        this.draw(px,pz,2.19,2.19,0xeaffff,hot,19,turn+Math.PI,0,lift);
        this.draw(px,pz,2.84,1.6,hue,hot,7,aim-1.57,0,lift);
        this.draw(px,pz,1.17,1.17,0xffffff,hot,8,turn,0,lift);
      }
    } else {
      const ice = id === 234, tip = Math.min(1,.12+k*5);
      const f = tip*.5;
      this.draw(x+dx*f,z+dz*f,length*tip,1.46,hue,power,13,aim,k*19,h+q.dh*f);
      this.draw(x+dx*f,z+dz*f,length*tip,.13,0xfffff3,power*.87,2,aim,0,h+q.dh*f);
      for (let j=0; j<12; j++) {
        const u = ((k*1.24+j/12)%1)*tip;
        const off = Math.sin(j*2.4+k*8)*.56;
        const px = x+dx*u+nx*off, pz = z+dz*u, lift = h+q.dh*u+ny*off;
        this.draw(px,pz,ice ? .9 : .65,ice ? .31 : .94,j%3 ? hue : 0xfffeee,
          Math.sin(u*Math.PI)*power,ice ? 17 : 8,ice ? aim+off : k,0,lift);
      }
    }
  }

  private bombard(q: (typeof this.bursts)[number], hue: number, radius: number) {
    const t = q.age, k = t/1.05;
    if (k >= 1) return;
    const x = q.x+q.dx, z = q.z+q.dz, d = radius*2;
    const power = Math.min(1,.36+k*6,(1-k)*4);
    if (q.id === 234 || q.id === 228) {
      this.draw(x,z,d,d*this.C,hue,power*.84,6,0,k*.95);
      this.draw(x,z,d,d*this.C,0xc1f6ff,power*.85,11,0,-k*.52);
      const wave = d*Math.min(1,k*1.7);
      this.draw(x,z,wave,wave*this.C,0x77ecff,power*.93,1,0,k*10);
      for (let i=0; i<3; i++) {
        const angle = i*tau/3-k*3.5;
        this.draw(x+radius*.36*Math.sin(angle),z,d*.84,d*.37,hue,power*.56,7,
          angle,0,.66+.42*i);
      }
      for (let i=0; i<24; i++) {
        const f = (t-i*.021)/.43;
        if (f <= 0 || f >= 1.27) continue;
        const a = i*2.4, r = radius*Math.sqrt((i+.35)/24)*.91;
        const high = Math.max(0, 4.2*(1-f*f));
        const px = x+Math.cos(a)*r+high*.32, pz = z+Math.sin(a)*r;
        if (f < 1) {
          const hot = power*Math.min(1,f*6), len = 1.17 + .21*(i%4);
          this.draw(px+.13,pz,.31,len*1.75,0x89eaff,hot*.69,2,-.31,0,high+.46);
          this.draw(px,pz,len,.38,i%3 ? hue : 0x9aeaff,hot,17,-1.88,0,high);
        } else {
          this.draw(px,pz,1.06,1.23,0xd5ffff,power*(1.27-f)*3.7,8,a,0,.19);
        }
      }
    } else if (q.id === 242 || q.id === 222 || q.id === 221 || q.id === 253) {
      const voidRift = q.id === 222;
      this.draw(x,z,d,d*this.C,hue,power,11,0,-k*.89);
      this.draw(x,z,d*.92,d*.92*this.C,hue,power*.81,voidRift ? 12 : 16,0,k*1.25);
      for (let i=0; i<11; i++) {
        const f = (t-i*.059)/.45;
        if (f <= 0 || f >= 1) continue;
        const a = i*2.4, r = radius*.86*Math.sqrt(((i*7)%11)/11);
        const px=x+r*Math.cos(a), pz=z+r*Math.sin(a);
        const high = (4.3+i%3*.57)*(1-Math.min(1,f*2.9)**2);
        const hot = power*Math.min(1, f*8, (1-f)*1.88);
        this.draw(px,pz,1.38,5.25,hue,hot*.76,15,0,k*12+i,2.62+high);
        this.draw(px,pz,1.42,2.32,voidRift ? 0xe9acff : 0xfffdeb,hot,8,f*.18,0,high+.34);
        this.draw(px,pz,1.66,1.72,hue,hot,8,f*.21+.78,0,high+.34);
        if (f>.34) {
          const rim = .86+1.59*(f-.34);
          this.draw(px,pz,rim,rim*this.C,hue,hot*.83,1,0,f*8);
        }
      }
    } else {
      this.meteors(q.id,x,z,t,hue,radius,power);
    }
  }

  private meteors(id: number, x: number, z: number, t: number, hue: number, r: number, power: number) {
    const fel = id === 138;
    const rock = fel || id === 150 || id === 129 || id === 132 || id === 119 || id === 210 || id === 149;
    const flame = fel ? 0xbfff45 : 0xffb932;
    const d = r*2;
    this.draw(x,z,d,d*this.C,hue,.74*power,16,0,-t*1.75);
    for (let i=0; i<5; i++) {
      const a=i*2.4, off=i ? r*.69 : 0;
      const px=x+Math.cos(a)*off, pz=z+Math.sin(a)*off;
      const f=(t-.076*i)/.396;
      if (f<0 || f>1.75) continue;
      const size=i ? .84 : fel ? 2.21 : 1.72;
      if (f<1) {
        const high=4.4*(1-f*f), cx=px+high*.37;
        const hot=power*Math.min(1,.33+f*5);
        this.draw(cx+.62,pz,size*1.84,3.84,hue,hot*.9,15,-.35,t*19,high+1.66);
        this.draw(cx,pz,size*1.78,size*1.78,flame,hot*.83,0,0,0,high);
        this.draw(cx,pz,size*(rock ? 1 : 1.49),size,hue,hot,rock ? 42 : 18,-1.92,t*7+i,high);
        for (let j=1; j<=3; j++) {
          const shift = Math.sin(j*2.4+t*5)*size*.46;
          this.draw(cx+shift+.27*j,pz,.23,1.27,j%2 ? flame : hue,.82*hot,2,-.35,0,high+j*.67);
        }
      } else {
        const hot=power*(1.75-f)*1.31;
        this.draw(px,pz,size*1.61,size*1.25,flame,hot,8,0,0,.36);
        if (i) this.draw(px,pz,1.2,2.73,hue,.82*hot,15,0,f*8,1.35);
      }
    }
    if (t < .396) return;
    const k=(t-.396)/.654, wave=d*Math.min(1,Math.sqrt(k*2.31));
    this.draw(x,z,d,d*this.C,hue,power,12,0,.24);
    this.draw(x,z,wave,wave*this.C,flame,power,1,0,k*10);
    this.draw(x,z,3.28,5.16,hue,power*.9,15,0,k*15,2.58);
    this.draw(x,z,1.46,4.12,flame,power*.83,15,0,-k*14,2.06);
    for (let i=0; i<16; i++) {
      const a=i*2.4, reach=r*(.28+.68*Math.sqrt(k));
      const lift=(1-k)*(.32+k*(3.88+i%5));
      this.draw(x+Math.cos(a)*reach,z+Math.sin(a)*reach,.24,.78,i%2 ? flame : hue,power,
        17,Math.atan2(1-2*k,Math.cos(a))-1.57,0,lift);
    }
  }

  private chainCast(q: (typeof this.bursts)[number], hue: number) {
    const { x, z, h, dx, dz, dh, id } = q;
    const k = q.age/.74;
    if (k >= 1) return;
    const power = Math.min(1,.48+k*6,(1-k)*2.48);
    const aim = Math.atan2(dh-dz*this.C,dx);
    const d = 2.3 + 1.98*Math.sqrt(k);
    this.draw(x,z,d,d*this.C,hue,power,16,0,-k*2);
    this.draw(x,z,d*.82,d*.82*this.C,hue,power*.85,11,0,k*3);
    this.draw(x,z,2.37,2.37,hue,power,8,k*.63,0,h);
    if (arcChain(id)) {
      const length = Math.hypot(dx,dh-dz*this.C);
      const phase = Math.floor(8*k)*1.63;
      this.draw(x+.5*dx,z+.5*dz,length,1.92,hue,power,22,aim,phase,h+.5*dh);
      this.draw(x+.5*dx,z+.5*dz,length,.85,hue,power*.72,22,aim,-phase,h+.5*dh);
      for (let j=0;j<9;j++) {
        const f=(j/9+k*1.7)%1;
        const offset=Math.sin(j*2.4+phase)*.61*Math.sin(Math.PI*f);
        this.draw(x+f*dx-Math.sin(aim)*offset,z+f*dz,.74,.47,
          j%2 ? hue : 0xfffcd9,power,8,aim,0,h+f*dh+Math.cos(aim)*offset);
      }
    } else {
      const blade=id===206 || id===116;
      for (let j=-2;j<=2;j++) {
        const f=(k-.084*Math.abs(j))/.78;
        if (f<=0 || f>=1) continue;
        const hot=power*Math.min(1,f*9,(1-f)*6);
        const off=j*.66*Math.sin(f*2.24);
        const px=x+dx*f-Math.sin(aim)*off, pz=z+dz*f, lift=h+dh*f+Math.cos(aim)*off;
        const dir=aim+j*.21*Math.cos(f*2.24);
        this.draw(px,pz,2.45,.49,hue,.78*hot,0,dir,0,lift);
        this.draw(px,pz,blade ? 1.32 : 1.91,blade ? 1.32 : .41,hue,hot,
          blade ? 19 : 17,blade ? aim+f*10 : dir,0,lift);
        this.draw(px,pz,1.03,.12,0xeaffff,hot,2,dir,0,lift);
      }
    }
  }

  private melee(q: (typeof this.bursts)[number], hue: number, radius: number) {
    const k=q.age/.78;
    if (k>=1) return;
    const { x, z, h, id } = q;
    const kind=SKILLS[id].action;
    const spin=kind==='whirlwind', stomp=kind==='stomp';
    const power=Math.min(1,(1-k)*2.56);
    const aim=Math.atan2(q.dh-q.dz*this.C,q.dx);
    const progress=1-(1-k)**3;
    const d=radius*2*(.43+.57*progress);
    if (stomp) {
      this.draw(x,z,d,d*this.C,hue,power,12,0,.61);
      this.draw(x,z,d,d*this.C,0xffe5a6,power,1,0,k*9);
      this.draw(x,z,d*.75,d*.75*this.C,hue,power*.8,16,0,k*.33);
      this.draw(x,z,1.98,3.14,hue,power*.78,15,0,k*10,1.56);
    } else {
      const angle=aim + (spin ? k*tau*1.27 : (progress-.59)*1.78);
      const reach=d*1.19;
      this.draw(x,z,reach,reach,hue,power,21,angle,0,h);
      this.draw(x,z,reach*.86,reach*.86,hue,power*.88,21,angle+(spin ? Math.PI : -.48),0,h+.24);
      this.draw(x,z,reach*.96,reach*.96,0xfff8d4,power*.71,21,angle-.16,0,h+.05);
      this.draw(x,z,d,d*this.C,hue,power*.85,spin ? 1 : 12,0,spin ? k*9 : .52);
      if (id === 133) {
        const tx=x+q.dx, tz=z+q.dz, high=h+q.dh;
        // Paired wind cuts converge on the revealed target.
        for (let side=-1;side<=1;side+=2) {
          const dir=aim+side*.84;
          this.draw(tx,tz,4.55,1.3,hue,power,7,dir,0,high);
          this.draw(tx,tz,3.92,.98,0xfff2bc,power*.82,7,dir+.08,0,high);
          for (let i=0;i<9;i++) {
            const offset=(i-4)*.46*progress;
            this.draw(tx+offset*Math.cos(dir),tz,.66,.18,i%2 ? hue : 0xffdd9a,
              power,2,dir+.22,0,high+offset*Math.sin(dir)+.37*Math.sin(i*2.4));
          }
        }
      }
      if (id === 124) {
        // The rotating saw has a solid orange hub and discrete swept teeth.
        this.draw(x,z,d*.89,d*.89,hue,power,1,0,k*14,h);
        for (let j=0;j<12;j++) {
          const turn=j*tau/12+k*8;
          this.draw(x+Math.cos(turn)*d*.4,z,.82,.32,j%2 ? hue : 0xffedd1,
            power,17,turn+.91,0,h+Math.sin(turn)*d*.4);
        }
      }
    }
    for(let i=0; i<12; i++) {
      const a=stomp || spin ? i*tau/12+(spin ? k*5 : .26) : aim+(i-5.5)*.18;
      const distance=d*(.27+.07*(i%4));
      const lift=Math.sin(k*Math.PI)*(.47+.32*(i%4)) + (stomp ? .13 : h*.76);
      const px=x+Math.cos(a)*distance, pz=z-Math.sin(a)*distance;
      this.draw(px,pz,.23,.69,i%3 ? hue : 0xfff3c9,power,stomp ? 17 : 2,a+k*3,0,lift);
      this.draw(px,pz,.67,.82,hue,power*.49,0,0,0,lift);
    }
  }

  private technique(q: (typeof this.bursts)[number]) {
    const k = q.age / .78;
    if (k >= 1) return;
    const x = q.x + q.dx, z = q.z + q.dz, h = q.h + q.dh;
    const hue = this.element(q.id), hot = Math.sin(k*Math.PI);
    const halo = 2.1+1.88*Math.sqrt(k);
    this.draw(q.x,q.z,halo,halo*this.C,hue,hot*.93,16,0,-k*2);
    this.draw(q.x,q.z,halo*.83,halo*.83*this.C,hue,hot*.85,11,0,k*2);
    switch (q.id) {
      case 152: {
        const turn = Math.atan2(-q.dz*this.C,q.dx);
        for (let dir=-1; dir<=1; dir+=2) {
          const angle=turn+dir*(k*2.83-.31);
          const size=1.83+1.73*k;
          this.draw(x,z,size,size,hue,hot*.93,21,angle,0,h);
          this.draw(x,z,size*.72,size*.72,0xffcc64,hot*.84,21,angle+.27*dir,0,h);
        }
        break;
      }
      case 153: {
        for (let i=0;i<6;i++) {
          const angle=i*tau/6+2.62*k, d=1.58*(1-k)+.17;
          const lift=h+.94*k+.34*Math.sin(angle*2);
          this.draw(x+d*Math.cos(angle),z+d*Math.sin(angle),.29,.61,
            i%2?0xff5d9d:hue,hot,40,-.48*Math.sin(angle),0,lift);
        }
        this.draw(x,z,1.2+1.66*k,1.54+1.87*k,hue,.91*hot,1,0,-5*k,h);
        const direction = Math.atan2(q.dh-q.dz*this.C,q.dx)-1.57;
        for (let i=0;i<12;i++) {
          const f=(k+i/12)%1, side=i%2 ? 1 : -1;
          const lift=h-f*q.dh+.58*side*Math.sin(Math.PI*f);
          this.draw(x-q.dx*f,z-q.dz*f,.25,.48,i%3 ? hue : 0xffcdb5,
            hot*Math.sin(Math.PI*f),40,direction,0,lift);
        }
        break;
      }
      case 252: {
        for (let i=0;i<8;i++) {
          const angle=i*tau/8+2.34*k, d=.52+1.51*k;
          const lift=h+k*(i%3+.74);
          this.draw(x+d*Math.cos(angle),z+d*Math.sin(angle),.19,.75,i%2?0xcdadff:0x7655d8,
            hot,14,angle+1.1,5*k,lift);
        }
        this.draw(x,z,1.74,1.74,hue,.65*hot,0,0,0,h);
        break;
      }
      case 253: {
        this.draw(x,z,1.78,4.13,0xe5282c,.92*hot,15,0,k*9,2.04);
        this.draw(x,z,1.53,2.37,0xffdf85,hot,8,0,0,h+1.38*(1-k));
        this.draw(q.x,q.z,1.38,3.47,0xffe790,.74*hot,15,0,-k*7,1.72);
        for (let i=0;i<6;i++) {
          const theta=i*tau/6+k;
          this.draw(q.x+Math.cos(theta),q.z+Math.sin(theta),.29,.6,0xfffbe0,hot,8,0,0,.3+k*1.62);
        }
        break;
      }
      case 154:
      case 254: {
        const war = q.id === 154;
        const d = q.radius * (1 - (1-k)**3);
        this.draw(x,z,q.radius*2,q.radius*2*this.C,hue,hot,war ? 12 : 11,0,war ? .58 : -k);
        this.draw(x,z,d*2,d*2*this.C,hue,hot,1,0,k*8);
        this.draw(x,z,2.47,4.57,hue,hot*.72,15,0,k*12,2.27);
        for (let i=0;i<8;i++) {
          const angle=i*tau/8;
          const px=x+d*Math.cos(angle), pz=z+d*Math.sin(angle);
          const lift=war?.15+.32*hot:.24+.95*k;
          this.draw(px,pz,.59,.75,war?0xff6834:0xffec99,.86*hot,war?3:8,0,0,lift);
          this.draw(px,pz,.88,2.24,hue,hot*.61,15,0,i+k*8,1.1);
        }
        break;
      }
    }
  }
  private spells(dt: number) {
    this.shake = this.motion.matches ? Math.max(0, this.shake - dt / .18) : 0;
    for (const q of this.bursts) {
      if (q.age > (q.id === 244 ? 1.47 : 1.12)) {
        q.caster = null;
        continue;
      }
      const strike = !q.id ? .07 : q.id===244 ? .26 : q.id===151 || q.id===251 ? .19 : .14;
      if (!q.quiet && q.age<strike && q.age+dt>=strike && (!q.id || UNITS[q.id]?.rarity>=4)) {
        this.impact(q.centered?q.x:q.x+q.dx,q.centered?q.z:q.z+q.dz,
          !q.id ? .52 : q.centered ? q.h : q.h+q.dh,elementOf(q.id),true);
      }
      q.age += dt;
      if (!q.id && (q.quiet || !this.motion.matches)) continue;
      const t = q.age,
        x = q.x + q.dx,
        z = q.z + q.dz;
      if (!q.quiet && this.motion.matches) {
        const strength = q.id ? (UNITS[q.id]?.rarity>=4 ? 2.65 : 1.08) : 3;
        const fade = Math.max(0,1-t/(q.id===244?1.47:1.12));
        const color = q.id===251 ? spellInk[Element.Ember] : this.element(q.id);
        this.point(q.centered?q.x:x,q.centered?q.z:z,.98,strength>2?5.8:3.9,color,
          strength*fade*Math.min(1,.36+t/strike),1.5);
      }
      if ((q.id >= 152 && q.id <= 154) || (q.id >= 252 && q.id <= 254)) {
        this.technique(q);
        if (q.id === 253) this.bombard(q,0xff6861,SKILLS[253].radius!);
        continue;
      }
      if (q.id===151 || q.id===251) {
        const k=Math.min(1,t/1.12), fade=Math.sin(k*Math.PI);
        if(q.id===151){
          const radius=2.1+3.55*k;
          this.draw(x,z,radius,radius*this.C,0xffac38,.95*fade,11,0,-t*1.8);
          this.draw(x,z,1.46,4.8,0xff6437,.77*fade,2,0,0,1.7);
          for(let j=0;j<36;j++){
            const f=j/36, twist=f*9+6*t+(j%2)*Math.PI;
            const wing=(j%2?1:-1)*f*3.4, lift=Math.min(1,1.34*k);
            const px=x+Math.cos(twist)*(.43+f)*(1-lift)+wing*lift;
            const pz=z+Math.sin(twist)*(.5+.57*f);
            this.draw(px,pz,.15,.52+f*.45,j%3?0xff7034:0xffe475,fade,2,
              Math.atan2(x-px,1.2),0,.22+1.8*f+1.91*k+.42*Math.sin(5*f));
          }
        }else{
          const length=Math.hypot(q.dx,q.dz)||1;
          const scale=Math.max(1,q.radius/length);
          const angle=Math.atan2(-q.dz*this.C,q.dx);
          for(let j=0;j<42;j++){
            const home=j%2===0, f=(j/42+k*1.16)%1, path=home?1-f:f;
            const spread=(.42+path*1.28)*Math.sin(j*2.46);
            const px=q.x+scale*path*q.dx-q.dz*spread/length;
            const pz=q.z+scale*path*q.dz+q.dx*spread/length;
            this.draw(px,pz,.94,.13,home?0x4dffbd:j%3?0xff9746:0xff4a1d,
              fade*Math.sin(Math.PI*f),2,angle,0,.45+.96*Math.sin(Math.PI*path)+.25*Math.cos(j));
          }
          this.draw(q.x,q.z,2.8,2.8*this.C,0x5cffbe,fade,12,0,t);
        }
        continue;
      }
      if (q.id && q.id !== 244 && q.id !== 144 && q.id !== 136 && q.id !== 145) {
        const spec = SKILLS[q.id];
        const hue = this.element(q.id);
        // The frost line's slow has its own 2.8-cell footprint in CombatSim.
        const radius = q.id === 234 ? 2.8 : spec.radius ?? 2;
        if (corridor(q.id)) this.corridorCast(q,hue);
        if (spec.action === 'bombard') this.bombard(q,hue,radius);
        else if (spec.action === 'heal_wave') this.sanctuary(q,hue,radius);
        else if (!corridor(q.id)) {
          if (spec.action === 'chain') this.chainCast(q,hue);
          else this.melee(q,hue,radius);
        }
        continue;
      }
      const tint=this.accent(q.id);
      if (q.id === 144 && q.caster && q.caster.hp > 0) {
        const strength = Math.min(1, t * 12, (1.1 - t) * 2.8);
        const u = q.caster.x, v = q.caster.z;
        this.draw(u,v,5.4,5.4*this.C,tint || 0x45bfff,.92*strength,12,0,.4);
        this.draw(u,v,4.76,4.76*this.C,tint || 0x70dfff,.83*strength,11,0,-t*.85);
        if (t < .7) {
          const wind = Math.atan2(-q.dz*this.C,q.dx) - 1.71 + t * 3.85;
          const flash = Math.sin(t * Math.PI/.7);
          this.draw(u,v,5.75,2.46,tint || 0x238aff,.78*flash,7,wind-.21,0,q.h);
          this.draw(u,v,5.48,2.21,tint || 0xb5faff,flash,7,wind,0,q.h);
        }
      }
      if (q.id === 244) {
        const e = Math.min(1, t*8, (1.46-t)*2.5);
        this.draw(x,z,6.82,6.82*this.C,tint || 0x48acff,.8*e,11,0,-t*.93);
      }
      if (tint) this.originCast(q.id,t,x,z,q.x,q.z,q.h,tint);
      if (tint && q.id !== 145 && q.id !== 136) continue;
      if(!q.id && t<.74){
        const r=1+t*9;
        this.draw(x,z,r,r*this.C,0xffc17a,(1-t/.74)*.95,1,0,t*7);
        this.draw(x,z,r*1.14,r*.55,0xf7ac51,(1-t/.74)*.38,4);
      }
      if (q.id === 244 || q.id === 144) {
        const rain = q.id === 244,
          radius = rain ? 3 : 1.48;
        const opacity = Math.min(1, t * 8, Math.max(0, ((rain ? 1.46 : 1.08) - t) * 2.2));
        if (rain) this.draw(x, z, 6.25, 6.25 * this.C, 0x96eaff, opacity * 0.8, 6, 0, t * 0.66);

        this.draw(x, z, radius * 2, radius * 1.66, 0x65e6ff, opacity * 0.3, 4);
        this.draw(x, z, radius * 2, radius * 1.64, 0x7dfaff, opacity * 0.63, 1, 0, t * 3);
        for (let i = 0; i < 18; i++) {
          const wave = rain ? Math.min(2, Math.floor(t / 0.46)) : 0;
          const a = i * 2.39 + wave * 1.17,
            r = radius * Math.sqrt((i + 0.5) / 18);
          const h = rain ? (t - 0.46 * wave - 0.006 * i) * 3.65 : (t - 0.025 * i) * 2.35;
          if (h < 0 || h > 1.42) continue;
          const k = Math.min(h, 1),
            fade = Math.min(k * 5, 1, (1.42 - h) * 2.3);
          const top = rain ? 4.7 * (1 - k * k) : Math.sin(Math.PI * k) * 1.35;
          const px = x + r * Math.cos(a) + (rain ? 0.92 * (1 - k * k) : 0);
          const pz = z + r * Math.sin(a);
          if (rain && k < 1) {
            this.draw(px+.24,pz,.19,2.32,0x65cdff,fade*.62,2,-.21,0,top+1.49);
          } else if (h > 1 && i%2 === 0) {
            this.draw(px,pz,.84,.76,0xc4fbff,fade,8,a,0,.19);
          }
          this.draw(px, pz, 0.36, 1.24, 0x47acff, fade, 2, rain ? -0.21 : -0.36 * Math.cos(a), 0, top + 0.42);
          this.draw(px, pz, 0.13, 0.93, 0xe5fcff, fade, 2, rain ? -0.21 : -0.36 * Math.cos(a), 0, top + 0.42);
        }
      } else if (q.id === 136 || q.id === 145) {
        const volley = q.id === 136,
          scale = Math.max(1, q.radius/(Math.hypot(q.dx,q.dz)||1)),
          dx = q.dx*scale, dz = q.dz*scale,
          h = q.dh - dz*this.C,
          angle = Math.atan2(h,dx);
        const length = Math.hypot(h,dx);
        const hue = tint || (volley ? 0xbe48ff : 0x83ff1c);
        if (volley) {
          this.chainCast(q,hue);
          if (t > .21) {
            const k = clamp((t-.21)/.87,0,1);
            const d = 1.32 + 4.39 * Math.sqrt(k);
            this.draw(x,z,d,d*this.C,hue,1-k,1,0,t*12);
            this.draw(x,z,d*.74,d*.74*this.C,hue,.8*(1-k),11,0,-t*2);
            if (!tint) this.draw(x,z,1.95,1.95,0xf996ff,Math.sin(Math.PI*k),10,0,0,q.h+q.dh+.26);
          }
          const k = clamp(t/.56,0,1);
          const tip = Math.min(1.18,t*4.35);
          const tail = Math.max(0,(k-.46)*2.1);
          const f = (tip+tail)*.5;
          const strength = Math.min(1,t*19,(1-k)*2.5);
          for (let i=0;i<8;i++) {
            const u=(i+.5)/8;
            const spread=(i%2 ? 1 : -1)*(.38+.57*k);
            this.draw(q.x+dx*u-Math.sin(angle)*spread,q.z+dz*u,.82,.21,hue,
              strength*.87,17,angle+spread*.74,0,q.h+q.dh*u+Math.cos(angle)*spread);
          }
          for (let j=-1;j<=1;j+=2) {
            const offset = j*.6*Math.sin(k*Math.PI);
            this.draw(q.x+dx*f-Math.sin(angle)*offset,q.z+dz*f,2.22,.35,hue,strength*.9,14,angle,k*9,
              q.h+q.dh*f+Math.cos(angle)*offset);
          }
        } else {
          this.melee(q,hue,SKILLS[145].radius!);
          const fade = Math.min(1,t*10,(1.1-t)*2.4);
          this.draw(x,z,4.26,4.26*this.C,hue,.86*fade,12,0,.16);
          if (t >= .82) continue;
          const power = Math.min(1,t*15,(.82-t)*4);
          const reach = length*Math.min(1,t*8);
          const ax = Math.cos(angle), ay = Math.sin(angle);
          const mid = reach*.5;
          this.draw(q.x+ax*mid,q.z,reach,.82,hue,power,13,angle,t*20,q.h+.14+ay*mid);
          this.draw(q.x+ax*reach,q.z,1.5,1.12,hue,power,8,angle,0,q.h+.14+ay*reach);
          for (let j=0;j<3;j++) {
            const step = (t*1.75-j*.094);
            if (step < 0 || step >= 1) continue;
            this.draw(q.x+dx*step,q.z+dz*step,2.9-j*.48,1.24,hue,power*(.88-.24*j),
              7,angle-1.57,0,q.h+q.dh*step);
          }
        }
      } else {
        for (let i = 0; i < 25; i++) {
          const a = i * 2.4,
            r = (1 + (i % 6) * 0.47) * t;
          const alt = 1.3 + t * (1 + (i % 7)) - 12 * t * t;
          if (alt < 0) continue;
          this.draw(
            x + r * Math.cos(a),
            z + r * Math.sin(a),
            0.24 + (i % 4) * 0.08,
            0.35,
            i % 3 === 0 ? 0xffac4e : 0x8d6d56,
            1 - t,
            2,
            a + 7 * t,
            0,
            alt,
          );
        }
      }
    }
  }
  // Reserve formation cues first, then seals, then spell debris. Even a
  // simultaneous volley can contribute at most one decal per pooled burst.
  private legendCrests(dt: number) {
    if (this.crestLife <= 0) return;
    this.crestLife -= dt;
    for (const q of this.bursts) {
      // spells() advances the shared clock after this pass.
      const age = q.age + dt;
      if (!q.seal || age >= .64) continue;
      if (this.floor.count >= this.floor.instanceMatrix.count) break;
      const quiet = q.quiet || !this.motion.matches;
      if (quiet && age > .26) continue;
      const spec = SKILLS[q.id];
      const x = q.centered ? q.x : q.x + q.dx;
      const z = q.centered ? q.z : q.z + q.dz;
      // The bright outer stroke coincides with the skill radius. A soft
      // afterglow fades in place without implying a second damage pulse.
      const d = (spec.radius ?? 2) * (2 / .915);
      const power = quiet ? .50 : Math.min(1, (.64 - age) / .46);
      const rotate = quiet ? 0 : .26 * Math.min(1, age / .22);
      this.draw(x, z, d, d*this.C, this.element(q.id), power * (d > 10 ? .62 : .87),
        q.seal, 0, q.bearing + rotate);
    }
  }
  // Persistent, gameplay-relevant marks always have priority over decorative sparks.
  // Only their motion is optional. A transformed actor must remain visible even on quiet devices.
  private battleMarks(a: Actor, now: number, t: number) {
    const active = this.motion.matches, phase = active ? t : 0;
    const h = height(a);
    if (a.morph > 0) {
      const hop = a.moving ? .059 * Math.abs(Math.sin(phase * 8)) : 0;
      const facing = a.right ? 1 : -1;
      const step = a.moving ? phase * 9 + .001 : .001;
      this.draw(a.x,a.z,1.82,.68,0x241326,.72,4);
      this.draw(a.x,a.z,2.09,1.84,0xffefdf,1,37,0,step*facing,h+hop);
      this.draw(a.x,a.z,2.05,2.05*this.C,0xb385ff,.92,5,0,1-a.morph/2.2);
    } else if (a.post) {
      const war = a.unit!.id === 154;
      const ink = war ? 0xff7433 : 0xffe397;
      const d = a.range * 2 / .89;
      const opacity = .38 + .09 * Math.cos(phase*3);
      this.draw(a.x,a.z,d,d*this.C,ink,opacity,1,0,phase*1.07);
      // Same radius as both preview and aura checks; never imply a stacking extension.
      for (let i=0; i<4; i++) {
        const theta = i*tau/4 + .18*phase;
        const x = a.x + a.range*Math.cos(theta), z = a.z + a.range*Math.sin(theta);
        this.draw(x,z,.55,.51,ink,.79,war?3:8,war?-theta-Math.PI/2:0,0,.07);
      }
    } else if (a.egg) {
      this.draw(a.x,a.z,2.09,2.09*this.C,0xffd369,.99,5,0,clamp(1-(a.hatchAt-now)/3,0,1));
      this.draw(a.x,a.z,1.52,1.73,0xff9441,.25+.12*Math.sin(phase*7),0,0,0,.63);
    } else if (a.summonName === '烈焰凤凰' && a.age < .88 && active) {
      const k = a.age/.88;
      this.draw(a.x,a.z,1.15+3.8*k,1.47,0xffac2a,.9*(1-k),1,0,7*k,h*k);
      this.draw(a.x,a.z,1.5,3.3,0xff9433,.65*(1-k),15,0,k*9,1.6);
    }
    if (a.guardUntil > now) {
      const left = (a.guardUntil-now)/2.5;
      this.draw(a.x,a.z,2.67,2.67*this.C,0xff532a,.98,5,0,left);
      this.draw(a.x,a.z,1.86,2.07,0xff672c,.9,1,0,phase*4,h+.17);
      this.draw(a.x,a.z,.84,.75,0xffd557,.98,38,.24*Math.sin(phase*5),0,h+1.02);
    }
    if (a.drainUntil > now)
      this.draw(a.x+.64,a.z,.4,.62,0xff3967,1,40,0,0,h+.34+.09*Math.sin(phase*5));
    const peer = a.linked;
    if (peer && a.linkUntil > now && peer.hp > 0 && peer.linked === a) {
      this.draw(a.x,a.z,1.37,1.37*this.C,0xff2967,.83,1,0,phase*3);
      if (a.x < peer.x || (a.x === peer.x && a.z < peer.z)) {
        const dx = peer.x-a.x, dz = peer.z-a.z, dh = height(peer)-h;
        const rise = dh-dz*this.C;
        this.draw(a.x+.5*dx,a.z+.5*dz,Math.hypot(dx,rise),.63,0xff3170,.98,41,
          Math.atan2(rise,dx),phase*9,h+.5*dh);
        const k = active ? (phase*1.5)%1 : .5;
        this.draw(a.x+dx*k,a.z+dz*k,.56,.56,0xffeade,.88,8,0,0,h+k*dh);
      }
    }
    if (a.recalled && a.age < 1.15) {
      const k = a.age/1.15;
      this.draw(a.x,a.z,.81,1.35,0xffed9e,1-k,8,0,0,h+.92+(active?k*.69:0));
      if (active) {
        this.draw(a.x,a.z,2.15,4.2,0xffdb81,.62*(1-k),15,0,k*8,2.03);
        this.draw(a.x,a.z,2.13,2.13*this.C,0xffdf72,.85*(1-k),11,0,-k*.8);
      }
    }
  }
  render(s: CombatSim, t: number, dt: number) {
    this.floor.count = this.mesh.count = 0;
    this.lights.clear();
    // Only the previous frame's shielded actors are retained. A hit that
    // empties a ward emits once, even on a tower or a departing actor.
    for (let i=0; i<this.wardCount; i++) {
      const a=this.wards[i]!;
      if (a.shield<=0 && a.flash>0) this.impact(a.x,a.z,height(a),Element.Star,true);
      this.wards[i]=undefined;
    }
    this.wardCount=0;
    for (let i=0; i<s.towers.length; i++) {
      const a=s.towers[i];
      if (a.shield>0) this.wards[this.wardCount++]=a;
    }
    for (const b of s.banners) {
      if (b.until <= s.elapsed) continue;
      const foe = b === s.banners[1];
      for (let j = 0; j < 3; j++) {
        const progress = (t * 1.16 + j / 3) % 1;
        this.draw(
          b.lane * BRIDGE_X,
          (foe ? 1 : -1) * (progress - 0.5) * BANK * 2.6,
          1.94,
          0.77,
          foe ? 0xff9157 : 0x7cffe4,
          0.93 * Math.sin(progress * Math.PI),
          3,
          foe ? Math.PI : 0,
        );
      }
    }
    for (const r of this.rings)
      if (r.age < 0.48) {
        r.age += dt;
        const k = r.age / 0.48,
          d = r.r * 2 * (1 - (1 - k) ** 3);
        this.draw(r.x, r.z, d, d * 0.66, r.ink, 0.94 * (1 - k), 1, 0, k * 7);
      }
    for (const a of s.units) {
      if (a.shield>0 && this.wardCount<this.wards.length) this.wards[this.wardCount++]=a;
      if (this.motion.matches && a.unit && a.hp>0) {
        if (a.demonTime>0) this.point(a.x,a.z,1.4,4.4,0x8cff25,1.12*Math.min(1,a.demonTime*3));
        if (a.fixed) this.point(a.x,a.z,.93,3.7,a.egg?0xff8e24:this.element(a.unit.id),.89);
        if (a.arrowGuard && !a.summonName && a.age>=.26 && a.age<1.04)
          this.point(a.x,a.z,1.12,4.8,0xffb728,1.88*(1.04-a.age),1.3);
        else if (a.age<.8 && a.unit.rarity>=4)
          this.point(a.x,a.z,.85,3.55,this.element(a.unit.id),1.19*(.8-a.age));
      }
      if (a.morph || a.fixed || a.recalled || a.linked || a.drainUntil > s.elapsed ||
          a.guardUntil > s.elapsed || a.summonName === '烈焰凤凰') this.battleMarks(a, s.elapsed, t);
      if (a.bondActive || a.bondFull) {
        const phase = this.motion.matches ? t : 0;
        this.draw(a.x,a.z,1.95,1.95*this.C,0xffcd58,a.bondActive ? .74 : .34,16,0,.55*phase);
        if (a.bondActive) this.draw(a.x,a.z,1.52,1.52*this.C,0x55efbc,.75,1,0,-2.25*phase);
      }
      // Keep the last overlay slots free even when many signatures overlap.
      if (a.silence > 0 || a.stun > 0) this.frontLimit--;
      if (a.charging && a.hp > 0 && a.unit && a.windup > 0) this.gathering(a);
      else this.charging.delete(a);
    }
    this.projectiles(dt);
    this.legendCrests(dt);
    this.spells(dt);
    if (this.motion.matches) {
      for (const p of this.sparks) {
        if (p.id && p.age < .86) {
          p.age += dt;
          this.contact(p);
          continue;
        }
        if (p.age > 0.19) continue;
        p.age += dt;
        const progress = p.age / 0.19;
        if(progress<.65)this.draw(p.x,p.z,.62,.92,0xffe7ae,.8-progress,8,p.x,0,p.h);
        for (let i = 0; i < 4; i++) {
          const angle = i * 1.571 + p.z;
          this.draw(
            p.x + Math.cos(angle) * 0.64 * progress,
            p.z,
            0.43,
            0.088,
            p.color,
            1 - progress,
            2,
            angle,
            0,
            p.h + Math.sin(angle) * 0.64 * progress,
          );
        }
      }
      for (const a of s.units) {
        if (a.tempest > 0) {
          const k = Math.min(1, a.tempest * 3);
          this.draw(a.x, a.z, 5.6, 5.6 * this.C, 0x42dfff, k * 0.76, 6, 0, -t * 0.75);
          const d = (1 - a.frostTick * 2) * 5.45;
          this.draw(a.x, a.z, d, d * this.C, 0x88faff, k * a.frostTick, 1, 0, t * 6);
          for (let j = 0; j < 9; j++) {
            const angle = t * 2 + (j * tau) / 9;
            this.draw(
              a.x + 2.35 * Math.cos(angle),
              a.z + 2.35 * Math.sin(angle),
              0.17,
              0.86,
              0x91eaff,
              k,
              2,
              0.48,
              0,
              0.48 + 0.27 * Math.sin(3 * t + 2 * j),
            );
          }
        }
        if (a.demonTime > 0) {
          const k = Math.min(1, a.demonTime * 4),
            beat = Math.sin(t * 6);
          this.draw(a.x, a.z, 4.9, 2.16 + beat * 0.3, 0x8bff49, k * 0.88, 9, 0, 0, 1.95 + 0.18 * beat);
          this.draw(a.x, a.z, 3.72, 1.94, 0x97ff47, k * 0.88, 1, 0, t * 7);
          for (let dir = -1; dir <= 1; dir += 2)
            this.draw(a.x + dir * 1.25, a.z, 1.86, 0.78, 0xc4ff60, k * 0.88, 7, dir * (1.02 + beat * 0.4), 0, 1.21);
        }
        if (a.summonName && a.age < 0.95) {
          const k = a.age / 0.95,
            water = a.summonName === '水元素';
          if (water || a.summonName === '亡灵军团' || a.summonName === '冰霜死灵') {
            const color = water ? 0x68eaff : a.summonName === '冰霜死灵' ? 0x86cfff : 0xe168ff;
            for (let i = 0; i < 3; i++) {
              const m = (k + i / 3) % 1;
              this.draw(
                a.x,
                a.z,
                (water ? 2.67 : 1.83) * (1 - 0.34 * m),
                0.56,
                color,
                Math.min(1, (1 - k) * 3) * Math.sin(m * 3.14),
                1,
                0,
                8 * m,
                1.76 * m,
              );
            }
          }
        }
        if (a.arrowGuard && !a.summonName && a.age >= .26 && a.age < 1.04) {
          const k = (a.age - .26) / .78, fade = 1 - k;
          const d = 1 + 3.72 * (1 - fade * fade);
          this.draw(a.x, a.z, d, d*this.C, 0xffb72d, fade, 1, 0, k*9);
          this.draw(a.x, a.z, d*.83, d*this.C*.83, 0xffefaf, fade, 11, 0, -k);
          this.draw(a.x, a.z, 1.34, 3.8, 0xffc444, fade*fade, 15, 0, k*13, 1.88);
        }
        if (a.age < 0.8) {
          const major = a.unit!.rarity >= 4,
            radius = major ? 3.38 : 2;
          const id = a.unit!.id;
          const accent=this.accent(id);
          if(major && this.motion.matches) this.draw(a.x,a.z,radius,radius*this.C,accent||0xffcd71,
            .62*Math.sin(a.age/.8*Math.PI),11,0,a.age*2);
          const color = accent?accent:
            id === 244 || id === 144
              ? 0x72dbff
              : id === 145
                ? 0x8cfe56
                : id === 136
                  ? 0xda86ff
                  : major
                    ? a.unit!.faction === 'horde'
                      ? 0xff9753
                      : 0xffdc76
                    : a.side
                      ? 0xff8956
                      : 0x8bf4ff;
          this.draw(a.x, a.z, radius * 0.87, radius * 0.55, color, Math.min(1, (0.8 - a.age) * 6), 5, 0, a.age / 0.8);
          this.draw(a.x, a.z, radius, radius * 0.51, color, (1 - a.age / 0.8) * 0.96, 1, 0, t * 8);
          if (major)
            for (let j = 0; j < 10; j++) {
              const angle = (j * tau) / 10 + a.age * 0.73;
              this.draw(
                a.x + Math.cos(angle) * 1.28,
                a.z + Math.sin(angle) * 0.68,
                0.16,
                0.52,
                color,
                0.92 - a.age,
                2,
                0,
                0,
                1.8 * a.age,
              );
            }
        }
        if (a.moving && !airbornePose(a)) {
          const k = (a.stride * 0.5) % 1;
          const bridge = Math.abs(a.z) < BANK + 0.1;
          if (bridge) {
            const foot = Math.floor(a.stride * 0.5);
            if (this.footprints.get(a) !== foot) {
              this.footprints.set(a, foot);
              const bank = Math.sign(a.x) * BRIDGE_X;
              const edge = bank + (foot % 2 ? 1.53 : -1.53);
              const tint = s.arena.mode === 1 ? 0xff6a22 : s.arena.mode === 2 ? 0x99aaff : 0x93edff;
              this.light.ripple(edge, a.z, tint, a.unit!.roleClass === 'tank' ? 0.68 : 0.42);
            }
          }
          this.draw(
            a.x - a.vx * 0.23 * k,
            a.z - a.vz * 0.23 * k,
            0.49 + k * 0.56,
            0.23 + k * 0.33,
            bridge ? 0xb8deff : 0xe3c699,
            (1 - k) * 0.58,
            4,
          );
        }
      }
      if (s.sigils)
        for (const tower of s.towers)
          if (tower.hp > 0 && tower.sealedUntil > s.elapsed) {
            this.draw(tower.x, tower.z, 3.32, 1.69, 0xd8aeff, 0.98, 1, 0, t * 6);
            this.draw(tower.x, tower.z, 0.97, 0.97, 0xedaaff, 0.92, 10, 0, 0, 1.48);
          }
      for (const a of s.towers)
        if (a.hp > 0 && a.hp < a.maxHp * 0.5) {
          for (let i = 0; i < (a.hp < a.maxHp * 0.25 ? 8 : 4); i++) {
            const k = (t * 0.54 + i * 0.237) % 1;
            this.draw(
              a.x + 0.65 * k + 0.17 * Math.sin(t * 3 + i),
              a.z,
              1 + k,
              1.2 + k,
              0x232431,
              0.63 * (1 - k),
              4,
              0,
              0,
              1.9 + k * 1.88,
            );
          }
        }
    }
    this.fragments(dt);
    this.frontLimit = capacity;
    // Status markers stay readable with particle motion disabled.
    for (const a of s.units)
      if (a.silence > 0 || a.stun > 0) {
        const silenced = a.silence > 0;
        this.draw(
          a.x,
          a.z,
          0.78,
          0.78,
          silenced ? 0xf2bbff : 0x7cdeff,
          0.97,
          silenced ? 10 : 6,
          0,
          0,
          height(a) + 1.59,
        );
      }
    this.floor.visible = !!this.floor.count;
    if (this.floor.visible) {
      this.floorShapes.needsUpdate = true;
      this.floor.instanceMatrix.needsUpdate = true;
      this.floor.instanceColor!.needsUpdate = true;
    }
    this.mesh.visible = !!this.mesh.count;
    if (this.mesh.count) {
      this.props.needsUpdate = true;
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }
  dispose() {
    this.resetStage();
    this.floor.geometry.dispose();
    this.floor.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
