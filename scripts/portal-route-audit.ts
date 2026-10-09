import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {loadEnv} from 'vite';
import {resolveLocalApiRoute} from '../server/dev/viteLocalApiPlugin.js';

// Static inventory: no calls to legacy payment, signup or messaging endpoints.
const root=process.cwd();
const env={...loadEnv('development',root,''),...process.env};
const references:{file:string;line:number;route:string;handler:string|null}[]=[];
function scan(directory:string){
 for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
  const filename=path.join(directory,entry.name);
  if(entry.isDirectory()){scan(filename);continue;}
  if(!/\.tsx?$/.test(filename))continue;
  const source=ts.createSourceFile(filename,fs.readFileSync(filename,'utf8'),ts.ScriptTarget.Latest,true,filename.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  function visit(node:ts.Node){
   if((ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))&&node.text.startsWith('/api/')){
    const route=resolveLocalApiRoute(root,node.text);
    references.push({file:path.relative(root,filename).replaceAll(path.sep,'/'),line:source.getLineAndCharacterOfPosition(node.getStart()).line+1,
     route:node.text,handler:route?path.relative(root,route.filePath).replaceAll(path.sep,'/'):null});
   }
   ts.forEachChild(node,visit);
  }
  visit(source);
 }
}
scan(path.join(root,'portal-ui'));
scan(path.join(root,'components','portal'));
// Portal service functions are also part of the active API contract.
const portalServices=path.join(root,'services','portalApi.ts');
const portalText=fs.readFileSync(portalServices,'utf8');
for(const match of portalText.matchAll(/['"](\/api\/[^'"]+)['"]/g)){
  const route=resolveLocalApiRoute(root,match[1]);
  references.push({file:'services/portalApi.ts',line:portalText.slice(0,match.index).split('\n').length,route:match[1],handler:route?path.relative(root,route.filePath).replaceAll(path.sep,'/'):null});
}
const missing=references.filter(reference=>!reference.handler);
const report={checkedAt:new Date().toISOString(),configuredExternalApiBase:Boolean(env.VITE_API_BASE_URL),
 references,missingPaths:[...new Set(missing.map(reference=>reference.route.split('?')[0]))],
 limitations:['Inventário de literais e resolução de arquivos/rewrites neste repositório; não comprova comportamento, autenticação ou autorização dos handlers encontrados.','Rotas dinâmicas e serviços hospedados separadamente precisam de validação integrada adicional.']};
const directory=path.resolve('..','artifacts','security-validation');fs.mkdirSync(directory,{recursive:true});
fs.writeFileSync(path.join(directory,'portal-routes.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
if(missing.length){console.error('FAIL portal still references API routes without handlers in this repository');process.exitCode=1;}
