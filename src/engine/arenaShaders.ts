export const boardVertex = /* glsl */ `
varying vec2 vUv;
void main(){
  vUv=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

export const boardFragment = /* glsl */ `
uniform sampler2D uBoardTex;
uniform float uTime, uBiomeMode, uCalibrate, uReady;
uniform vec4 uLightPos[4];
uniform vec3 uLightColor[4];
varying vec2 vUv;
float band(float v,float a,float b,float feather){
  return smoothstep(a-feather,a,v)*(1.-smoothstep(b,b+feather,v));
}
vec3 sampleBoard(vec2 p){
  return texture2D(uBoardTex,p).rgb;
}
float pool(vec2 d){
  float falloff=max(0.,1.-dot(d,d));
  return falloff*falloff*falloff;
}
void main(){
  vec2 p=vUv;
  float t=uTime;
  float bridges=band(p.x,.212,.352,.009)+band(p.x,.648,.788,.009);
  float riverMask=band(p.y,.458,.542,.006)*(1.-bridges);
  // Arena 1 (both factions) and Blackrock have princess pads at 25/75 and keeps at 16/84.
  // Align just those pads. UVs inside the entire bridge strip remain unchanged.
  float y=abs(p.y-.5);
  float pad=.020*band(y,.26,.28,.122);
  float keep=.011*band(y,.34,.36,.105);
  p.y-=sign(p.y-.5)*uCalibrate*mix(keep,pad,smoothstep(.06,.17,abs(p.x-.5)));
  vec3 color=sampleBoard(p);
  if(riverMask>0.){
    vec2 flow=vec2(p.x-.035*t,p.y);
    float a=sin(dot(flow,vec2(94.,210.))+.6*sin(48.*p.x+t));
    float b=cos(dot(flow,vec2(-46.,347.))+t*1.9);
    float c=sin(158.*p.x-3.1*t+2.*b);
    vec2 n=vec2(a+.55*c,b+.62*a);
    if(uBiomeMode<.5){
      vec3 water=sampleBoard(p+.0025*n*riverMask);
      vec3 normal=normalize(vec3(n*.39,1.));
      float sun=pow(max(dot(normal,normalize(vec3(.41,.39,1.))),0.),16.);
      float caustic=pow(max(0.,1.-abs(a+b*.64+c*.24)),6.);
      float pier=min(abs(abs(p.x-.28)-.070),abs(abs(p.x-.72)-.070));
      float edge=1.-smoothstep(.001,.016,min(pier,.048-y));
      float foam=edge*smoothstep(.04,.9,.55*c+.55*a+.45*b);
      water+=vec3(.49,.81,1.)*(.18*sun+.13*caustic+.43*foam);
      color=mix(color,water,riverMask);
    }else if(uBiomeMode<1.5){
      vec2 visc=vec2(sin(42.*p.y+t+3.*sin(p.x*29.-t)),cos(p.x*44.-t+.4*b));
      vec3 lava=sampleBoard(p+riverMask*(.004*visc+.0013*n));
      float pulse=.5+.24*sin(t*2.+22.*p.x+visc.x)+.16*a+.1*c;
      float veins=smoothstep(.12,.72,lava.r+.4*lava.g);
      lava*=1.+.55*veins*pulse;
      lava+=veins*pulse*vec3(.25,.064,.002);
      color=mix(color,lava,riverMask);
    }else{
      float arc=sin(156.*p.y+2.*sin(14.*p.x+t)+.9*t);
      vec3 ice=sampleBoard(p+.0014*n*riverMask);
      float glint=pow(max(0.,a*b),12.);
      float mist=pow(.5+.5*cos(185.*p.y+sin(15.*p.x-.74*t)+.55*t),4.);
      ice+=mix(vec3(.12,.03,.25),vec3(.01,.3,.39),.5+.5*c)*(.5+.5*arc)
          +vec3(.57,.91,1.)*(glint+.14*mist);
      color=mix(color,ice,riverMask);
    }
  }
  if(uReady<.5)color=mix(vec3(.084,.11,.085),vec3(.01,.18,.29),riverMask);
  vec2 corner=abs(p-.5)-vec2(.362,.43);
  float phase=t*6.1+step(.5,p.x)*2.1+step(.5,p.y)*4.3;
  float flame=.78+.12*sin(phase)+.065*sin(phase*2.41)+.035*sin(phase*4.8);
  vec3 torch=uBiomeMode>1.5||(uBiomeMode>.5&&p.y>.5)?vec3(.03,.32,.73):vec3(.7,.22,.03);
  color+=torch*flame*pool(corner*vec2(7.,10.5));
  for(int i=0;i<4;i++){
    vec4 light=uLightPos[i];
    color+=uLightColor[i]*light.w*pool((p-light.xy)*vec2(1.,1.5)*light.z);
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
