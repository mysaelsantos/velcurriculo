import assert from 'node:assert/strict';
import sharp from 'sharp';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-token';process.env.NODE_ENV='test';
let uploads=0;const images:Buffer[]=[];
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
 const url=new URL(String(input));
 assert(url.pathname.startsWith('/storage/v1/object/store-assets/'),'Unexpected external request');
 uploads++;
 images.push(Buffer.from(await new Response(init.body as BodyInit).arrayBuffer()));
 return new Response(JSON.stringify({Key:'controlled'}),{status:200,headers:{'content-type':'application/json'}});
}) as typeof fetch;
const {uploadPortalAsset,uploadPortalVideo}=await import('../server/security/portalAssets.js');
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="blue"/></svg>';
const encoded=Buffer.from(svg).toString('base64');
await assert.rejects(()=>uploadPortalAsset('data:image/png;base64,'+encoded),(error:any)=>error.status===400,'SVG cannot bypass SVG validation by claiming PNG');
assert.equal(uploads,0);
for(const format of ['png','jpeg','webp'] as const){
 const image=await sharp({create:{width:12,height:8,channels:3,background:'#002e9e'}}).toFormat(format).toBuffer();
 const result=await uploadPortalAsset(`data:image/${format};base64,${image.toString('base64')}`);
 assert(result.url.endsWith('.png'));const metadata=await sharp(images.at(-1)!).metadata();assert.equal(metadata.format,'png');assert.equal(metadata.width,12);
}
await uploadPortalAsset('data:image/svg+xml;base64,'+encoded);
assert.equal((await sharp(images.at(-1)!).metadata()).format,'png');
const gradient=svg.replace('<rect','<defs><linearGradient id="public-gradient"><stop stop-color="blue"/><stop offset="1" stop-color="green"/></linearGradient></defs><rect').replace('fill="blue"','fill="url( #public-gradient )"');
await uploadPortalAsset('data:image/svg+xml;base64,'+Buffer.from(gradient).toString('base64'));
const embedded=await sharp({create:{width:2,height:2,channels:3,background:'blue'}}).png().toBuffer();
const withImage=svg.replace('<rect','<image width="2" height="2" href="data:image/png;base64,'+embedded.toString('base64')+'"/><rect');
await uploadPortalAsset('data:image/svg+xml;base64,'+Buffer.from(withImage).toString('base64'));
const before=uploads;
for(const text of [svg.replace('<rect','<image href="file:///controlled/never-read.png"/><rect'),
 svg.replace('<rect','<image href="data:image/svg+xml;base64,'+encoded+'"/><rect'),
 '<?xml-stylesheet href="https://controlled.invalid/never-requested.css"?>'+svg,
 '<!DOCTYPE svg [<!ENTITY controlled "expanded">]>'+svg,
 svg.replace('<rect','<style>@&#105;mport "https://controlled.invalid/never-requested.css";</style><rect'),
 svg.replace('<rect','<style>rect{fill:u\\72l(https://controlled.invalid/never-requested.png)}</style><rect'),
 svg.replace('<rect','<image href="data:image/png;base64,'+encoded+'"/><rect'),
 svg.replace('width="20"','xml:base="https://controlled.invalid/never-requested/" width="20"'),
 svg.replace('fill="blue"','fill="url(&#x66;ile:///controlled/never-read.png)"')]) {
 await assert.rejects(()=>uploadPortalAsset('data:image/svg+xml;base64,'+Buffer.from(text).toString('base64')),(error:any)=>error.status===400);
}
await assert.rejects(()=>uploadPortalAsset('data:image/svg+xml;base64,'+Buffer.from(svg,'utf16le').toString('base64')),(error:any)=>error.status===400);
await assert.rejects(()=>uploadPortalAsset('data:image/png;base64,Zm9yZ2Vk'),(error:any)=>error.status===400);
assert.equal(uploads,before,'Invalid images never reach storage');
console.log('portal-assets: MIME bypass, PNG/JPEG/WebP/SVG conversion, external/nested resources, encoding and invalid bytes PASS');
const atom=(type:string,payload:Buffer)=>{const header=Buffer.alloc(8);header.writeUInt32BE(8+payload.length);header.write(type,4,'ascii');return Buffer.concat([header,payload]);};
const video=Buffer.concat([atom('ftyp',Buffer.from('isom0000')),atom('moov',Buffer.alloc(16)),atom('mdat',Buffer.alloc(16))]);
await uploadPortalVideo('data:video/mp4;base64,'+video.toString('base64'));
const videoUploads=uploads;
for(const value of ['data:video/mp4;base64,'+Buffer.from('<script>forged</script>').toString('base64'),
 'data:video/webm;base64,'+video.toString('base64'),'data:video/mp4;base64,'+video.subarray(0,20).toString('base64'),
 'data:video/mp4;base64,'+Buffer.alloc(3*1024*1024+1).toString('base64')])await assert.rejects(()=>uploadPortalVideo(value),(error:any)=>error.status===400);
assert.equal(uploads,videoUploads,'Invalid or excessive video never reaches storage');
console.log('PASS bounded video container upload, invalid type/truncation/size denial; no transcoding or external fetching');
