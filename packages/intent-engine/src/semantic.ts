import { normalize } from './index.js';
export const SEMANTIC_QUERY_VERSION = 3;
export interface Assignment { field: string; value: string; }

function fold(raw:string) {
  let text='';const positions:number[]=[];let offset=0;
  for(const char of raw) { for(const c of char.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()) {text+=c;positions.push(offset);}offset+=char.length; }
  positions.push(raw.length);return {text,slice:(start:number,end:number)=>raw.slice(positions[start],positions[end]).trim()};
}
const verbs='(?:coloque|colocar|altere|alterar|mude|mudar|troque|trocar|atualize|atualizar|defina|definir|ajuste|ajustar|registre|registrar|corrija|corrigir|use|usar|ponha|deixe|salve|insira|preencha|inclua|adicione)';
export function readAssignment(message:string):Assignment|null {
  const raw=message.trim().replace(/^(?:por favor[, ]*|(?:eu )?(?:quero|queria|preciso|gostaria de) |(?:você )?pode )/iu,'').replace(/[.!?…]+$/u,'');
  const f=fold(raw);
  const patterns=[
    /^(?:minha identificacao|meu cadastro) e (?<value>.+?);\s*(?:corrija|atualize|preencha) (?:o )?(?<field>nome(?: completo)?)$/,
    /^minha (?<field>aptidao|habilidade|competencia|certificacao) (?:em|de) (?<value>.+?) precisa entrar(?: (?:nas|em minhas) (?:habilidades|competencias))?$/,
    new RegExp(`^${verbs} (?:(?:o|a|meu|minha|o meu|a minha) )?(?<field>.+?) (?:para|pra|como|em) (?<value>.+)$`),
    new RegExp(`^(?:no|na) (?:(?:campo|item|lista de) )?(?<field>.+?)[, ]+${verbs} (?<value>.+)$`),
    /^(?:meu|minha|o meu|a minha) (?<field>.+?) (?:agora (?:e|deve ser)|passou a ser|e|eh|sera|ficou) (?<value>.+)$/,
    new RegExp(`^(?:${verbs} )?(?:(?:meu|minha|o|a) )?(?<field>[^:=]+?)\s*[:=]\s*(?<value>.+)$`),
  ];
  for(const pattern of patterns) {
    const match=f.text.match(new RegExp(pattern.source,'d'));if(!match?.groups)continue;
    const indices=(match as any).indices.groups;
    const field=match.groups.field.trim();
    if(!field || field.length>100 || /\b(?:do|da) (?:meu|minha|seu|sua)\b/.test(field))return null;
    return {field:f.slice(indices.field[0],indices.field[1]),value:f.slice(indices.value[0],indices.value[1])};
  }
  return null;
}
export function blockedSemanticMessage(message:string) {
  const text=normalize(message).replace(/^por favor[, ]*/, '');
  return /^(?:nao|nunca|se|caso|como|qual|quais|quanto|quando|onde|por que|sera|devo|preciso informar|e obrigatorio)\b/.test(text)
    || /^(?:meu|minha) (?:irmao|irma|pai|mae|amigo|amiga|filho|filha|colega|marido|esposa|chefe)\b/.test(text)
    || /\b(?:do|da) (?:meu|minha) (?:irmao|irma|pai|mae|amigo|amiga|filho|filha|colega|marido|esposa|chefe)\b/.test(text)
    || /^(?:trabalhei|atuei)\b/.test(text) || /\banos de experiencia\b/.test(text);
}
export function pendingField(message:string){return message.match(/^(?:meu|minha) (.+?) (?:precisa|mudou)\b/iu)?.[1];}
/** Values stay outside embeddings: different names/URLs must not change the target. */
export function semanticQuery(message:string,version=SEMANTIC_QUERY_VERSION) {
  if(version<2)return message;
  const assignment=readAssignment(message);
  let query=assignment?.field;
  if(!query) {
    query=pendingField(message) || message.replace(/^editar (.+) do currículo$/iu,'$1');
  }
  return query.normalize('NFC').toLocaleLowerCase('pt-BR').replace(/\bmais (?:recente|antiga|antigo)\b/giu,'').replace(/\s+/g,' ').trim();
}
