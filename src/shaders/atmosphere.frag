uniform vec3 sunlight;
uniform vec3 airTint;
uniform float density;
varying vec3 worldPoint;

vec2 sphere(vec3 eye,vec3 ray,float radius){
  float b=dot(eye,ray);
  float d=b*b-dot(eye,eye)+radius*radius;
  if(d<0.) return vec2(1e6,-1e6);
  float s=sqrt(d);
  return vec2(-b-s,-b+s);
}
void main(){
  vec3 eye=cameraPosition;
  vec3 ray=normalize(worldPoint-eye);
  vec2 outer=sphere(eye,ray,1.16);
  vec2 ground=sphere(eye,ray,1.006);
  float start=max(0.,outer.x);
  float end=outer.y;
  if(ground.x>0. && ground.x<end) end=ground.x;
  float stepSize=max(0.,end-start)/9.;
  float optical=0., warm=0.;
  float mu=dot(ray,sunlight);
  for(int i=0;i<9;i++){
    vec3 spot=eye+(start+(float(i)+.5)*stepSize)*ray;
    float height=max(0.,length(spot)-1.);
    float sun=dot(normalize(spot),sunlight);
    float lit=smoothstep(-.22,.095,sun);
    float amount=exp(-height*32.)*stepSize;
    optical+=amount*lit;
    warm+=amount*exp(-20.*abs(sun));
  }
  float rayleigh=.72*(1.+mu*mu);
  float mie=pow(max(mu,0.),10.)*.24;
  float halo=1.-exp(-density*optical*(2.45*rayleigh+mie));
  float orange=1.-exp(-density*warm*.32);
  vec3 tint=mix(airTint,vec3(1.,.47,.19),clamp(orange*1.1,0.,.22));
  gl_FragColor=vec4(tint,clamp(halo*.83+orange*.18,0.,.82));
}
