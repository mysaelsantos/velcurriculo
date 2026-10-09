import type {ResumeData} from '../types';
import {readProfileResponse,ProfileRequestError} from './profileAccess';

async function request(route:string,body:unknown,signal?:AbortSignal){
 return fetch('/api/profile?route='+route,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
}
export type WorkspaceEntry={expiresAt:number};
export async function tryWorkspaceEntry(entry:string):Promise<WorkspaceEntry|null>{
 if(!/^\d{6}$/.test(entry))return null;
 const response=await request('workspace-entry',{entry});
 if(response.status===404)return null;
 const result=await readProfileResponse<WorkspaceEntry>(response);
 if(!Number.isFinite(result.expiresAt)||result.expiresAt<=Date.now())throw new Error('Acesso indisponível.');
 return {expiresAt:result.expiresAt};
}
export async function exportWorkspace(resume:ResumeData,format:'pdf'|'docx'|'png'|'json',signal?:AbortSignal){
 return readProfileResponse<{json?:string;files?:Array<{fileName:string;downloadUrl:string}>}>(await request('workspace-export',{resume,format},signal));
}
export async function shareWorkspaceResume(resume:ResumeData,signal?:AbortSignal){
 const result=await readProfileResponse<{url:string;expiresAt:string}>(await request('workspace-share',{resume},signal));
 if(!result||typeof result.url!=='string'||typeof result.expiresAt!=='string'||!Number.isFinite(Date.parse(result.expiresAt)))throw new Error('Link indisponível.');
 let url:URL;try{url=new URL(result.url);}catch{throw new Error('Link indisponível.');}
 const local=typeof window!=='undefined'&&url.origin===window.location.origin&&url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname);
 if((url.origin!=='https://velcurriculo.com.br'&&!local)||url.username||url.password||url.pathname!=='/'||url.search!=='?ui=vel'||!/^#continuar=[A-Za-z0-9_-]{32}$/.test(url.hash))throw new Error('Link indisponível.');
 return result;
}
export async function saveWorkspaceFiles(files:Array<{fileName:string;downloadUrl:string}>,signal?:AbortSignal){
 if(!Array.isArray(files)||!files.length||files.length>100||files.some(f=>!f||typeof f.fileName!=='string'||typeof f.downloadUrl!=='string'))throw new Error('Arquivo indisponível.');
 const downloaded=await Promise.all(files.map(async f=>{const response=await fetch(f.downloadUrl,{signal});if(!response.ok)throw new Error('Não foi possível baixar o arquivo.');return {name:f.fileName,blob:await response.blob()};}));
 let {blob,name}=downloaded[0];
 if(downloaded.length>1){const {zipSync}=await import('fflate');const entries=await Promise.all(downloaded.map(async f=>[f.name,new Uint8Array(await f.blob.arrayBuffer())] as const));blob=new Blob([zipSync(Object.fromEntries(entries))],{type:'application/zip'});name=name.replace(/\.png$/i,'')+'.zip';}
 signal?.throwIfAborted();const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function workspaceSessionExpired(error:unknown){return error instanceof ProfileRequestError&&[401,403].includes(error.status);}
