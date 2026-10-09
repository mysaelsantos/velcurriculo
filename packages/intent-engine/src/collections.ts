import type {VelClearCollection} from '../../../shared/velChatEdits.js';
/** Closed list of section names. A reference, filter or exception never means clearing a section. */
const sections:Array<{collection:VelClearCollection;plural:RegExp;whole?:RegExp}>=[
 {collection:'courses',plural:/^(?:cursos(?: complementares| adicionais| extracurriculares| de aperfeicoamento)?|certificacoes|certificados)$/},
 {collection:'languages',plural:/^(?:idiomas|linguas(?: estrangeiras)?)$/},
 {collection:'skills',plural:/^(?:habilidades|competencias|aptidoes)$/},
 {collection:'education',plural:/^formacoes(?: academicas)?$/,whole:/^(?:formacao(?: academica)?|escolaridade|educacao)$/},
 {collection:'experiences',plural:/^(?:experiencias(?: profissionais)?|historico (?:profissional|de trabalho))$/,whole:/^experiencia(?: profissional)?$/},
];
/** Receives normalized text after an explicit removal verb; all coordinated sections must match. */
export function clearCollectionTargets(text:string):VelClearCollection[]|null {
 const body=text.replace(/ (?:do (?:meu )?curriculo|da minha lista)$/,'');
 const targets:VelClearCollection[]=[];
 for(const part of body.split(/,\s*|\s+e\s+/)){
  let value=part.trim();
  const list=/^(?:(?:a|o|minha|meu|a minha|o meu) )?(?:lista|secao) (?:de|dos|das) /.test(value);
  value=value.replace(/^(?:(?:a|o|minha|meu|a minha|o meu) )?(?:lista|secao) (?:de|dos|das) /,'');
  const all=/^(?:todos|todas|todo|toda) /.test(value);
  value=value.replace(/^(?:todos|todas|todo|toda) /,'').replace(/^(?:(?:os|as|o|a)(?: (?:meus|minhas|meu|minha))?|meus|minhas|meu|minha) /,'');
  const section=sections.find(s=>s.plural.test(value)||((all||list)&&s.whole?.test(value)));
  if(!section)return null;
  if(!targets.includes(section.collection))targets.push(section.collection);
 }
 return targets.length?targets:null;
}
