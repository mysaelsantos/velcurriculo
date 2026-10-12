import {unzipSync,strFromU8} from 'fflate';
import {DOMParser} from '@xmldom/xmldom';
/** Read external hyperlink relationships only; never load a relationship target. */
export function docxHyperlinks(buffer:ArrayBuffer):string[] {
 try{
  let bytes=0,parts=0;const files=unzipSync(new Uint8Array(buffer),{filter:entry=>{
   if(!/^word\/(?:_rels\/)?(?:document|header\d+|footer\d+)\.xml(?:\.rels)?$/.test(entry.name)||entry.originalSize>2_000_000||parts>=32||bytes+entry.originalSize>8_000_000)return false;
   bytes+=entry.originalSize;parts++;return true;
  }});
  const links:string[]=[];
  for(const name of Object.keys(files).filter(n=>!n.includes('/_rels/'))){
   const xml=strFromU8(files[name]);if(/<!DOCTYPE|<!ENTITY/i.test(xml))continue;
   const part=new DOMParser().parseFromString(xml,'application/xml');
   const referenced=new Set(Array.from(part.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','hyperlink')).map(n=>n.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')));
   const rels=files['word/_rels/'+name.split('/').at(-1)+'.rels'];
   if(rels){const relXml=strFromU8(rels);if(!/<!DOCTYPE|<!ENTITY/i.test(relXml)){
    const doc=new DOMParser().parseFromString(relXml,'application/xml');
    links.push(...Array.from(doc.getElementsByTagName('Relationship')).filter(n=>referenced.has(n.getAttribute('Id'))&&n.getAttribute('TargetMode')==='External'&&n.getAttribute('Type')?.endsWith('/hyperlink')).map(n=>n.getAttribute('Target')||''));
   }}
   const word='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
   const readInstruction=(instruction:string)=>{
    const m=instruction.match(/^\s*HYPERLINK\s+(?:"(https?:\/\/[^"\s]+)"|(https?:\/\/[^\s"]+))/i);
    if(m)links.push(m[1]||m[2]);
   };
   // Instructions can be split across runs. Scope each complex field so unrelated
   // fields, displayed text and nested results cannot be joined into a URL.
   const stack:Array<{instruction:string;reading:boolean}>=[];
   for(const n of Array.from(part.getElementsByTagNameNS(word,'*'))){
    if(n.localName==='fldSimple')readInstruction(n.getAttributeNS(word,'instr')||'');
    else if(n.localName==='fldChar'){
     const type=n.getAttributeNS(word,'fldCharType');
     if(type==='begin')stack.push({instruction:'',reading:true});
     else if(type==='separate'&&stack.length)stack.at(-1)!.reading=false;
     else if(type==='end'){const field=stack.pop();if(field)readInstruction(field.instruction);}
    }else if(n.localName==='instrText'){
     const field=stack.at(-1);if(field?.reading)field.instruction=(field.instruction+(n.textContent||'')).slice(0,8192);
    }
   }
  }
  return [...new Set(links.filter(url=>/^https?:\/\//i.test(url)&&url.length<=2048&&!/[\s<>]/.test(url)))].slice(0,64);
 }catch{return [];}
}
