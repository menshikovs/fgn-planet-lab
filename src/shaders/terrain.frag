uniform vec3 sunlight;
uniform vec3 airTint;
uniform float sea;
uniform int mode;
varying vec3 worldPoint, worldNormal, axisPoint, clouds, colorData;
varying vec4 field;
varying vec2 detail;

vec3 viridis(float x){
  x=clamp(x,0.,1.);
  vec3 a=vec3(.267,.005,.329), b=vec3(.230,.322,.546), c=vec3(.128,.567,.551),
       d=vec3(.369,.789,.383), e=vec3(.993,.906,.144);
  if(x < .25) return mix(a,b,x*4.);
  if(x < .50) return mix(b,c,(x-.25)*4.);
  if(x < .75) return mix(c,d,(x-.50)*4.);
  return mix(d,e,(x-.75)*4.);
}
vec3 geology(float x){
  vec3 deep=vec3(.025,.081,.19), water=vec3(.13,.41,.58), land=vec3(.45,.59,.37);
  if(x<0.) return mix(deep,water,smoothstep(-.65,0.,x));
  return mix(land,vec3(.97,.87,.71),smoothstep(0.,.9,x));
}
vec3 heat(float x){
  return x < .5 ? mix(vec3(.08,.27,.68),vec3(.91,.91,.84),x*2.)
                : mix(vec3(.91,.91,.84),vec3(.79,.18,.12),(x-.5)*2.);
}
void main(){
  vec3 n=normalize(worldNormal);
  vec3 radial=normalize(worldPoint);
  vec3 viewDir=normalize(cameraPosition-worldPoint);
  float daylight=smoothstep(-.105,.075,dot(radial,sunlight));
  float unlit=dot(n,sunlight);
  float slope=1.-clamp(dot(n,radial),0.,1.);
  float light=max(0.,unlit);
  float dusk=exp(-19.*abs(dot(radial,sunlight)));
  vec3 base=pow(max(colorData,vec3(.001)),vec3(2.15));
  
  
  float ridge=smoothstep(.022,.25,slope)*smoothstep(.2,.8,field.x);
  base=mix(base,vec3(.134,.097,.077),ridge*.50);
  base*=.89+.19*smoothstep(-.21,.24,detail.y);
  float occlusion=1.-.24*clamp(clouds.r+clouds.g*.50,0.,1.);
  vec3 day=(vec3(1.,.92,.80)*(.15*daylight+.96*light))*occlusion;
  vec3 ambient=vec3(.034,.052,.074)+daylight*(vec3(.11,.14,.16)+airTint*.035);
  vec3 rim=airTint*.16*pow(1.-clamp(dot(radial,viewDir),0.,1.),4.)*daylight;
  vec3 radiance=base*(ambient+day)+rim*.23+vec3(.15,.040,.012)*dusk*base;
  vec3 result=pow(1.-exp(-1.37*radiance),vec3(1./2.2));
  if(mode==1) result=geology(field.x-sea);
  if(mode==2) result=heat(field.y);
  if(mode==3) result=viridis(field.z);
  if(mode==4) result=mix(colorData,vec3(.051,.17,.28),1.-step(sea,field.x));
  if(mode==5) result=mix(vec3(.017,.041,.070),vec3(.90,.95,1.),clamp(dot(clouds,vec3(.60,.34,.19)),0.,1.));
  if(mode==6) result=heat(.5+.85*field.w);
  if(mode==7) result=vec3(.28,.65,.82)*(.55+.45*daylight);
  if(mode==8) result=.5+.5*n;
  if(mode==9) result=viridis(field.w*field.w*6.);
  gl_FragColor=vec4(clamp(result,0.,1.),1.);
}
