import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

type Operation={file:string;line:number;kind:'table'|'rpc'|'billing-action';name:string;operations:string[]};
const entries:Operation[]=[];
const mutations=new Set(['insert','update','upsert','delete']);
function inspect(filename:string){
 const source=ts.createSourceFile(filename,fs.readFileSync(filename,'utf8'),ts.ScriptTarget.Latest,true,filename.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
 function visit(node:ts.Node){
  if(ts.isCallExpression(node)&&node.arguments.length&&ts.isStringLiteral(node.arguments[0])){
   const name=node.arguments[0].text;
   const base={file:filename.replaceAll(path.sep,'/'),line:source.getLineAndCharacterOfPosition(node.getStart()).line+1,name};
   if(ts.isPropertyAccessExpression(node.expression)&&node.expression.expression.getText(source)==='supabase'){
    const operation=node.expression.name.text;
    if(operation==='from'){
     let cursor:ts.Node=node;const operations:string[]=[];
     while(cursor.parent&&ts.isPropertyAccessExpression(cursor.parent)&&cursor.parent.expression===cursor&&cursor.parent.parent&&ts.isCallExpression(cursor.parent.parent)){
      operations.push(cursor.parent.name.text);cursor=cursor.parent.parent;
     }
     entries.push({...base,kind:'table',operations});
    }else if(operation==='rpc')entries.push({...base,kind:'rpc',operations:[]});
   }else if(ts.isIdentifier(node.expression)&&node.expression.text==='callApi')entries.push({...base,kind:'billing-action',operations:[]});
  }
  ts.forEachChild(node,visit);
 }
 visit(source);
}
const roots=['portal-ui','components/portal'];
function inspectTree(directory:string){for(const item of fs.readdirSync(directory,{withFileTypes:true})){
 const file=path.join(directory,item.name);if(item.isDirectory())inspectTree(file);else if(/\.tsx?$/.test(file))inspect(file);
}}
roots.forEach(inspectTree);inspect('services/portalApi.ts');
const tables=[...new Set(entries.filter(item=>item.kind==='table').map(item=>item.name))].sort();
const writes=entries.filter(item=>item.kind==='table'&&item.operations.some(method=>mutations.has(method)));
const rpcs=[...new Set(entries.filter(item=>item.kind==='rpc').map(item=>item.name))].sort();
const billingActions=entries.filter(item=>item.kind==='billing-action').map(item=>item.name);
const summary={tableCount:tables.length,directWriteSites:writes.length,rpcCount:rpcs.length,billingActionCount:billingActions.length};
const report={checkedAt:new Date().toISOString(),summary,tables,rpcs,billingActions,writes,entries,
 limitations:['Inventário estático de chamadas diretas e literais em portal-ui, components/portal e services/portalApi.ts; aliases, nomes dinâmicos e outros módulos exigem inspeção adicional.','A presença de uma operação não comprova que ela funciona, está acessível ou foi autorizada.']};
const directory=path.resolve('..','artifacts','security-validation');fs.mkdirSync(directory,{recursive:true});
fs.writeFileSync(path.join(directory,'portal-contracts.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({summary,tables,rpcs,billingActions},null,2));
