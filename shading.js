import * as T from './three.module.min.js';
// Derive linear micro-height, tangent-space normal and ORM channels from matching albedo.
// Baked ORM follows glTF's R=occlusion G=roughness B=metalness convention.
export function addChannels(mats,onload){
 const byMap=new Map();
 for(const [key,m] of Object.entries(mats)){
  if(!m.map||key==='art')continue;
  if(!byMap.has(m.map))byMap.set(m.map,[]);byMap.get(m.map).push(m)
 }
 for(const [base,materials] of byMap){
  let tries=0;
  const bake=()=>{
   if(!base.image){if(tries++<180)setTimeout(bake,150);return}
   const size=512,cv=document.createElement('canvas');cv.width=cv.height=size;
   const ctx=cv.getContext('2d',{willReadFrequently:true});ctx.drawImage(base.image,0,0,size,size);
   const albedo=ctx.getImageData(0,0,size,size).data,H=new Float32Array(size*size),normal=new Uint8Array(albedo.length),orm=normal.slice(),height=normal.slice();
   const cloth=/linen|boucle/.test(base.image.src),marble=base.image.src.includes('marble');
   for(let i=0;i<H.length;i++)H[i]=(albedo[4*i]*.2126+albedo[4*i+1]*.7152+albedo[4*i+2]*.0722)/255;
   const at=(x,y)=>H[(x&511)+((y&511)<<9)];
   for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let i=y*size+x,j=i*4,amp=cloth?2.45:marble?.32:.93;
    const dx=(at(x-1,y)-at(x+1,y))*amp,dy=(at(x,y+1)-at(x,y-1))*amp,f=127.5/Math.hypot(dx,dy,1);
    const relief=at(x,y)-(at(x-4,y)+at(x+4,y)+at(x,y-4)+at(x,y+4))*.25;
    normal[j]=128+dx*f;normal[j+1]=128+dy*f;normal[j+2]=Math.min(255,128+f);
    orm[j]=Math.max(145,255+Math.min(0,relief)*196);orm[j+1]=T.MathUtils.clamp((materials[0].roughness-.27*relief)*255,25,253);orm[j+2]=0;
    height[j]=height[j+1]=height[j+2]=T.MathUtils.clamp(128+254*relief,0,255);normal[j+3]=orm[j+3]=height[j+3]=255;
   }
   function map(p){const t=new T.DataTexture(p,size,size);t.wrapS=t.wrapT=T.RepeatWrapping;t.flipY=true;t.repeat.copy(base.repeat);t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.needsUpdate=true;return t}
   const N=map(normal),O=map(orm),D=map(height);
   for(const m of materials){
    m.normalMap=N;m.roughnessMap=m.metalnessMap=m.aoMap=O;m.roughness=m.metalness=1;m.aoMapIntensity=.59;m.bumpMap=null;
    m.userData.heightMap=D;m.needsUpdate=true;
    if(cloth&&m.normalScale)m.normalScale.set(.74,.74)
   }onload()
  };setTimeout(bake,70)
 }
}
// One-bounce screen-space diffuse illumination with distance falloff and ambient occlusion.
export function illumination(renderer){
 const target=new T.WebGLRenderTarget(1,1,{type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType,depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType),samples:2});
 const sc=new T.Scene(),eye=new T.OrthographicCamera(-1,1,1,-1,.1,10);
 const uniforms={beauty:{value:target.texture},depth:{value:target.depthTexture},invP:{value:new T.Matrix4()},res:{value:new T.Vector2()},persp:{value:0},gain:{value:1}};
 const mat=new T.ShaderMaterial({uniforms,depthWrite:false,depthTest:false,transparent:false,
 vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
 fragmentShader:`
 uniform sampler2D beauty,depth;uniform mat4 invP;uniform vec2 res;uniform float persp,gain;varying vec2 v;
 vec3 viewPos(vec2 coords){
  float d=texture2D(depth,coords).x;
  vec4 p=invP*vec4(coords*2.-1.,d*2.-1.,1.);
  return p.xyz/p.w;
 }
 vec3 closer(vec3 a,vec3 b){return abs(a.z)<abs(b.z)?a:b;}
 void main(){
  vec4 c=texture2D(beauty,v);vec2 px=1./res;
  if(gain>0.&&c.a>.96&&texture2D(depth,v).r<.99999){
   vec3 p=viewPos(v);
   vec3 dp=closer(viewPos(v+vec2(px.x,0))-p,p-viewPos(v-vec2(px.x,0)));
   vec3 dq=closer(viewPos(v+vec2(0,px.y))-p,p-viewPos(v-vec2(0,px.y)));
   vec3 N=normalize(cross(dp,dq));float ao=0.;vec3 bounce=vec3(0.);
   float h=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
   float angle=h*6.28318;vec2 dir=vec2(cos(angle),sin(angle));
   float r=clamp(.27*res.y/(invP[1][1]*mix(1.,-p.z,persp)),8.,res.y*.16);
   for(int i=0;i<24;i++){
    float s=(float(i)+h+.5)/24.;
    dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
    vec2 sampleUV=v+px*dir*(2.+s*s*r);
    vec3 q=viewPos(sampleUV),delta=q-p;float len=length(delta);
    float vis=max(0.,dot(N,delta)/max(len,.0002)-.075-.0015/max(len,.0001))*(1.-smoothstep(.043,.63,len));
    ao+=vis;bounce+=vis*min(vec3(2.),texture2D(beauty,sampleUV).rgb);
   }
   float atten=max(.31,1.-ao*.112*gain);vec3 lit=c.rgb*atten+c.rgb*bounce*.047*gain;
   c.rgb=mix(c.rgb,lit,.94);
  }
  gl_FragColor=c;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
 }`});
 const quad=new T.Mesh(new T.PlaneGeometry(2,2),mat);quad.frustumCulled=false;sc.add(quad);
 const size=new T.Vector2();
 return function(scene,camera,amount=1){
  renderer.getDrawingBufferSize(size);target.setSize(size.x,size.y);uniforms.invP.value.copy(camera.projectionMatrixInverse);uniforms.res.value.copy(size);
  uniforms.persp.value=+!!camera.isPerspectiveCamera;uniforms.gain.value=amount;
  const planes=renderer.clippingPlanes;
  renderer.setRenderTarget(target);renderer.render(scene,camera);renderer.setRenderTarget(null);
  renderer.clippingPlanes=[];renderer.render(sc,eye);renderer.clippingPlanes=planes
 }
}
