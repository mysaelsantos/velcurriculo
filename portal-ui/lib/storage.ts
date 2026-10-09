export interface PreparedImageUpload {
  file:File|Blob;contentType:string;extension:string;convertedFromSvg:boolean;
}
// Validation and rasterization happen in the authorized API. Do not load an
// unvalidated SVG into a browser image/canvas or write directly to storage.
export async function prepareImageForStorage(file:File|Blob,contentTypeOverride?:string):Promise<PreparedImageUpload> {
  const type=contentTypeOverride||file.type||'image/png';
  const extensions:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/svg+xml':'svg'};
  if(!extensions[type]||file.size>1024*1024)throw new Error('Use PNG, JPEG, WebP ou SVG de até 1 MB.');
  return {file,contentType:type,extension:extensions[type],convertedFromSvg:false};
}
