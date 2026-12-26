import * as T from './three.module.min.js';
const V=(...a)=>new T.Vector3(...a), boxGeo=new T.BoxGeometry(),wood=new T.MeshStandardMaterial({color:0xbba18b,roughness:.61}),liner=new T.MeshStandardMaterial({color:0x443f39,roughness:.7});
function plank(parent,size,center,mat,meta,action){
 const mesh=new T.Mesh(boxGeo,mat);mesh.scale.copy(size);mesh.position.copy(center);mesh.userData={owner:meta.id,action};mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh
}
export function assembly(g,m,build){
 const actions=new Map();
 for(const p of m.parts){
  const o=build(p),spec=p[6];
  if(!spec){g.add(o);continue}
  const [label,x,y,z,angle,ax]=spec;
  let a=actions.get(label);
  if(!a){
   const node=new T.Group();g.add(node);node.name=label;
   a={label,node,shift:V(x,z,-y),angle,axis:ax==='x'?'z':'y',bounds:new T.Box3(),base:V(),anchor:V(),f:0,opened:false};
   actions.set(label,a)
  }
  a.bounds.union(o.geometry.boundingBox);o.userData.action=label;a.node.add(o)
 }
 for(const a of actions.values()){
  const {node,angle,axis,shift,bounds:b,label}=a;
  const c=b.getCenter(V()),d=b.getSize(V()),pivot=a.base.copy(c),handle=a.anchor.copy(c);
  const xFace=d.z>d.x,u=xFace?'z':'x',v=xFace?'x':'z';
  if(angle){
   if(axis==='z'){pivot.y=b.min.y;pivot.x=b.min.x+.029;handle.y=b.max.y-.15;handle.x=b.max.x}
   else{pivot[u]=(angle>0?b.min:b.max)[u];handle[u]=(angle>0?b.max:b.min)[u]-Math.sign(angle)*.055}
  }else if(shift.length()>.02&&d[v]<.10){
   const drawer=a.drawer=new T.Group(),depth=shift.length()-.007;
   const box=(along,out,up,width,length,height,mat)=>{
    let size=V(),pos=V();pos[u]=along;pos[v]=-Math.sign(shift[v])*(out+d[v]*.5);pos.y=up;size[u]=width;size[v]=length;size.y=height;
    plank(drawer,size,pos,mat,m,label)
   };
   const w=d[u]-.038,h=d.y*.62,low=-d.y*.32;
   box(0,depth/2,low,w,depth,.012,liner);
   for(const side of [-1,1])box(side*(w*.5-.006),depth/2,low+h*.5+.006,.012,depth,h,wood);
   box(0,depth-.006,low+h*.5+.006,w-.024,.012,h,wood);
   drawer.visible=false;
  }
  a.hit={s:d.toArray(),c:c.clone().sub(pivot).toArray()};
  handle.sub(pivot);node.position.copy(pivot);
  for(const mesh of node.children)mesh.position.sub(pivot);
  if(a.drawer)node.add(a.drawer)
 }
 g.userData.actions=actions
}
export function adjust(a,t){
 a.f=t;a.node.position.copy(a.base).addScaledVector(a.shift,t);a.node.rotation[a.axis]=t*a.angle;
 if(a.drawer){a.drawer.visible=t>.025;a.drawer.scale[Math.abs(a.shift.x)>0?'x':'z']=Math.max(t,.001)}
 a.node.updateMatrixWorld(true)
}
export function extraBoxes(g){
 const boxes=[];
 for(const a of g.userData.actions?.values()||[]){
  if(a.f<.02)continue;
  const q=a.node.quaternion;
  boxes.push({s:a.hit.s,c:V(...a.hit.c).applyQuaternion(q).add(a.node.position).toArray(),q:q.toArray()});
  if(a.drawer){
   const s=V(...a.hit.s),v=a.shift.x?'x':'z';s[v]=a.shift.length()*a.f;
   boxes.push({s:s.toArray(),c:a.base.clone().addScaledVector(a.shift,.5*a.f).toArray()})
  }
 }
 return boxes
}
