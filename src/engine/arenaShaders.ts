export const boardVertex = /* glsl */ `
varying vec2 vUv;
void main(){
  vUv=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

export const boardFragment = /* glsl */ `
uniform sampler2D uBoardTex;
uniform float uTime, uBiomeMode, uCalibrate, uReady, uPressure;
uniform vec4 uLightPos[4];
uniform vec4 uWake[8];
uniform vec3 uWakeTint[8];
uniform vec3 uLightColor[4];
varying vec2 vUv;
float band(float v,float a,float b,float feather){
  return smoothstep(a-feather,a,v)*(1.-smoothstep(b,b+feather,v));
}
vec3 sampleBoard(vec2 p){
  return texture2D(uBoardTex,p).rgb;
}
// Two staggered streams carry the painted texture downstream. At each phase
// wrap that sample has zero weight. Sampling stays inside each span of water.
vec3 advect(vec2 p, vec2 drift, vec2 bounds, float speed, float clock){
  float phase=fract(clock+drift.y*.45);
  vec2 p0=p, p1=p;
  p0.x=clamp(p.x-(phase-.5)*speed,bounds.x,bounds.y);
  p1.x=clamp(p.x-(fract(phase+.5)-.5)*speed,bounds.x,bounds.y);
  return mix(sampleBoard(p0),sampleBoard(p1),abs(1.-2.*phase));
}
float pool(vec2 d){
  float falloff=max(0.,1.-dot(d,d));
  return falloff*falloff*falloff;
}
void main(){
  vec2 p=vUv;
  float t=uTime;
  float bridges=band(p.x,.204,.359,.006)+band(p.x,.641,.796,.006);
  float riverMask=band(p.y,.462,.538,.008)*(1.-bridges);
  // Arena 1 (both factions) and Blackrock have princess pads at 25/75 and keeps at 16/84.
  // Align just those pads. UVs inside the entire bridge strip remain unchanged.
  float y=abs(p.y-.5);
  float pad=.020*band(y,.26,.28,.122);
  float keep=.011*band(y,.34,.36,.105);
  p.y-=sign(p.y-.5)*uCalibrate*mix(keep,pad,smoothstep(.06,.17,abs(p.x-.5)));
  vec3 color=sampleBoard(p);
  float spray=0.;
  if(riverMask>0.){
    vec2 bounds=p.x<.28?vec2(.004,.198):p.x>.72?vec2(.802,.996):vec2(.364,.636);
    float bank=smoothstep(.019,.049,y);
    float pier=max(0.,min(p.x-bounds.x,bounds.y-p.x));
    float speed=(1.-bank*.72)*smoothstep(.0,.048,pier);
    float eddy=sin(y*70.+p.x*28.-t*3.)*exp(-pier*37.);
    float along=p.x-t*.075+.011*sin(p.y*97.+t*1.6)+.008*eddy;
    vec2 flow=vec2(along,p.y+.004*sin(along*56.+p.y*30.)+.007*eddy);
    vec2 offset=vec2(0.);
    vec3 sheen=vec3(0.);
    for(int i=0;i<8;i++){
      vec4 wake=uWake[i];
      if(wake.w<=0.)continue;
      vec2 d=(p-wake.xy)*vec2(1.,1.5);
      float age=wake.z;
      d.x-=age*(uBiomeMode<.5?.031:.008);
      float L=length(d);
      if(i>=4){
        // Two travelling fronts. The gradient refracts the underlying current.
        float power=wake.w-1.;
        // Linear shallow-water wave speed c=sqrt(g*h). Convert seconds
        // and world units to board UV. Dissipation is higher in lava.
        float depth=uBiomeMode<.5?.92:uBiomeMode<1.5?.45:.71;
        float travel=sqrt(9.81*depth)/(.72*19.09);
        float radius=.008+travel*age*(1.14-.25*age);
        float width=.006+.008*age;
        vec2 q=(vec2(L-radius)+vec2(0.,.024+.02*age))/width;
        vec2 crests=exp(-q*q);
        float fall=(1.-age)*(1.-age*.55);
        // Image source across the closest bank gives the returning wave.
        float edgeY=sign(wake.y-.5)*.078-(wake.y-.5);
        vec2 reflected=vec2(d.x,(p.y-.5-edgeY)*1.5);
        float echo=(length(reflected)-radius)/width;
        float bounce=.32*exp(-echo*echo);
        float ridge=(dot(crests,vec2(1.,.64))+bounce)*fall;
        vec2 normal=d/max(L,.001);
        offset+=normal*(.016+.005*power)*dot(q*crests,vec2(1.,.76))*fall;
        offset+=.019*reflected/max(.001,length(reflected))*echo*bounce*fall;
        float jet=exp(-pier*54.-L*6.)*fall;
        float lace=.52+.48*sin(dot(flow,vec2(232.,445.))+2.7*eddy+age*25.);
        float froth=(jet+ridge*.57)*smoothstep(.17,.87,lace);
        vec3 foam=uBiomeMode>.5&&uBiomeMode<1.5?vec3(1.,.33,.042):vec3(.78,.98,1.);
        vec3 tint=mix(uWakeTint[i],vec3(1.,.58,.12),step(2.5,wake.w)*.72);
        sheen+=foam*froth*.69+tint*ridge*(.27+.17*power);
        spray+=jet+ridge*.68;
        continue;
      }
      float wave=L-.012-.133*age;
      float pulse=exp(-abs(wave)*70.)*wake.w*(1.-age);
      offset+=.008*pulse*d/max(.001,L)*sin(215.*wave);
      sheen+=uWakeTint[i]*pulse*(.25+.75*pow(.5+.5*cos(wave*264.),4.));
    }
    float a=sin(dot(flow,vec2(94.,210.))+.6*sin(48.*p.x+t));
    float b=cos(dot(flow,vec2(-46.,347.))+t*1.9);
    float c=sin(158.*p.x-3.1*t+2.*b);
    vec2 n=vec2(a+.55*c,b+.62*a);
    if(uBiomeMode<.5){
      vec2 st=p+riverMask*(vec2(.004,.0024)*n+offset);
      st.y=clamp(st.y,.456,.544);
      vec3 water=advect(st,flow,bounds,.088*speed,t*.83);
      float wake=exp(-max(0.,p.x-bounds.x)*23.)*smoothstep(.0,.018,p.x-bounds.x);
      float filaments=sin(556.*flow.y+2.2*a+.83*b+3.4*eddy);
      float lace=smoothstep(.67,.99,filaments)*smoothstep(.05,.94,sin(74.*flow.x+.92*b+flow.y*42.));
      vec3 normal=normalize(vec3(n*.39,1.));
      float sun=pow(max(dot(normal,normalize(vec3(.41,.39,1.))),0.),16.);
      float caustic=pow(max(0.,1.-abs(a+b*.64+c*.24)),6.);
      float edge=1.-smoothstep(.001,.021,min(pier,.048-y));
      float foam=edge*smoothstep(.04,.9,.55*c+.55*a+.45*b);
      water+=vec3(.49,.81,1.)*(.18*sun+.13*caustic+.43*foam);
      water+=vec3(.44,.86,1.)*lace*(.18+.47*wake+.26*edge);
      color=mix(color,water,riverMask);
    }else if(uBiomeMode<1.5){
      vec2 visc=vec2(sin(42.*p.y+t+3.*sin(p.x*29.-t)),cos(p.x*44.-t+.4*b));
      vec3 lava=advect(p+riverMask*(.0028*visc+.0013*n+.67*offset),flow,bounds,.058*speed,t*.44);
      float pulse=.5+.24*sin(t*2.+22.*p.x+visc.x)+.16*a+.1*c;
      float veins=smoothstep(.12,.72,lava.r+.4*lava.g);
      lava*=1.+.55*veins*pulse;
      lava+=veins*pulse*vec3(.25,.064,.002);
      color=mix(color,lava,riverMask);
    }else{
      float arc=sin(156.*p.y+2.*sin(14.*p.x+t)+.9*t);
      vec3 ice=advect(p+(.0014*n+.36*offset)*riverMask,flow,bounds,.024*speed,t*.63);
      float glint=pow(max(0.,a*b),12.);
      float mist=pow(.5+.5*cos(185.*p.y+sin(15.*p.x-.74*t)+.55*t),4.);
      ice+=mix(vec3(.12,.03,.25),vec3(.01,.3,.39),.5+.5*c)*(.5+.5*arc)
          +vec3(.57,.91,1.)*(glint+.14*mist);
      color=mix(color,ice,riverMask);
    }
    color+=sheen*riverMask;
  }
  if(uReady<.5)color=mix(vec3(.084,.11,.085),vec3(.01,.18,.29),riverMask);
  vec2 corner=abs(p-.5)-vec2(.362,.43);
  float phase=t*6.1+step(.5,p.x)*2.1+step(.5,p.y)*4.3;
  float flame=.78+.12*sin(phase)+.065*sin(phase*2.41)+.035*sin(phase*4.8);
  vec3 torch=uBiomeMode>1.5||(uBiomeMode>.5&&p.y>.5)?vec3(.03,.32,.73):vec3(.7,.22,.03);
  color+=torch*flame*(1.+.42*uPressure)*pool(corner*vec2(7.,10.5));
  float edgeGlow=smoothstep(.396,.515,max(abs(p.x-.5),abs(p.y-.5)));
  vec3 battleTint=mix(vec3(.37,.032,.69),vec3(.77,.044,.003),smoothstep(1.,2.,uPressure));
  color+=battleTint*edgeGlow*min(1.,uPressure)*(.38+.14*sin(t*2.1));
  vec3 illumination=vec3(0.);
  for(int i=0;i<4;i++){
    vec4 light=uLightPos[i];
    vec2 delta=(p-light.xy)*vec2(1.,1.5)*light.z;
    vec3 radiance=uLightColor[i]*light.w;
    color+=radiance*pool(delta);
    if(y<.077)illumination+=radiance*pool(delta*.58);
  }
  // Integrate three slices of advected valley mist along the oblique sight line.
  // The board stays opaque. No extra pass, depth buffer or texture fetch.
  if(y<.077 && uReady>.5){
    float trans=1.;
    vec3 haze=uBiomeMode<.5?vec3(.23,.62,.79):uBiomeMode<1.5?vec3(.83,.25,.055):vec3(.5,.67,1.);
    vec3 glow=haze+illumination*2.3+battleTint*uPressure*.26;
    vec3 scatter=vec3(0.);
    for(int j=0;j<3;j++){
      float h=float(j)*.5;
      vec2 r=p+vec2(h*.007-t*(.017+.009*h),-h*.012);
      float fold=sin(36.*r.x+121.*r.y+t*.43+h);
      float density=smoothstep(-.7,1.65,fold+cos(r.x*79.-r.y*108.+fold*1.65+2.*h));
      float depth=(1.-smoothstep(.013,.065,abs(r.y-.5)))*(1.-h*.49);
      float alpha=depth*(.013+.055*density+.085*min(1.,spray))*(1.-.43*bridges);
      scatter+=trans*alpha*glow;
      trans*=1.-alpha;
    }
    color=color*trans+scatter;
  }
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}`;

export const motesVertex = /* glsl */ `
uniform float uTime,uIndex,uScale;
varying float vAlpha,vCrystal;
varying vec3 vColor;
void main(){
  float seed=position.z;
  float life=fract(position.y+uTime*(.062+.063*seed));
  float t=uTime+seed*71.;
  float x=position.x+.022*sin(t*1.1+3.*life);
  float z=1.-life;
  float glow=.7+.3*cos(t*2.);
  vCrystal=0.;
  if(uIndex<3.5){
    if(uIndex<.5)vColor=vec3(1.,.74,.20);
    else if(uIndex<1.5)vColor=mix(vec3(.19,1.,.41),vec3(1.,.82,.17),seed);
    else if(uIndex<2.5)vColor=mix(vec3(.44,.27,1.),vec3(.69,.94,1.),seed);
    else {vColor=mix(vec3(1.,.1,.05),vec3(1.,.83,.18),seed);x+=life*.08;}
    if(seed<.29&&uIndex<1.5){
      z=.55-life*.12;x+=life*.045;vColor=vec3(.62,.92,1.);
    }
    if(uIndex>1.5&&seed<.24)vCrystal=1.;
  }else if(uIndex<4.5){
    vColor=mix(vec3(1.,.068,.006),vec3(1.,.78,.08),seed);
    z=.95-life*.96;x+=.04*sin(t*.86)+life*.06;
  }else{
    vColor=vec3(.67,.92,1.);z=life;
    x+=life*.36+.04*sin(t*1.3);vCrystal=step(.46,seed);
  }
  vAlpha=sin(life*3.14159)*glow;
  vec3 pos=vec3((fract(x)-.5)*19.091,.22+seed*.76,(z-.5)*32.);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
  gl_PointSize=max(1.,uScale*(3.+5.*seed)*glow);
}`;
export const motesFragment = /* glsl */ `
varying float vAlpha,vCrystal;
varying vec3 vColor;
void main(){
  vec2 p=abs(gl_PointCoord*2.-1.);
  float core=max(0.,1.-dot(p,p));
  float star=pow(max(0.,1.-min(p.x,p.y)),8.)*core;
  gl_FragColor=vec4(vColor,vAlpha*(core*core+vCrystal*star));
  #include <colorspace_fragment>
}`;
