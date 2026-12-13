uniform vec3 sunlight;
uniform float layer;
uniform float opacity;
varying vec3 worldPoint, clouds;
void main(){
  float density=layer<.5?clouds.r:(layer<1.5?clouds.g:clouds.b);
  vec3 n=normalize(worldPoint);
  vec3 viewDir=normalize(cameraPosition-worldPoint);
  float facing=clamp(dot(n,viewDir),0.,1.);
  float slant=.58+.60*smoothstep(0.,.55,facing);
  float alpha=1.-exp(-density*opacity*slant);
  if(alpha<.012) discard;
  float sun=dot(n,sunlight);
  float day=smoothstep(-.15,.15,sun);
  float shadow=clamp(clouds.r*.57+clouds.g*.28,0.,.85);
  float phase=pow(max(0.,dot(viewDir,-sunlight)),14.);
  vec3 night=vec3(.011,.020,.038);
  vec3 dayColor=vec3(.69,.75,.81)+.23*max(0.,sun) +
    vec3(.19,.132,.065)*exp(-12.*abs(sun)) + .065*phase;
  vec3 c=mix(night,dayColor*(.78+.22*(1.-shadow)),day);
  gl_FragColor=vec4(c,alpha);
}
