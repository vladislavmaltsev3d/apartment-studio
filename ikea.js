// Download original models on demand. No API credentials, no third-party proxies.
export const ikea=[
 ['LACK_30449908_55x55','LACK','Стол 55 × 55',3],
 ['DALFRED_60155602','DALFRED','Барный табурет',13],
 ['BEKVÄM_30178884','BEKVÄM','Табурет-лестница',43],
 ['BEKVÄM_40463852','BEKVÄM','Табурет-лестница',48],
 ['EKET_70332124_35x25x35','EKET','35 × 25 × 35',15],
 ['EKET_00333947_70x35x35','EKET','70 × 35 × 35',69]
].map(([code,title,n,mb])=>({id:'ikea-'+code,code,title,n,mb}));
const buffers=new Map();
export async function fetchIkea(model){
 const code=encodeURIComponent(model.code);
 if(!buffers.has(code)){
  const r=await fetch('https://raw.githubusercontent.com/IKEA/IKEA3DAssemblyDataset/2c3f453a7ed7e3a056939ecca6a888ccfaf5695c/Dataset/'+code+'/glTF_glb/'+code+'.glb',{credentials:'omit'});
  if(!r.ok)throw Error('Модель IKEA сейчас недоступна');
  buffers.set(code,new Uint8Array(await r.arrayBuffer()))
 }
 return buffers.get(code)
}
