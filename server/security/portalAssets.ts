import { randomUUID } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { getSupabaseServerClient } from '../supabase/serverClient.js';
import { RequestSecurityError } from '../http/requestSecurity.js';

const MAX_PIXELS=20_000_000;
const invalidImage=()=>new RequestSecurityError(400,'Imagem inválida ou com recursos externos.');
function rasterFormat(bytes: Buffer) {
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
  if(bytes.length>=3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255)return 'jpeg';
  if(bytes.length>=12 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP')return 'webp';
  return null;
}

async function validateSvg(bytes: Buffer) {
  if(!isUtf8(bytes) || bytes.includes(0))throw invalidImage();
  const svg=bytes.toString('utf8');
  if(/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(svg))throw invalidImage();
  const {DOMParser}=await import('@xmldom/xmldom');
  const fail=()=>{throw invalidImage();};
  const document=new DOMParser({errorHandler:{warning:fail,error:fail,fatalError:fail}}).parseFromString(svg,'image/svg+xml');
  if(document.documentElement?.localName!=='svg')throw invalidImage();
  const embedded: Buffer[]=[];
  let count=0;
  const checkCss=(value: string)=>{
    if(/\\|@import|@font-face/i.test(value))throw invalidImage();
    for(const match of value.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)){
      if(!match[2].trim().startsWith('#'))throw invalidImage();
    }
  };
  const scan=(node: Node)=>{
    if(++count>20_000)throw invalidImage();
    if(node.nodeType===1){
      const element=node as Element;
      if(['script','foreignobject'].includes(element.localName.toLowerCase()))throw invalidImage();
      if(element.localName.toLowerCase()==='style')checkCss(element.textContent || '');
      for(let i=0;i<element.attributes.length;i++){
        const attribute=element.attributes.item(i)!;
        if(attribute.localName.toLowerCase()==='base')throw invalidImage();
        checkCss(attribute.value);
        if(!['href','src'].includes(attribute.localName.toLowerCase()) || !attribute.value || attribute.value.startsWith('#'))continue;
        const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(attribute.value);
        if(!match || embedded.length>=20)throw invalidImage();
        const image=Buffer.from(match[2],'base64');
        if(rasterFormat(image)!==match[1])throw invalidImage();
        embedded.push(image);
      }
    }
    for(let child=node.firstChild;child;child=child.nextSibling)scan(child);
  };
  scan(document.documentElement);
  if(embedded.length){
    const {default:sharp}=await import('sharp');let pixels=0;
    for(const image of embedded){
      const metadata=await sharp(image,{limitInputPixels:MAX_PIXELS}).metadata();
      pixels+=(metadata.width||0)*(metadata.height||0);
      if(!metadata.width || !metadata.height || pixels>MAX_PIXELS)throw invalidImage();
    }
  }
}

/** Admin-only caller; public interface assets are rasterized before publication. */
export async function uploadPortalAsset(value: unknown) {
  if (typeof value !== 'string' || value.length > 1_400_000 || !/^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(value)) throw new RequestSecurityError(400,'Imagem inválida ou muito grande.');
  const bytes=Buffer.from(value.split(',')[1],'base64');
  let png:Buffer;
  try {
    if(value.startsWith('data:image/svg+xml'))await validateSvg(bytes);
    else if(!rasterFormat(bytes))throw invalidImage();
    const {default:sharp}=await import('sharp');
    png=await sharp(bytes,{limitInputPixels:MAX_PIXELS}).rotate().resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true}).png().toBuffer();
  }
  catch { throw new RequestSecurityError(400,'Não foi possível ler a imagem.'); }
  const db=getSupabaseServerClient(),storagePath='portal/'+randomUUID()+'.png';
  const {error}=await db.storage.from('store-assets').upload(storagePath,png,{contentType:'image/png',upsert:false});
  if(error)throw new RequestSecurityError(503,'Armazenamento temporariamente indisponível.');
  const {data}=db.storage.from('store-assets').getPublicUrl(storagePath);
  return {url:data.publicUrl};
}

/** Bounded media upload; no URL fetching, transcoding, metadata commands or image decoder. */
export async function uploadPortalVideo(value:unknown) {
  const invalid=()=>new RequestSecurityError(400,'Vídeo inválido. Use MP4 ou WebM de até 3 MB.');
  if(typeof value!=='string'||value.length>4_194_350)throw invalid();
  const match=/^data:video\/(mp4|webm);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match)throw invalid();
  const bytes=Buffer.from(match[2],'base64');
  if(bytes.length<24||bytes.length>3*1024*1024||bytes.toString('base64')!==match[2])throw invalid();
  if(match[1]==='mp4'){
    let offset=0,hasType=false,hasData=false,hasMetadata=false,atoms=0;
    while(offset<bytes.length){
      if(++atoms>10000||offset+8>bytes.length)throw invalid();
      const size=bytes.readUInt32BE(offset),type=bytes.toString('ascii',offset+4,offset+8);
      if(size<8||offset+size>bytes.length)throw invalid();
      if(type==='ftyp'){if(offset!==0||size<16||!/^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|qt  )$/.test(bytes.toString('ascii',offset+8,offset+12)))throw invalid();hasType=true;}
      if(type==='mdat')hasData=size>8;
      if(type==='moov')hasMetadata=size>8;
      offset+=size;
    }
    if(!hasType||!hasData||!hasMetadata)throw invalid();
  }else{
    if(!bytes.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))||!bytes.subarray(0,4096).includes(Buffer.from([0x42,0x82,0x84,0x77,0x65,0x62,0x6d])))throw invalid();
  }
  const db=getSupabaseServerClient(),storagePath='portal/'+randomUUID()+'.'+match[1];
  const {error}=await db.storage.from('store-assets').upload(storagePath,bytes,{contentType:'video/'+match[1],upsert:false});
  if(error)throw new RequestSecurityError(503,'Armazenamento temporariamente indisponível.');
  return {url:db.storage.from('store-assets').getPublicUrl(storagePath).data.publicUrl};
}
