import * as T from './three.module.min.js';

// Linear sRGB luminance. Profiles give the local contrast knee, slope,
// occlusion and polish. Dyed cloth has stronger relief than a polished vein.
const linear=Float32Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
const profiles={
 boucle:[.25,.62,.44,.12],linen:[.22,.46,.32,.11],
 oak:[.042,.16,.22,.21],walnut:[.034,.17,.23,.22],parquet:[.09,.12,.19,.16],
 stone:[.065,.14,.18,.16],marble:[.19,.04,.07,.095],wall:[.17,.085,.09,.08]
};
const channelJobs=new WeakMap(),recentMaps=new Map();

function bakeChannels(image,src){
 const mobile=globalThis.matchMedia?.('(pointer:coarse)').matches;
 const n=mobile?256:512,mask=n-1,k=n/128,count=n*n;
 const kind=!src.startsWith('data:')&&src.match(/(?:^|\/)(boucle|linen|oak|walnut|parquet|stone|marble)\.jpg(?:[?#]|$)/i);
 const [knee,slope,occlusion,polish]=profiles[kind?kind[1].toLowerCase():'wall'];
 const cv=document.createElement('canvas');cv.width=cv.height=n;
 const ctx=cv.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,n,n);
 const pixels=ctx.getImageData(0,0,n,n).data;cv.width=cv.height=1;
 const luminance=new Float32Array(count),h=new Float32Array(count),height=new Uint8Array(count);
 const normal=new Uint8Array(count*4),orm=new Uint8Array(count*4);
 for(let i=0,j=0;i<count;i++,j+=4){
  const L=.2126*linear[pixels[j]]+.7152*linear[pixels[j+1]]+.0722*linear[pixels[j+2]];
  luminance[i]=.5+(L-.5)*(pixels[j+3]/255);
 }
 // Reject large colour gradients and softly limit high-contrast ink on uploaded images.
 const threshold=knee*(mobile ? .72 : 1),strength=slope*(mobile ? .85 : 1);
 for(let y=0;y<n;y++){
  const row=y*n,up=((y-k)&mask)*n,down=((y+k)&mask)*n;
  for(let x=0;x<n;x++){
   const i=row+x,d=luminance[i]-.25*(luminance[row+((x-k)&mask)]+luminance[row+((x+k)&mask)]+luminance[up+x]+luminance[down+x]);
   h[i]=d/(threshold+Math.abs(d));
  }
 }
 for(let y=0;y<n;y++){
  const row=y*n,up=((y-1)&mask)*n,down=((y+1)&mask)*n;
  for(let x=0;x<n;x++){
   const i=row+x,j=i*4,dx=(h[row+((x-1)&mask)]-h[row+((x+1)&mask)])*strength,dy=(h[down+x]-h[up+x])*strength;
   const f=127.5/Math.sqrt(1+dx*dx+dy*dy);
   normal[j]=128+dx*f;normal[j+1]=128+dy*f;normal[j+2]=128+f;normal[j+3]=255;
   // ORM is a multiplier. A flat patch preserves every material's authored factors.
   orm[j]=255.5+255*occlusion*Math.min(0,h[i]);orm[j+1]=255.5-255*polish*Math.max(0,h[i]);
   orm[j+2]=orm[j+3]=255;height[i]=128+127.5*h[i];
  }
 }
 function data(bytes,format=T.RGBAFormat){
  const t=new T.DataTexture(bytes,n,n,format);
  t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;
  return t;
 }
 return [data(normal),data(orm),data(height,T.RedFormat)];
}

function channelsFor(base){
 if(channelJobs.has(base))return channelJobs.get(base);
 const job=new Promise(resolve=>{
  let tries=0;
  function bake(){
   const image=base.image;
   if(!image||image.complete===false){
    if(tries++<180){setTimeout(bake,150);return}
    channelJobs.delete(base);resolve(null);return
   }
   try{
    // One pixel source for repeated edits to a wall's tint and pattern scale.
    // Cloned samplers keep their own UV transform and share the GPU texture.
    const src=image.currentSrc||image.src||'';
    const maps=(src&&recentMaps.get(src))||bakeChannels(image,src);
    if(src){
     recentMaps.delete(src);recentMaps.set(src,maps);
     if(recentMaps.size>8)recentMaps.delete(recentMaps.keys().next().value);
    }
    resolve(maps.map(template=>{
     const t=template.clone();
     t.flipY=base.flipY;t.wrapS=base.wrapS;t.wrapT=base.wrapT;t.channel=base.channel;
     t.repeat.copy(base.repeat);t.offset.copy(base.offset);t.center.copy(base.center);t.rotation=base.rotation;
     return t
    }));
   }catch(error){
    channelJobs.delete(base);console.warn('Не удалось рассчитать рельеф материала',error);resolve(null)
   }
  }
  if(base.fullImage)base.fullImage.then(bake);else setTimeout(bake,40)
 });
 channelJobs.set(base,job);return job
}

export function addChannels(mats,onload){
 const byMap=new Map();
 for(const [key,m] of Object.entries(mats)){
  if(!m.map||key==='art')continue;
  if(!byMap.has(m.map))byMap.set(m.map,[]);byMap.get(m.map).push(m)
 }
 for(const [base,materials] of byMap)channelsFor(base).then(maps=>{
  if(!maps)return;
  const [normal,orm,height]=maps;
  for(const m of materials){
   if(m.map!==base||m.normalMap===normal&&m.roughnessMap===orm)continue;
   m.normalMap=normal;m.roughnessMap=m.metalnessMap=m.aoMap=orm;m.aoMapIntensity=.59;
   m.bumpMap=null;m.userData.heightMap=height;m.needsUpdate=true;
  }
  onload?.()
 });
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
