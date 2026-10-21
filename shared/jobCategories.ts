import type {JobPost} from '../types.js';
export const JOB_CATEGORIES=['Todas as áreas','Administrativo e Financeiro','Atendimento ao Cliente','Vendas e Comercial','Logística e Operações','Tecnologia da Informação','Saúde e Bem-estar','Indústria e Produção','Construção Civil','Alimentação e Hotelaria','Educação e Ensino','Limpeza e Manutenção','Engenharia','Marketing e Comunicação','Recursos Humanos','Segurança e Vigilância','Transporte','Jurídico','Agronomia e Agropecuária','Outras áreas'] as const;
export const normalizeJobText=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const rules:[string,RegExp][]=[
  ['Tecnologia da Informação',/desenvolvedor|programador|software|devops|fullstack|full stack|frontend|backend|data engineer|engenheir[oa] de dados|analista de dados|cientista de dados|\bti\b|\bqa\b/],
  ['Saúde e Bem-estar',/enferm|medic[oa]|farmac|odont|fisioterap|nutric|saude|hospital|esteriliz/],
  ['Jurídico',/advogad|juridic|direito/],['Agronomia e Agropecuária',/agro|agricol|pecuar|rural/],
  ['Recursos Humanos',/recursos humanos|recrut|departamento pessoal|\brh\b/],
  ['Marketing e Comunicação',/marketing|publicidade|social media|comunicacao|redator|copywriter|designer|design /],
  ['Educação e Ensino',/professor|pedagog|educacional|ensino|instrutor|educacao/],
  ['Alimentação e Hotelaria',/cozinh|garcom|restaurante|lanchonete|padeir|confeit|hotel|camareir|copeir/],
  ['Segurança e Vigilância',/vigilante|porteir|seguranca patrimonial|controlador de acesso/],
  ['Transporte',/motorista|motoboy|entregador|caminhoneir/],
  ['Limpeza e Manutenção',/limpeza|faxin|servicos gerais|higieniz|zelador/],
  ['Construção Civil',/pedreir|construcao|servente|pintor|eletricista|encanador/],
  ['Engenharia',/engenheir|engineering|arquiteto/],
  ['Logística e Operações',/logistic|estoqu|expedicao|almoxarif|armazem|carga e descarga|supply chain/],
  ['Indústria e Produção',/producao|operador de maquina|soldador|mecanic|usinagem|manutencao/],
  ['Vendas e Comercial',/vended|vendas|comercial|sales|account executive|representante/],
  ['Atendimento ao Cliente',/atendimento|recepcion|telemarketing|teleatendimento|call center|\bsac\b|customer|atendente/],
  ['Administrativo e Financeiro',/administrativ|financeir|contab|contador|fiscal|tesour|auditor|cobranca|executive assistant/],
];
export function jobCategory(job:Pick<JobPost,'title'|'category'>){
  if(job.category&&JOB_CATEGORIES.includes(job.category as typeof JOB_CATEGORIES[number])&&job.category!=='Todas as áreas')return job.category;
  const title=normalizeJobText(job.title);return rules.find(([,pattern])=>pattern.test(title))?.[0]||'Outras áreas';
}
