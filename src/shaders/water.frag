uniform vec3 sunlight;
uniform vec3 airTint;
uniform float sea;
uniform float clockTime;
varying vec3 worldPoint, worldNormal, axisPoint, clouds;
varying vec4 field;
void main(){
  if(field.x>=sea-.001) discard;
  vec3 n=normalize(worldPoint);
  vec3 viewDir=normalize(cameraPosition-worldPoint);
  // Two travelling ripples perturb the optical normal only.
  vec3 tangent=normalize(cross(n,vec3(.3,1.,.2)) + vec3(.00001));
  vec3 bitan=cross(n,tangent);
  vec3 wave=normalize(n + tangent*.0038*sin(dot(axisPoint,vec3(186.,122.,-91.))-clockTime*1.6)
                          + bitan*.0020*sin(dot(axisPoint,vec3(-53.,96.,158.))+clockTime*2.7));
  float fres=pow(1.-max(0.,dot(wave,viewDir)),5.);
  float light=max(0.,dot(n,sunlight));
  float day=smoothstep(-.095,.075,dot(n,sunlight));
  float coast=1.-smoothstep(.01,.35,sea-field.x);
  vec3 deep=vec3(.004,.021,.063);
  vec3 shelf=vec3(.017,.123,.143);
  vec3 color=mix(deep,shelf,coast*coast);
  vec3 halfVector=normalize(sunlight+viewDir);
  float highlight=pow(max(0.,dot(wave,halfVector)),100.)*.44 +
                  pow(max(0.,dot(wave,halfVector)),24.)*.21;
  vec3 radiance=color*(.12+light*.83+day*.22)*(1.-.32*clamp(clouds.r,0.,1.))
                + airTint*(.013+fres*.20)*day
                + vec3(1.,.86,.64)*highlight*day*(1.-.61*clamp(clouds.r,0.,1.));
  gl_FragColor=vec4(pow(1.-exp(-1.38*radiance),vec3(1./2.2)),1.);
}
