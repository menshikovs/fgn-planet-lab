attribute vec4 sampleData;
attribute vec3 cloudData;
attribute vec3 materialColor;
attribute vec2 detailData;
varying vec3 worldPoint;
varying vec3 worldNormal;
varying vec3 axisPoint;
varying vec4 field;
varying vec3 clouds;
varying vec3 colorData;
varying vec2 detail;
void main(){
  vec4 p=modelMatrix*vec4(position,1.0);
  worldPoint=p.xyz;
  worldNormal=normalize(mat3(modelMatrix)*normal);
  axisPoint=normalize(position);
  field=sampleData;
  clouds=cloudData;
  colorData=materialColor;
  detail=detailData;
  gl_Position=projectionMatrix*viewMatrix*p;
}
