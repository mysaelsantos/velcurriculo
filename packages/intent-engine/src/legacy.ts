import type { InterpretResult } from './index.js';
import type { VelEdit } from '../../../shared/velChatEdits.js';
/** v1 clients receive only their closed operations and three legacy levels. */
export function toLegacyResult(result:InterpretResult<VelEdit>):InterpretResult<VelEdit> {
  if(result.control==='undo')return {version:'vel-resume-1',segments:[{text:'',kind:'clarify',target:result.controlTarget?.split('.')[0],operations:[],evidence:'rule',reason:'Esse pedido exige um cliente com protocolo v2. Use o botão Desfazer da alteração correspondente.'}]};
  return {version:'vel-resume-1',segments:result.segments.map(({text,kind,target,operations,evidence,similarity,reason})=>{
    const incompatible=target==='collections'||operations.some(op=>op.op==='collection_filter'||op.op==='language'&&op.level==='Intermediário');
    return {text,kind:incompatible?'clarify':kind,target:target==='collections'?undefined:target,operations:incompatible?[]:operations,evidence,...(similarity===undefined?{}:{similarity}),...(incompatible?{reason:'Esse pedido exige um cliente com protocolo v2. Use o card correspondente.'}:reason?{reason}:{})};
  })};
}
