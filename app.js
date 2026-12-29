import * as T from './three.module.min.js';
import {RoomEnvironment} from './RoomEnvironment.js';
import {GLTFLoader} from './GLTFLoader.js';
import {createPhysics} from './physics.js';
import {createGizmo} from './gizmo.js';
import {createHighlight} from './highlight.js';
import {illumination,addChannels} from './shading.js?v=23';
import {assembly,adjust,extraBoxes} from './hardware.js';
import {ikea,fetchIkea} from './ikea.js';
import {catalog} from './catalog.js';
const $=id=>document.getElementById(id), $$=sel=>[...document.querySelectorAll(sel)], V=(...a)=>new T.Vector3(...a), Q=()=>new T.Quaternion(),Y=V(0,1,0),rad=Math.PI/180,clamp=T.MathUtils.clamp;
const icons={layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',undo:'M9 5 3 11l6 6M4 11h10q7 0 7 8',redo:'M15 5l6 6-6 6M20 11H10q-7 0-7 8',open:'M3 19V5h7l2 3h8v3M3 19l3-8h16l-3 8z',save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',photo:'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',plan:'M3 3h18v18H3z M11 3v7m0 4v7m0-10h6m-14 3h5',sofa:'M5 11V6q0-2 2-2h10q2 0 2 2v5M7 15h10v-2a2.5 2.5 0 1 1 5 0v5H2v-5a2.5 2.5 0 1 1 5 0zM5 18v2m14-2v2M12 5v7',wall:'M3 3h13v6H3zM16 6h4v6H10v4M8 16h4v6H8z',sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0 M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 3q-1 .4-1 2M12 17v.2',walk:'M15 4a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 1 1 15 4M5 12l2-3 5-2 4 4 4 1M12 7l-2 7 5 3 1 5M10 14 8 18 4 21',cube:'M12 2 2 7v10l10 5 10-5V7zM2 7l10 5 10-5M12 12v10',plus:'M4 12h16M12 4v16',minus:'M4 12h16',x:'M5 5l14 14M19 5 5 19'};
const icon=i=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[i]+'"/></svg>';
$$('[data-i]').forEach(b=>b.insertAdjacentHTML('afterbegin',icon(b.dataset.i)));
let timer;function say(s,t=3200){clearTimeout(timer);$('hint').textContent=s;if(t)timer=setTimeout(()=>$('hint').textContent='',t)}
const canvas=$('view'),scene=new T.Scene(),mapCam=new T.OrthographicCamera(-1,1,1,-1,1,55),eye=new T.PerspectiveCamera(67,1,.022,90);
const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
renderer.shadowMap.enabled=true;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;renderer.shadowMap.type=T.PCFShadowMap;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.07;
renderer.localClippingEnabled=true;
const shade=illumination(renderer),overlay=new T.Scene(),gizmo=createGizmo(overlay),hi=createHighlight(renderer);
let flight=null,hovering=null,staged=null;
const handle=document.createElement('button');handle.id='handle';handle.hidden=true;document.body.append(handle);
const tweens=new Map();
const drawing=new T.PerspectiveCamera(61,1,.04,110);
function draw(time=0,clean=false){
 const camera=flight?drawing:cam;
 shade(scene,camera,(walk?1.09:1.26)*light.gi*.01);
 if(clean||flight)return;
 hi.draw(camera,time*.001);
 if(selection){
  gizmo.update(camera,innerHeight);
  const old=renderer.clippingPlanes;renderer.clippingPlanes=[];renderer.autoClear=false;
  renderer.clearDepth();renderer.render(overlay,camera);renderer.autoClear=true;renderer.clippingPlanes=old
 }
}
const pm=new T.PMREMGenerator(renderer),roomEnv=new RoomEnvironment();scene.environment=pm.fromScene(roomEnv,.03).texture;roomEnv.dispose();pm.dispose();
const sun=new T.DirectionalLight(0xfff4e3,2),sky=new T.HemisphereLight(0xfffaff,0xd5c8bb,1.1),target=V(5.17,.43,-3.69);
sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-7.9,right:7.9,bottom:-7.9,top:7.9,near:.5,far:41});sun.shadow.normalBias=.009;sun.shadow.bias=-.00015;sun.target.position.copy(target);
scene.add(sun,sun.target,sky);
const ground=new T.Mesh(new T.PlaneGeometry(80,80),new T.ShadowMaterial({opacity:.16}));ground.rotation.x=-Math.PI*.5;ground.position.y=-.248;ground.receiveShadow=true;scene.add(ground);
const lamps=[];for(const [x,y,h,i] of [[6,4.62,2.4,1.7],[8.46,4.98,2.35,1.5],[8.25,1.59,2.38,1.4],[4.12,1.15,2.28,1.1],[5.74,1.13,2.31,.8],[7.29,6.97,2.4,1.6],[4.83,2.49,2.35,1.4],[1.45,1.45,2.3,1.25],[2,4.67,2.3,1.45]]){
 const l=new T.PointLight(0xfff0de,i,3.8,1.65);l.position.set(x,h,-y);l.userData.power=i;scene.add(l);lamps.push(l)
}
let light={az:116,el:40,cloud:24,power:100,local:100,gi:100},mode=1,walk=false,cam=mapCam,aim=target.clone(),yaw=.24,tilt=1.04,zoom=1,heading=0,pitch=-.095,roomIndex=0,dirty=true;
// Broad daylight reflected off the reveals. Keep it independent of the interior dimmer.
const windowLight=[[8.94,4.59,1.90,1.66],[.42,4.78,1.93,1.16],[.37,1.47,1.95,.87]].map(([x,y,z,flux])=>{
 const l=new T.PointLight(0xfffcf6,0,3.98,1.37);l.position.set(x,z,-y);l.userData.flux=flux;scene.add(l);return l
});
const sceneItems=new Map(),paintable=new Map(),mats={},textures=new Map(),wallCache=new Map(),paint={},placed=new Map(),keys=new Set();
let db,phy,selection=null,wall=null,tab='',drag=null,pending=null,history=[],future=[],frameOn=0,ready=false;
const cut=[new T.Plane(V(0,-1,0),1.183)];
function relight(){
 renderer.shadowMap.needsUpdate=true;
 const f=light.cloud*.01,t=rad*light.az,e=rad*light.el;
 sun.position.copy(target).addScaledVector(V(Math.sin(t)*Math.cos(e),Math.sin(e),-Math.cos(t)*Math.cos(e)),20);
 sun.color.set(0xffe6c6).lerp(new T.Color(0xfffaf4),clamp(.65*f+light.el/100,0,1));
 sun.intensity=(1-.93*f)*(walk?5.8:2.55)*light.power*.01;
 windowLight.forEach((l,i)=>{l.intensity=walk&&(mode===2||i===0)?l.userData.flux*(.53+.66*Math.sin(e))*(1-.41*f)*light.power*.01:0;l.color.copy(sun.color).lerp(new T.Color(0xf3f8ff),.48+.38*f)});
 sun.shadow.radius=1+f*10;sun.shadow.blurSamples=6+Math.round(10*f);
 sky.intensity=(walk?.47:.79)+.48*f;scene.environmentIntensity=(walk?.245:.27)+.21*f;
 renderer.toneMappingExposure=walk?.965:.91;
 for(const n of ['led','opal','fairy'])if(mats[n])mats[n].emissiveIntensity=db.mats[n].e*(n==='fairy'?.33:.66)*light.local*.01;
 lamps.forEach((l,i)=>l.intensity=walk&&mode&&(mode===2||i<7)?l.userData.power*(2.07+.39*f)*light.local*.01:0);
 dirty=true
}
function frame(){
 const w=innerWidth,h=innerHeight,a=w/h;
 renderer.setPixelRatio(Math.min(devicePixelRatio,w>1400?1.2:1.5));renderer.setSize(w,h,false);
 const size=Math.max(11.98,15.2/a)/zoom;mapCam.left=-size*a/2;mapCam.right=-mapCam.left;mapCam.top=size/2;mapCam.bottom=-size/2;
 mapCam.position.copy(aim).addScaledVector(V(Math.sin(yaw)*Math.cos(tilt),Math.sin(tilt),Math.cos(yaw)*Math.cos(tilt)),23);
 mapCam.lookAt(aim);mapCam.updateProjectionMatrix();mapCam.updateMatrixWorld();
 eye.aspect=a;eye.updateProjectionMatrix();eye.rotation.set(pitch,heading,0,'YXZ');eye.updateMatrixWorld();dirty=true
}
addEventListener('resize',frame);
// Tiny local previews remain visible until the original image has decoded.
const samples=JSON.parse($('swatches').textContent), neutral=document.createElement('canvas');
neutral.width=neutral.height=2;
const white=neutral.getContext('2d');white.fillStyle='#fffcf8';white.fillRect(0,0,2,2);
function texture(url,size=1){
 const id=url+'|'+size;if(textures.has(id))return textures.get(id);
 const tex=new T.Texture(neutral);tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.colorSpace=T.SRGBColorSpace;
 tex.anisotropy=4;tex.repeat.setScalar(size);tex.needsUpdate=true;textures.set(id,tex);
 const sample=url.startsWith('data:')?null:samples[url.split('/').pop()];
 let full=false;
 function swap(pic){
  tex.dispose();tex.image=pic;tex.needsUpdate=true;dirty=true
 }
 if(sample){const img=new Image();img.onload=()=>{if(!full)swap(img)};img.src=sample}
 tex.fullImage=new Promise(resolve=>{
  const original=new Image();
  original.onload=()=>{full=true;swap(original);resolve()};
  original.onerror=()=>{say(sample?'Для одной из поверхностей используется миниатюра':'Не удалось открыть текстуру');resolve()};
  original.src=url
 });
 return tex
}
const jpg=n=>'./'+n+'.jpg';
function materialLibrary(){
 for(const [name,s] of Object.entries(db.mats)){
 const textile=s.t==='linen'||s.t==='boucle', lacquer=['china','screen','marble','nut','honeyGlass','parquet'].includes(name);
 const Surface=textile||lacquer?T.MeshPhysicalMaterial:T.MeshStandardMaterial;
 const m=new Surface({color:'#'+s.h,roughness:s.r,metalness:s.m,side:T.DoubleSide});
 if(textile){m.sheen=s.t==='boucle'?.225:.16;m.sheenColor.copy(m.color).lerp(new T.Color(0xfaf5ef),.17);m.sheenRoughness=.65}
 if(lacquer){m.clearcoat=['nut','parquet'].includes(name)?.09:.27;m.clearcoatRoughness=name==='screen'?.105:s.r*.72}

 if(s.t){m.map=texture(jpg(s.t));if(s.t!=='art'){m.bumpMap=m.map;m.bumpScale=['linen','boucle'].includes(s.t)?.0012:.00045}}
 if(s.e){m.emissive.copy(m.color);m.emissiveIntensity=s.e*(name==='fairy'?.33:.66)}
 if(['glass','voile'].includes(name)){m.transparent=true;m.opacity=name==='glass'?.13:.43;m.depthWrite=false;m.forceSinglePass=true}
 if(name==='mirror')m.roughness=.13;
 if(name==='cap'){m.polygonOffset=true;m.polygonOffsetFactor=-1;m.polygonOffsetUnits=-2}
 if(['render','concrete','paint','trim'].includes(name)){
  const tex=texture(jpg('stone'));m.bumpMap=tex;m.bumpScale=name==='concrete'?.004:name==='render'?.002:.00023
 }
 mats[name]=m
 }
}
function buildMesh(buf,p){
 const [m,wall,off,n,k,unit]=p,src=new Int16Array(buf,off,n*8),pos=new Float32Array(n*3),uv=new Float32Array(n*2),norm=new Int16Array(n*3);
 for(let i=0;i<n;i++){for(let j=0;j<3;j++){pos[i*3+j]=src[i*8+j]/unit;norm[i*3+j]=src[i*8+3+j]}uv[i*2]=src[i*8+6]/2048;uv[i*2+1]=src[i*8+7]/2048}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('normal',new T.BufferAttribute(norm,3,true));g.setAttribute('uv',new T.BufferAttribute(uv,2));g.setIndex(new T.BufferAttribute(new (n>65535?Uint32Array:Uint16Array)(buf,off+n*16,k),1));g.computeBoundingBox();g.computeBoundingSphere();
 const o=new T.Mesh(g,mats[m]);o.userData={wall,m};o.castShadow=!['glass','voile','outside','sky','led'].includes(m);o.receiveShadow=true;
 if(wall){if(!paintable.has(wall))paintable.set(wall,[]);paintable.get(wall).push(o)}return o
}
function addScene(g,meta){
 g.userData.meta=meta;g.name=meta.name;g.traverse(o=>{if(o.isMesh){o.userData.owner=meta.id;if(meta.custom)o.castShadow=o.receiveShadow=true;
 if(meta.flag==='outside')o.castShadow=false}});
 sceneItems.set(meta.id,g);scene.add(g);return g
}
function active(m){return !m.deleted&&(m.custom?m.layer===mode:m.level===2?mode===2:m.level===0?mode!==2:m.shell||m.flag==='outside'||(m.kind==='door'&&['Входная дверь','Балконная дверь'].includes(m.name))||mode>0)}
function physical(g,dynamic=false){
 const m=g.userData.meta;renderer.shadowMap.needsUpdate=true;phy.remove(m.id);
 if(!active(m)||!m.boxes.length||m.flag==='outside'||m.flag==='ceiling')return;
 phy.add(m.id,g,[...m.boxes,...extraBoxes(g)],dynamic?(m.kind==='prop'?'prop':'furniture'):'static')
}
function wallMaterial(w,x){
 let id=JSON.stringify(x);if(wallCache.has(id))return wallCache.get(id);
 const m=new T.MeshStandardMaterial({color:x.tint,roughness:.72,side:T.DoubleSide});
 if(x.file||x.map)m.map=texture(x.file||jpg(x.map),1.85/x.size);
 if(m.map)addChannels({wall:m},()=>dirty=true);wallCache.set(id,m);return m
}
function finish(o,m){
 const {wall:w,m:name}=o.userData;
 if(name==='cap'&&m.flag==='wall'){o.visible=!walk;if(walk)return}
 if(w&&paint[mode+'_'+w])o.material=wallMaterial(w,paint[mode+'_'+w]);
 else if(mode===0&&m.shell&&(m.flag==='floor'||name==='paint'||name==='render'||m.flag==='ceiling'))o.material=mats[m.flag==='floor'?'concrete':'render'];
 else o.material=mats[name==='render'&&mode===2?'paint':name]
}
function refresh(bodies=false){
 $$('[data-mode]').forEach(b=>b.classList.toggle('active',+b.dataset.mode===mode));
 for(const g of sceneItems.values()){
  const m=g.userData.meta;g.visible=active(m)&&(walk||!['ceiling','outside','high','wallTop','glassTop'].includes(m.flag));
  if(g.visible&&!m.custom)g.traverse(o=>{if(o.isMesh&&o.userData.m)finish(o,m)});
  if(bodies)physical(g)
 }
 renderer.clippingPlanes=walk?[]:cut;
 for(const mat of Object.values(mats))mat.clipShadows=!walk;
 renderer.shadowMap.needsUpdate=true;
 ground.visible=!walk;cam=walk?eye:mapCam;scene.background=walk?new T.Color(0xeceff1):null;
 $('walk').innerHTML=icon(walk?'cube':'walk')+(walk?'Обзор':'Войти');$('walk').title=walk?'Вернуться к плану':'Войти в квартиру';
 $('touch').hidden=!walk||!matchMedia('(pointer:coarse)').matches;
 relight();frame()
}
const views=[['Гостиная','19,4 м²',7.19,4.8,5.48,5.84],['Столовая','у окна',6.9,4.72,8.35,4.92],['Кухня-ниша','4,5 м²',8.55,2.86,7.53,1.04],['Прихожая','5,9 м²',7.12,6.96,9.12,6.88],['Коридор','3,2 м²',5.64,2.51,3.1,2.5],['Ванная','3,5 м²',4.237,1.48,4.16,.22],['Санузел','2,2 м²',5.853,1.458,5.88,.18],['Спальня','9,2 м²',2.496,2.61,1.17,.5],['Детская','14,3 м²',3.3,4.74,.35,4.75],['Лоджия','6,0 м²',10.26,1.13,10.26,5.93],['За диваном','проход',7.23,3.68,5.12,3.71],['Гардеробная','хранение',5.866,6.693,5.14,7.23]];
function animateView(from,pulse=false){
 flight={from,to:cam.clone(),start:performance.now(),duration:pulse?660:1080,pulse,inside:walk};
 clearHover();updateFlight(flight.start)
}
function updateFlight(t){
 if(!flight)return;
 const {from,to,start,duration,pulse,inside}=flight,k=clamp((t-start)/duration,0,1),u=k*k*(3-2*k);
 if(k===1){flight=null;refresh();return}
 const lift=Math.sin(u*Math.PI);
 drawing.position.lerpVectors(from.position,to.position,u);
 drawing.quaternion.slerpQuaternions(from.quaternion,to.quaternion,u);
 const fov=c=>c.isOrthographicCamera?Math.atan(c.top/23)*2/rad:c.fov;
 drawing.aspect=innerWidth/innerHeight;drawing.fov=T.MathUtils.lerp(fov(from),fov(to),u)+lift*(pulse?2:6);
 const rooms=from.isPerspectiveCamera&&to.isPerspectiveCamera&&from.position.distanceTo(to.position)>1.1;
 if(rooms){
  drawing.position.y+=lift*4.4;
  drawing.quaternion.slerp(mapCam.quaternion,Math.min(1,lift*1.35))
 }
 if(pulse)drawing.position.x+=lift*(walk?.08:.36);
 const above=drawing.position.y>2.55;
 renderer.clippingPlanes=above?cut:[];
 for(const g of sceneItems.values()){
  const m=g.userData.meta;
  if(['ceiling','outside','high','wallTop','glassTop'].includes(m.flag))g.visible=!above&&active(m)
 }
 ground.visible=above;scene.background=above?null:new T.Color(0xeceff1);
 drawing.updateProjectionMatrix();drawing.updateMatrixWorld();dirty=true
}
function enter(i=0){
 if(!ready)return;const from=(flight?drawing:cam).clone();resetSelection();hide();walk=true;roomIndex=i;
 const [,,x,y,u,v]=views[i];eye.position.set(x,1.584,-y);pitch=i===10?-.49:i===2?-.29:-.12;heading=Math.atan2(x-u,v-y);eye.fov=69;eye.near=.023;
 phy.resetPlayer(eye.position);refresh();animateView(from);say('WASD или стрелки · Потяните фон для обзора · Esc для выхода')
}
function home(top=false){if(!ready)return;const from=(flight?drawing:cam).clone();resetSelection();hide();walk=false;phy.resetPlayer(null);zoom=1;aim.copy(target);yaw=top?0:.24;tilt=top?1.57075:1.04;refresh();animateView(from)}
function scaleView(r){if(walk)eye.fov=clamp(eye.fov/r,39,100);else zoom=clamp(zoom*r,.48,10);frame()}
const ray=new T.Raycaster();
function hits(e,omit=null){
 cam.updateMatrixWorld();
 ray.setFromCamera({x:e.clientX/innerWidth*2-1,y:1-e.clientY/innerHeight*2},cam);
 return ray.intersectObjects([...sceneItems.values()].filter(g=>g.visible&&g!==omit&&g.userData.meta.flag!=='outside'),true).filter(h=>h.object.isMesh&&h.object.visible&&h.object.parent.visible&&(walk||h.point.y<=1.183)&&h.object.userData.m!=='glass')
}
const normals=h=>h.face.normal.clone().transformDirection(h.object.matrixWorld);
const headingOf=g=>new T.Euler().setFromQuaternion(g.quaternion,'YXZ').y;
function clearHover(){
 hovering=null;handle.hidden=true;hi.hover([]);canvas.style.cursor='';dirty=true
}
function resetSelection(){
 selection=null;wall=null;gizmo.attach(null);hi.select([]);clearHover();dirty=true
}
function outline(g){resetSelection();selection=g;gizmo.attach(g);hi.select([g]);dirty=true}
function getAction(h){
 const g=h&&sceneItems.get(h.object.userData.owner);if(!g)return;
 const m=g.userData.meta;
 if(m.kind==='door')return {g,label:m.name,opened:Math.abs(headingOf(g)-m.opened)<.02};
 const a=g.userData.actions?.get(h.object.userData.action);
 if(a)return {g,a,label:a.label.replace(/ 0$/,'').replace(/^(Духовка|СВЧ) 1$/,'$1'),opened:a.opened}
}
function hoverAt(e){
 if(!ready||flight||drag||pending)return;
 if(!walk&&!selection&&!wall)return;
 const h=hits(e)[0],act=walk&&getAction(h);
 if(selection&&gizmo.hover(ray)){clearHover();canvas.style.cursor='grab';return}
 if(!act||h.distance>3.9){if(hovering)clearHover();canvas.style.cursor='';return}
 const {g,a,opened,label}=act;
 const point=a?a.node.localToWorld(a.anchor.clone()):g.localToWorld(V(...g.userData.meta.boxes[0].c).multiplyScalar(1.76).setY(1.015));
 point.project(cam);const x=(point.x+1)*innerWidth/2,y=(1-point.y)*innerHeight/2;
 handle.textContent=(opened?'Закрыть':'Открыть')+' · '+label;
 handle.style.left=clamp(x,118,innerWidth-118)+'px';handle.style.top=clamp(y-21,91,innerHeight-65)+'px';
 handle.hidden=false;canvas.style.cursor='pointer';hi.hover([a?.node||g]);hovering=act;dirty=true
}
function toggleAction(act){
 const {g,a}=act,m=g.userData.meta;
 clearHover();
 if(!a)return door(g);
 if(tweens.has(a))return;
 if(a.label.startsWith('Шкаф-купе')&&!a.opened&&[...g.userData.actions.values()].some(b=>b!==a&&b.opened&&Math.abs(b.base.x-a.base.x)<.035)){
  say('Сначала закройте соседнюю створку');return
 }
 commit();a.opened=!a.opened;
 const from=a.f;tween(a,410,k=>{
  adjust(a,T.MathUtils.lerp(from,+a.opened,k));physical(g)
 })
}
handle.onclick=()=>{if(hovering)toggleAction(hovering)};
function tween(key,duration,fn){tweens.set(key,{t:performance.now(),duration,fn});dirty=true}
function advance(t){
 for(const [key,a] of tweens){
  const k=clamp((t-a.t)/a.duration,0,1);
  a.fn(k*k*(3-2*k));dirty=true;if(k===1)tweens.delete(key)
 }
}
function updateButtons(){$('undo').disabled=!history.length;$('redo').disabled=!future.length}
const pose=g=>({p:g.position.toArray(),q:g.quaternion.toArray(),s:g.scale.toArray()});
function snapshot(){
 const objects=[];
 for(const [id,g] of sceneItems){let m=g.userData.meta;if(m.kind==='static')continue;
 objects.push({id,...pose(g),deleted:!!m.deleted,custom:m.custom,layer:m.layer,file:m.file,tint:m.tint})}
 const opened=[];
 for(const [id,g] of sceneItems)for(const a of g.userData.actions?.values()||[])if(a.opened)opened.push(id+'|'+a.label);
 return {layout:2,opened,format:'ApartmentStudio',version:1,mode,objects,walls:{...paint},light:{...light},view:{walk,roomIndex,yaw,tilt,zoom,heading,pitch,aim:aim.toArray(),eye:eye.position.toArray(),fov:eye.fov}}
}
function commit(state=snapshot()){history.push(state);if(history.length>35)history.shift();future=[];updateButtons()}
function valid(a,n){return Array.isArray(a)&&a.length===n&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<1000)}
function validImage(f){return /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(f)}
async function restore(s){
 if(s.format!=='ApartmentStudio'||s.version!==1||![0,1,2].includes(s.mode)||!s.view||!valid(s.view.aim,3)||!valid(s.view.eye,3)||!Array.isArray(s.objects)||s.objects.length>600)throw Error('Неверный формат проекта');
 if(![s.view.yaw,s.view.tilt,s.view.zoom,s.view.heading,s.view.pitch,s.view.fov].every(Number.isFinite)||s.view.fov<20||s.view.fov>120||s.view.zoom<.2||s.view.zoom>20||!views[s.view.roomIndex]||typeof s.view.walk!=='boolean')throw Error('Проверьте параметры камеры');
 const newItems=new Map();
 for(const x of s.objects){
  if(typeof x.id!=='string'||!valid(x.p,3)||!valid(x.q,4)||!valid(x.s,3)||x.s.some(v=>v<=0||v>30))throw Error('Некорректный размер или положение');
  if(x.custom){if(![0,1,2].includes(x.layer)||!/^user-/.test(x.id))throw Error('Неизвестный объект');
   newItems.set(x.id,await make(x.custom,x.id,x.layer,x.tint,x.file))}
 }
 for(const x of Object.values(s.walls))if(!/^#[a-fA-F0-9]{6}$/.test(x.tint)||(x.file&&!validImage(x.file))||(x.map&&!patterns.includes(x.map))||!(x.size>=.1&&x.size<=10))throw Error('Неизвестная текстура');
 if(!s.light||[s.light.az,s.light.el,s.light.cloud,s.light.power,s.light.local??100,s.light.gi??100].some(x=>!Number.isFinite(x)||x<0||x>360))throw Error('Проверьте параметры света');
 flight=null;tweens.clear();pending=null;resetSelection();hide();mode=s.mode;
 const opened=new Set(Array.isArray(s.opened)?s.opened:[]);
 for(const [id,g] of sceneItems)for(const a of g.userData.actions?.values()||[]){a.opened=opened.has(id+'|'+a.label);adjust(a,+a.opened)}
 light={local:100,gi:100,...s.light};Object.keys(paint).forEach(k=>delete paint[k]);Object.assign(paint,s.walls);
 for(const [id,g] of sceneItems)if(g.userData.meta.custom){scene.remove(g);phy.remove(id);sceneItems.delete(id)}
 for(const x of s.objects){
  const g=newItems.get(x.id)||sceneItems.get(x.id);if(!g||g.userData.meta.kind==='static')continue;
  if(newItems.has(x.id))addScene(g,g.userData.meta);
  g.userData.meta.deleted=x.deleted;
  const legacy={'Диван • шерсть букле-1':[6.01003,.024,-4.02407],'Новогодняя ель-1':[4.94349,.018,-5.35375],'Стеллаж коридора-1':[4.95448,0,-3.25222],'Шерстяной ковёр-1':[6.021,.004,-4.69]};
  const old=Object.hasOwn(legacy,x.id)&&legacy[x.id],original=!s.layout&&old&&x.p.every((p,i)=>Math.abs(p-old[i])<.00005);
  g.position.fromArray(original?g.userData.meta.pos:x.p);g.quaternion.fromArray(x.q).normalize();g.scale.fromArray(x.s)
 }
 const v=s.view;({walk,roomIndex,zoom,yaw,tilt,heading,pitch}=v);aim.fromArray(v.aim);eye.position.fromArray(v.eye);eye.fov=v.fov;
 phy.resetPlayer(walk?eye.position:null);refresh(true);updateButtons()
}
async function undo(a,b){if(!a.length)return;const s=a.pop();b.push(snapshot());await restore(s)}
function download(b,n){const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=n;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6000)}
function photo(){
 const bg=scene.background;if(!bg)scene.background=new T.Color(0xeeeae4);
 draw(0,true);canvas.toBlob(b=>download(b,'Квартира-'+Date.now()+'.png'));
 scene.background=bg;dirty=true
}
const patterns=['','oak','walnut','stone','marble','linen','boucle','art'],labels=['Краска','Дуб','Орех','Известняк','Мрамор','Лён','Букле','Журавли'];
const panel=document.querySelector('aside');
function show(name,title,content){
 tab=name;$('title').textContent=title;$('body').innerHTML=content;panel.hidden=false;panel.scrollTop=0;
 $$('nav button').forEach(b=>b.classList.toggle('active',b.id===name))
}
function hide(){tab='';panel.hidden=true;$$('nav button').forEach(b=>b.classList.remove('active'))}
function close(){loadId++;resetSelection();hide()}
function slider(id,label,n,min,max,step=1,suffix=''){return '<label class="row" for="'+id+'">'+label+'<output id="'+id+'Val">'+n+suffix+'</output></label><input id="'+id+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+n+'">'}
function connect(id,f,suffix=''){
 const e=$(id);let before;e.onpointerdown=e.onfocus=()=>before=snapshot();e.oninput=()=>{if($(id+'Val'))$(id+'Val').value=e.value+suffix;f(e.type==='color'?e.value:+e.value)};
 e.onchange=()=>{if(before)commit(before);before=snapshot()}
}
function lighting(){
 show('sun','Освещение',slider('az','Азимут',light.az,0,360,1,'°')+slider('el','Высота солнца',light.el,2,90,1,'°')+slider('cloud','Облачность',light.cloud,0,100,1,' %')+slider('power','Яркость солнца',light.power,0,200,1,' %')+slider('local','Светильники в прогулке',light.local,0,200,1,' %')+slider('gi','Отражённый свет · SSGI',light.gi,0,180,1,' %')+'<hr><div class="row"><button id="am">Утро</button><button id="noon">День</button><button id="pm">Вечер</button></div><p>Чем больше облаков, тем мягче тени и слабее прямой свет.</p>');
 for(const k of ['az','el','cloud','power','local','gi'])connect(k,n=>{light[k]=n;relight()},['az','el'].includes(k)?'°':' %');
 for(const [id,az,el,cloud] of [['am',82,24,16],['noon',116,51,28],['pm',270,16,46]])$(id).onclick=()=>{commit();light={...light,az,el,cloud,power:100};lighting();relight()}
}
function layers(){
 show('layers','Объекты сцены','<input id="query" type="search" placeholder="Предмет или комната"><div id="tree"></div>');
 const rooms=new Map();
 function add(room,label,cb){
  if(!rooms.has(room)){
   const box=document.createElement('details'),head=document.createElement('summary');head.textContent=room;box.append(head);$('tree').append(box);rooms.set(room,box)
  }
  const b=document.createElement('button');b.className='list';b.textContent=label;b.onclick=cb;rooms.get(room).append(b)
 }
 const nums=new Map();
 for(const g of sceneItems.values()){
  const m=g.userData.meta;if(!g.visible||m.kind==='static')continue;
  const room=m.custom?'Мои предметы':m.room,key=room+m.name,n=(nums.get(key)||0)+1;nums.set(key,n);
  add(room,m.name+(n>1?' · '+n:''),()=>{
   if(m.kind!=='door')return edit(g);
   close();hi.select([g]);show('door',m.name,'<button id="swing" class="full dark">Открыть или закрыть</button>');$('swing').onclick=()=>door(g);dirty=true
  })
 }
 for(const [w,faces] of paintable){
  if(!faces.some(o=>o.parent.visible))continue;
  const [room,axis,d,sign]=w.split('|');
  const side=axis==='1'?(sign==='1'?'Южная':'Северная'):(sign==='1'?'Западная':'Восточная');
  add(room,side+' стена · '+d+' м',()=>walls(w))
 }
 for(const el of [...rooms.values()].sort((a,b)=>a.firstChild.textContent.localeCompare(b.firstChild.textContent,'ru')))$('tree').append(el);
 $('query').oninput=e=>{
  const q=e.target.value.toLowerCase();
  for(const [room,box] of rooms){
   const list=[...box.querySelectorAll('button')];for(const b of list)b.hidden=!(room+' '+b.textContent).toLowerCase().includes(q);
   box.hidden=list.every(b=>b.hidden);box.open=!!q&&!box.hidden
  }
 }
}
function rooms(){
 show('rooms','Камеры','<button id="overview" class="full soft">Вся квартира</button><a class="tour" href="gallery.html" target="_blank" rel="noopener">Галерея · 18 ракурсов <span>↗</span></a><h4>Прогулка</h4>'+views.map(([n,s],i)=>'<button data-room="'+i+'" class="list">'+n+'<small>'+s+'</small></button>').join(''));
 $('overview').onclick=()=>home();$$('[data-room]').forEach(b=>b.onclick=()=>enter(+b.dataset.room))
}
function help(){show('help','Управление','<a class="tour" href="gallery.html#download" target="_blank" rel="noopener">Скачать модели и рендеры <span>↗</span></a><h4>Обзор</h4><p>Потяните свободное место для вращения. Правая кнопка или два пальца сдвигают план. Колесо и щипок меняют масштаб.</p><h4>В квартире</h4><p>Нажмите «Войти» или выберите комнату. Двигайтесь с помощью WASD или стрелок. Для поворота потяните фон. Наведите на дверь, ящик или духовку и нажмите на подсказку или фасад. Esc возвращает к плану.</p><h4>Предметы</h4><p>Потяните мебель в обзоре. При переносе Shift или колесо поднимают объект. Отпустите, чтобы он упал. R поворачивает на 15°. Стрелки перемещают по трём осям. Кольца вращают. После перемещения за стрелку предмет остаётся на высоте до нажатия «Опустить». Для переноса во время прогулки сначала выберите предмет.</p><h4>Отделка</h4><p>Нажмите на грань стены. Загрузите фото или созданный ИИ узор, задайте оттенок и размер повтора.</p><h4>Проект</h4><p>Сохранение создаёт JSON на вашем устройстве. Загруженные изображения и модели остаются в вашем браузере и JSON. Фото сохраняет кадр без интерфейса.</p>')}
function walls(w=wall){
 resetSelection();wall=w;
 if(!w){show('walls','Отделка стен','<p>Нажмите на поверхность стены или выберите помещение.</p><div id="roomlist"></div>');
  for(const name of new Set([...paintable.keys()].map(k=>k.split('|')[0]))){
   let b=document.createElement('button');b.className='list';b.textContent=name;b.onclick=()=>walls([...paintable.keys()].filter(k=>k.startsWith(name+'|')).sort((a,b)=>areaOf(b)-areaOf(a))[0]);$('roomlist').append(b)
  }return
 }
 hi.select(paintable.get(w).filter(o=>o.parent.visible));
 const keys=[...paintable.keys()].filter(k=>k.split('|')[0]===w.split('|')[0]),spec=paint[mode+'_'+w]||{map:'',tint:'#eee8dd',size:1.85};
 const names=k=>{const [room,ax,d,s]=k.split('|');return (ax==='1'?(s==='1'?'Южная':'Северная'):(s==='1'?'Западная':'Восточная'))+' · '+d+' м'};
 show('walls',w.split('|')[0],'<select id="side">'+keys.map(k=>'<option '+(k===w?'selected':'')+'>'+names(k)+'</option>').join('')+'</select><label class="row"><span>Цвет поверх текстуры</span><input id="tint" type="color" value="'+spec.tint+'"></label>'+slider('size','Повтор узора',spec.size,.15,5,.05,' м')+'<button id="upload" class="dark full">Загрузить изображение</button><div class="row"><button id="applyRoom">На всю комнату</button><button id="clearWall">Сбросить</button></div><h4>Материалы</h4><div class="grid">'+patterns.map((t,i)=>'<button data-map="'+i+'" class="tile '+(spec.map===t&&!spec.file?'chosen':'')+'"><div class="swatch" style="background:'+(t?'url('+jpg(t)+') center/cover':'#ded6c9')+'"></div>'+labels[i]+'</button>').join('')+'</div>');
 $('side').onchange=()=>walls(keys[$('side').selectedIndex]);
 const set=(change,list=[w])=>{for(const key of list)paint[mode+'_'+key]={...spec,...paint[mode+'_'+w],...change};refresh()};
 connect('tint',tint=>set({tint}));connect('size',size=>set({size}),' м');
 $('applyRoom').onclick=()=>{commit();set({},keys);say('Материал применён ко всей комнате')};
 $('clearWall').onclick=()=>{commit();delete paint[mode+'_'+w];refresh();walls(w)};
 $$('[data-map]').forEach(b=>b.onclick=()=>{commit();set({map:patterns[+b.dataset.map],file:null,tint:+b.dataset.map?'#ffffff':spec.tint});walls(w)});
 $('upload').onclick=()=>$('image').click();
 $('image').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  if(f.size>12e6)return say('Изображение должно быть меньше 12 МБ');let file=await fileData(f);
  if(!validImage(file))return say('Нужен файл PNG, JPEG или WebP');commit();set({file,map:'',tint:'#ffffff'});walls(w)}
}
function areaOf(key){return paintable.get(key).reduce((a,o)=>{const s=o.geometry.boundingBox.getSize(V());return a+s.y*Math.max(s.x,s.z)},0)}
function fileData(file){return new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(file)})}
const thumbs=new Map();
function library(){
 show('objects','Мебель и декор','<input id="filter" type="search" placeholder="Поиск по каталогу"><details id="ikea"><summary>IKEA · 6 моделей онлайн</summary><p><a href="https://github.com/IKEA/IKEA3DAssemblyDataset" target="_blank" rel="noopener">IKEA 3D Assembly Dataset</a> · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>. Для некоммерческого использования.</p><div id="remote"></div></details><button class="full dark" id="import">Импорт модели GLB</button><label class="row">Оттенок предмета<input type="color" id="tone" value="#c6b29a"></label><p>Выберите предмет, затем нажмите на пол или столешницу.</p><div class="grid" id="tiles"></div>');
 for(const x of ikea){
  const b=document.createElement('button');b.className='list';b.innerHTML='<span>'+x.title+'<small>'+x.n+' · '+x.code.split('_')[1]+'</small></span><small>'+x.mb+' МБ ↓</small>';b.dataset.search=(x.title+' '+x.n).toLowerCase();$('remote').append(b);
  b.onclick=()=>{say('Загрузка IKEA '+x.title+' · '+x.mb+' МБ',0);beginAdd(x.id)}
 }
 $('import').onclick=()=>$('model').click();
 for(const x of catalog){
  const b=document.createElement('button');b.className='tile';b.innerHTML='<img alt="">'+x.name;b.dataset.search=(x.name+' '+x.category).toLowerCase();$('tiles').append(b);
  b.onclick=()=>beginAdd(x.id,$('tone').value);
  if(thumbs.has(x.id))b.firstChild.src=thumbs.get(x.id)
 }
 $('filter').oninput=e=>{const q=e.target.value.toLowerCase();$$('#tiles button,#remote button').forEach(b=>b.hidden=!(b.dataset.search+' '+(b.parentNode.id==='remote'?'ikea':'')).includes(q));$('ikea').open=!!q&&$$('#remote button').some(b=>!b.hidden)};
 if(thumbs.size<catalog.length)drawThumbs()
}
let previewRenderer,loadId=0;
async function drawThumbs(){
 const r=previewRenderer??=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});r.setSize(230,160);
 const sc=new T.Scene(),camera=new T.OrthographicCamera(-1.43,1.43,1,-1,.01,35);
 sc.environment=scene.environment;sc.environmentIntensity=.5;sc.add(new T.HemisphereLight(0xfffaf5,0xcac0b2,1.28));let l=new T.DirectionalLight(0xfff9eb,1.8);l.position.set(1,4,2);sc.add(l);
 for(const [i,x] of catalog.entries()){
  if(tab!=='objects')break;if(thumbs.has(x.id))continue;
  const g=x.build(),box=new T.Box3().setFromObject(g),c=box.getCenter(V()),s=box.getSize(V());
  g.position.sub(c);camera.position.set(4,2.4,6);camera.lookAt(0,0,0);camera.zoom=1.6/Math.max(s.y+.34*s.z,.79*(s.x+s.z*.64));camera.updateProjectionMatrix();sc.add(g);
  r.render(sc,camera);const src=r.domElement.toDataURL();thumbs.set(x.id,src);$('#tiles'.slice(1)).children[i].firstChild.src=src;sc.remove(g);g.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose()}});
  await new Promise(requestAnimationFrame)
 }
}
async function make(id,key,layer,tint,file){
 const x=catalog.find(c=>c.id===id);let g,name,kind,boxes;
 const remote=ikea.find(x=>x.id===id);
 if(id==='glb'||remote){
  if(!remote&&!/^data:[^,]*;base64,/.test(file))throw Error('Ожидался файл GLB');
  const bytes=remote?await fetchIkea(remote):Uint8Array.from(atob(file.split(',')[1]),c=>c.charCodeAt(0));
  const dv=new DataView(bytes.buffer);if(dv.getUint32(0,true)!==0x46546c67)throw Error('Проверьте GLB');
  const meta=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+dv.getUint32(12,true))));
  if([...(meta.images||[]),...(meta.buffers||[])].some(a=>a.uri&&!a.uri.startsWith('data:')))throw Error('Нужен автономный GLB с текстурами внутри');
  const manager=new T.LoadingManager();manager.setURLModifier(u=>{if(!/^(blob|data):/.test(u))throw Error('Внешняя ссылка в модели');return u});
  const obj=(await new GLTFLoader(manager).parseAsync(bytes.buffer,'')).scene;
  let b=new T.Box3().setFromObject(obj);const d=b.getSize(V());const factor=Math.min(1,2.35/Math.max(...d.toArray()));obj.scale.multiplyScalar(factor);b.setFromObject(obj);const center=b.getCenter(V());center.y=b.min.y;obj.position.sub(center);g=new T.Group();g.add(obj);name=remote?'IKEA '+remote.title:'Своя модель';kind='furniture';
  if(remote?.title==='LACK'){
   boxes=[{s:[.55,.05,.55],c:[0,.424,0]}];for(let x of [-.25,.25])for(let z of [-.25,.25])boxes.push({s:[.05,.399,.05],c:[x,.1995,z]})
  }
 }else if(x){g=x.build(tint);name=x.name;kind=x.kind;boxes=g.userData.boxes}else throw Error('Нет модели в каталоге');
 const dim=new T.Box3().setFromObject(g).getSize(V()).toArray();if(!valid(dim,3)||Math.max(...dim)<.002)throw Error('Пустая модель');
 g.userData.meta={id:key,custom:id,layer,tint,file,dim,kind,name,boxes:boxes||[{s:dim,c:[0,dim[1]/2,0]}]};return g
}
async function beginAdd(id,tint=null,file=null){
 try{const req=++loadId,g=await make(id,'user-'+crypto.randomUUID(),mode,tint,file);if(req!==loadId||g.userData.meta.layer!==mode)return;close();pending=g;say('Нажмите на свободную поверхность · Esc отменяет',0)}
 catch(e){say(e.message)}
}
function safe(g,pos,q){
 const m=g.userData.meta;
 if(pos.x<0||pos.z>0||pos.x>10.743||pos.z< -7.58||(pos.z< -6.47&&(pos.x<4.2||pos.x>9.6)))return false;
 return phy.canPlace(m.id,pos,q)
}
function release(g){
 const m=g.userData.meta;
 if(m.kind==='mount'){physical(g);return}
 phy.release(m.id);frameOn=performance.now()+3600;dirty=true
}
function edit(g){
 outline(g);const m=g.userData.meta,dim=m.dim.map((v,i)=>Math.round(v*g.scale.getComponent(i)*100));
 show('edit',m.name,'<p>'+[dim[0],dim[2],dim[1]].join(' × ')+' см &nbsp;·&nbsp; Ш × Г × В</p><div class="row"><button id="left">↶ 15°</button><button id="right">↷ 15°</button></div><div class="row"><button id="raise">↑ 20 см</button><button id="drop">Опустить</button></div>'+(m.custom?'<div class="row"><button id="smaller">− 10 %</button><button id="larger">+ 10 %</button></div>':'')+'<p>Стрелки меняют положение, кольца вращают. «Опустить» включает гравитацию. При перетаскивании за сам предмет колесо меняет высоту.</p><button class="danger full soft" id="erase">Убрать предмет</button>');
 $('left').onclick=()=>rotate(15);$('right').onclick=()=>rotate(-15);
 $('erase').onclick=()=>{commit();m.deleted=true;physical(g);close();refresh()};
 $('raise').onclick=()=>{const p=g.position.clone();p.y+=.2;if(!safe(g,p,g.quaternion))return say('Недостаточно места');commit();g.position.copy(p);physical(g);dirty=true};
 $('drop').onclick=()=>{commit();physical(g,true);phy.grab(m.id);phy.release(m.id);frameOn=performance.now()+3500};
 if(m.custom)for(const [id,k] of [['smaller',.9],['larger',1.1]])$(id).onclick=()=>{
  const orig=snapshot();g.scale.multiplyScalar(k);physical(g);
  if(!safe(g,g.position,g.quaternion)){g.scale.divideScalar(k);physical(g);return say('Недостаточно места')}
  commit(orig);edit(g)
 }
}
function rotate(a){
 if(!selection||drag?.viaGizmo)return;const g=selection,q=g.quaternion.clone().premultiply(Q().setFromAxisAngle(Y,rad*a));
 if(!safe(g,g.position,q))return say('Поворот заблокирован другим предметом');
 if(drag?.move){drag.rot+=a*rad;phy.pose(g.name===undefined?'':g.userData.meta.id,g.position,q)}
 else{commit();g.quaternion.copy(q);physical(g)}dirty=true
}
function door(g){
 const m=g.userData.meta,turn=Math.abs(headingOf(g)-m.opened)<.01?m.closed:m.opened;
 const q=Q().setFromAxisAngle(Y,turn);
 if(!phy.canPlace(m.id,g.position,q))return say('Дверь заблокирована');
 if(tweens.has(g))return;
 const initial=g.quaternion.clone();
 for(let i=1;i<10;i++)if(!phy.canPlace(m.id,g.position,initial.clone().slerp(q,i/10)))return say('На пути двери есть препятствие');
 commit();tween(g,590,k=>{g.quaternion.slerpQuaternions(initial,q,k);phy.pose(m.id,g.position,g.quaternion)})
}
function surface(e,g){
 const m=g.userData.meta;
 for(const h of hits(e,g)){
  const owner=sceneItems.get(h.object.userData.owner).userData.meta;
  if(owner.flag==='ceiling'||owner.flag==='trim'||owner.flag==='outside')continue;
  const n=normals(h);if(n.dot(ray.ray.direction)>0)n.negate();
  if(n.y>.72&&(owner.flag==='floor'||owner.kind!=='static'||owner.name.includes('подоконник')))return [h.point,n];
  if(walk&&owner.flag!=='floor'&&h.distance>1)return null
 }return null
}
function moveAt(e){
 const g=drag.g,m=g.userData.meta,t=surface(e,g);
 let ok=false;
 if(t){
  const [p,n]=t;p.addScaledVector(n,.002);p.y+=drag.lift+(e.shiftKey?.42:0);
  const q=Q().setFromUnitVectors(Y,n).multiply(Q().setFromAxisAngle(Y,drag.rot));
  ok=safe(g,p,q);
  if(ok){phy.pose(m.id,p,q);drag.valid=true}
 }

 if(!ok)say('Нет места · выберите свободную поверхность',1100);
 else if(drag.lift||e.shiftKey)say('Подъём '+Math.round((drag.lift+(e.shiftKey?.42:0))*100)+' см',800);
 dirty=true
}
function addAt(e){
 const g=pending,m=g.userData.meta,t=surface(e,g);if(!t)return say('Укажите свободную поверхность');
 const [p,n]=t;p.addScaledVector(n,.002);const q=Q().setFromUnitVectors(Y,n);g.position.copy(p);g.quaternion.copy(q);
 physical(g,true);phy.grab(m.id);
 if(!safe(g,p,q)){phy.remove(m.id);return say('Здесь недостаточно места. Выберите другую точку')}
 commit();pending=null;addScene(g,m);release(g);edit(g);say('Предмет добавлен')
}
const pointers=new Map();
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
 if(!ready||flight)return;staged=null;clearHover();canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);
 if(pointers.size>1){endDrag(null,true);return}
 const h=hits(e)[0],g=h?sceneItems.get(h.object.userData.owner):null,m=g?.userData.meta;
 if(selection&&!pending&&!e.button&&gizmo.start(ray,cam)){
  drag={viaGizmo:true,before:snapshot(),g:selection};physical(selection);return
 }
 drag={x:e.clientX,y:e.clientY,button:e.button||e.ctrlKey,h,g,can:!pending&&!e.button&&m&&!['door','static'].includes(m.kind)&&(!walk||selection===g),lift:0,rot:g?headingOf(g):0}
};
function pan(dx,dy){
 const k=(mapCam.top-mapCam.bottom)/innerHeight;aim.x+=k*(-dx*Math.cos(yaw)+dy*Math.sin(yaw));aim.z+=k*(dx*Math.sin(yaw)+dy*Math.cos(yaw));frame()
}
canvas.onpointerleave=()=>{if(!drag&&!hovering)clearHover()};
canvas.onpointermove=e=>{
 const x=e.clientX,y=e.clientY,prev=pointers.get(e.pointerId);if(!prev){staged=e;return}
 if(drag?.viaGizmo){
  ray.setFromCamera({x:x/innerWidth*2-1,y:1-y/innerHeight*2},cam);
  const p=gizmo.move(ray,cam),g=drag.g;if(!p)return;
  if(!safe(g,p.position,p.quaternion)){say('Движение ограничено препятствием',900);return}
  phy.pose(g.userData.meta.id,p.position,p.quaternion);drag.moved=true;dirty=true;return
 }
 pointers.set(e.pointerId,[x,y]);
 if(pointers.size===2&&!walk){
  const [ax,ay]=[...pointers.entries()].find(([k])=>k!==e.pointerId)[1];
  scaleView(Math.hypot(ax-x,ay-y)/Math.max(1,Math.hypot(ax-prev[0],ay-prev[1])));pan((x-prev[0])/2,(y-prev[1])/2);return
 }
 if(!drag)return;
 const dx=x-prev[0],dy=y-prev[1];
 if(!drag.moved&&Math.hypot(x-drag.x,y-drag.y)<5)return;
 drag.moved=true;
 if(drag.can){
  const g=drag.g;
  if(!drag.move){drag.before=snapshot();hide();outline(g);physical(g,true);phy.grab(g.userData.meta.id);drag.move=true}
  moveAt(e)
 }else if(walk){heading-=dx*.004;pitch=clamp(pitch-dy*.004,-1.47,1.47);frame()}
 else if(drag.button||e.shiftKey)pan(dx,dy);
 else{yaw-=dx*.007;tilt=clamp(tilt+dy*.006,.22,1.57075);frame()}
};
function endDrag(e,cancel=false){
 if(!drag)return;
 const {move,g,h,before,moved,button}=drag;const d=drag;drag=null;
 if(d.viaGizmo){
  gizmo.end();if(cancel){const state=before.objects.find(x=>x.id===g.userData.meta.id);phy.pose(g.userData.meta.id,V(...state.p),Q().fromArray(state.q))}
  else if(moved)commit(before);dirty=true;return
 }
 if(move){
  if(!d.valid||cancel){let state=before.objects.find(x=>x.id===g.userData.meta.id);g.position.fromArray(state.p);g.quaternion.fromArray(state.q);physical(g)}
  else{commit(before);release(g)}
  if(!cancel)edit(g);else close();return
 }
 if(!e||moved||button||cancel)return;
 if(pending)return addAt(e);
 if(walk&&getAction(h)&&h.distance<3.9&&!e.shiftKey)return toggleAction(getAction(h));
 if(g?.userData.meta.kind==='door')return door(g);
 if(h?.object.userData.wall)return walls(h.object.userData.wall);
 if(g&&g.userData.meta.kind!=='static')return edit(g);
 if(tab==='walls')say('Выберите боковую грань стены');else close()
}
canvas.onpointerup=e=>{pointers.delete(e.pointerId);endDrag(e)};
canvas.onpointercancel=e=>{pointers.delete(e.pointerId);endDrag(e,true)};
canvas.addEventListener('wheel',e=>{e.preventDefault();if(drag?.move){drag.lift=clamp(drag.lift-.001*e.deltaY,0,2.4);moveAt(e)}else scaleView(Math.exp(-clamp(e.deltaY,-150,150)*.002))},{passive:false});
addEventListener('keydown',e=>{
 if(e.target.matches('input,select'))return;keys.add(e.code);
 if(e.code==='KeyE'&&hovering&&!e.repeat)toggleAction(hovering);
 if(e.code==='Escape'){loadId++;pending=null;endDrag(null,true);say('');if(tab)close();else if(walk)home()}
 if(e.code==='KeyR'&&selection&&!e.metaKey&&!e.ctrlKey)rotate(15);
 if(e.code==='KeyZ'&&(e.metaKey||e.ctrlKey)){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}
 if(e.code==='Delete'&&$('erase')&&tab==='edit')$('erase').click()
});
addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',()=>keys.clear());
$$('#touch button').forEach(b=>{b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);keys.add(b.dataset.code)};b.onlostpointercapture=()=>keys.delete(b.dataset.code)});
function travel(dt){
 const held=(a,b)=>+(keys.has(a)||keys.has(b));
 const f=held('KeyW','ArrowUp')-held('KeyS','ArrowDown'),s=held('KeyD','ArrowRight')-held('KeyA','ArrowLeft');
 const d=V(s,0,-f).normalize().applyAxisAngle(Y,heading).multiplyScalar(dt*(keys.has('ShiftLeft')?2.45:1.55));
 const next=phy.walk(d);if(!next)return;
 if(next.y<.8||next.y>2.65)return enter(roomIndex);
 if(next.distanceToSquared(eye.position)>1e-8){eye.position.copy(next);if(hovering)clearHover();dirty=true}
}
function toggle(k){
 if(!ready||mode===k)return;commit();pending=null;close();mode=k;flight=null;refresh(true);if(walk)enter(roomIndex);else animateView(cam.clone(),true);
 if(k===2&&!db.items.some(m=>m.level===2))say('Чистовые решения комнат пока в работе')
}
for(const b of $$('[data-mode]'))b.onclick=()=>toggle(+b.dataset.mode);
for(const [id,f] of Object.entries({rooms,layers,objects:library,walls:()=>walls(null),help,sun:lighting}))$(id).onclick=()=>{pending=null;if(tab===id)close();else{resetSelection();f()}};
$('close').onclick=close;$('walk').onclick=()=>walk?home():enter(roomIndex);$('home').onclick=()=>home();$('flat').onclick=()=>home(true);$('minus').onclick=()=>scaleView(.84);$('plus').onclick=()=>scaleView(1.19);
$('photo').onclick=photo;$('save').onclick=()=>download(new Blob([JSON.stringify(snapshot())],{type:'application/json'}),'Квартира-62-2.json');$('open').onclick=()=>$('json').click();
$('json').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
 try{const before=snapshot();await restore(JSON.parse(await f.text()));commit(before);say('Проект открыт')}catch(err){say('Не удалось открыть проект. '+err.message)}};
$('model').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;if(f.size>28e6)return say('Для браузера выберите GLB до 28 МБ');await beginAdd('glb',null,await fileData(f))};
$('undo').onclick=()=>undo(history,future);$('redo').onclick=()=>undo(future,history);
let last=0,hoverFrame=0;
function tick(t){
 const dt=clamp((t-last)/1000,.001,.05);last=t;
 if(staged){hoverAt(staged);staged=null}
 if(flight||tweens.size||drag?.viaGizmo||drag?.move||frameOn>t)renderer.shadowMap.needsUpdate=true;
 if(flight)updateFlight(t);advance(t);
 if((walk&&!flight)||frameOn>t||drag?.move){phy.step(dt);if(walk&&!flight)travel(dt);if(frameOn>t)dirty=true}
 if((selection||wall||hovering||tab==="door")&&t-hoverFrame>66){dirty=true;hoverFrame=t}
 if(dirty){draw(t);dirty=false}
 requestAnimationFrame(tick)
}
async function modelData(){
 const r=await fetch('./mesh.bin?v=22');if(!r.ok)throw Error('Геометрия · HTTP '+r.status);
 if(!r.body?.getReader)return r.arrayBuffer();
 const total=Number(r.headers.get('Content-Length')),bar=$('progressBar'),reader=r.body.getReader(),pieces=[];
 let size=0;
 while(true){
  const {done,value}=await reader.read();if(done)break;
  size+=value.byteLength;pieces.push(value);
  if(total>0)bar.value=Math.min(.99,size/total);
  $('status').textContent='Загружено '+(size/1048576).toFixed(1).replace('.',',')+' МБ'+(total>0?' · '+Math.floor(100*bar.value)+' %':'')
 }
 bar.value=1;$('status').textContent='Подготавливаем сцену';
 return new Blob(pieces).arrayBuffer()
}
async function start(){
 $('status').textContent='Загружаем модель';

 const [info,raw,engine]=await Promise.all([fetch('./scene.json?v=22').then(r=>{if(!r.ok)throw Error('Сцена · HTTP '+r.status);return r.json()}).then(info=>{
  for(const name of new Set(Object.values(info.mats).map(o=>o.t).filter(Boolean)))texture(jpg(name));
  return info
 }),modelData(),createPhysics()]);
 phy=engine;db=info;$('status').textContent='Готовим материалы и физику';
 const buf=new Uint8Array(raw)[0]===31?await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():raw;
 materialLibrary();addChannels(mats,()=>dirty=true);
 for(const m of db.items){
  const g=new T.Group();g.position.fromArray(m.pos);
  assembly(g,m,p=>buildMesh(buf,p));addScene(g,m)
 }
 const fixed=new T.Group();phy.add('foundation',fixed,[{c:[5.16,-.095,-3.69],s:[11.37,.19,8.2]},{c:[5.16,2.79,-3.69],s:[11.37,.18,8.2]},{c:[7.89,1.24,-7.85],s:[1.13,2.5,.04]}]);
 const requested=new URLSearchParams(location.search).get('room');
 const startRoom=requested!==null&&/^\d+$/.test(requested)&&Number(requested)<views.length?Number(requested):-1;
 if(startRoom>=0)mode=2;
 refresh(true);ready=true;if(startRoom>=0)enter(startRoom);draw();$('loading').hidden=true;requestAnimationFrame(tick);
}
$('retry').onclick=()=>location.reload();
start().catch(e=>{console.error(e);$('progressBar').hidden=true;$('retry').hidden=false;$('status').textContent='Ошибка загрузки. '+e.message});
