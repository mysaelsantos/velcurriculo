export const COMMERCIAL_NOTICE_VERSION=1 as const;
export const COMMERCIAL_LINK_DAYS=7;
export type CommercialResumeOrigin={id:string;noticeVersion:typeof COMMERCIAL_NOTICE_VERSION};
export const COMMERCIAL_RESUME_NOTICE=[
 {title:'Como este currículo foi preparado',text:'A equipe comercial da Vel Currículo preparou esta proposta com apoio da nossa IA, a partir de informações profissionais que você disponibilizou publicamente, como em currículos ou perfis publicados nas redes. A finalidade é apresentar nosso serviço de organização e melhoria de currículos.'},
 {title:'Revise antes de usar',text:'A IA ajudou a organizar e melhorar a apresentação dos textos. As informações podem estar incompletas, desatualizadas ou conter erros. Você pode conferir, corrigir e remover informações durante a edição.'},
 {title:'Você decide',text:'Abrir este link não significa contratar o serviço, aceitar uma compra ou autorizar a publicação do seu currículo. A edição é gratuita; as condições para baixar os arquivos aparecem no fluxo de pagamento.'},
 {title:'Sobre o compartilhamento',text:'O link vence sete dias após sua criação; copiá-lo novamente não renova esse prazo. Quem tiver o link poderá abrir a cópia compartilhada. Suas edições ficam salvas neste navegador e não alteram a cópia original do link. A expiração do link ou a remoção de um dado na edição não significa excluir todas as cópias dos dados. Para pedir exclusão, use o contato abaixo.'},
] as const;

// This explains the law; it does not assert that a balancing assessment has already
// established a lawful basis for every commercial proposal or that this is consent.
export const COMMERCIAL_RESUME_LEGAL_NOTICE=[
 {title:'Dados públicos também têm proteção',text:'A Lei Geral de Proteção de Dados Pessoais (LGPD, Lei nº 13.709/2018) protege também informações públicas. O art. 7º, §§ 3º, 4º, 6º e 7º, prevê condições para seu uso e para eventual dispensa de consentimento, mantendo os direitos do titular e as demais obrigações da lei.'},
 {title:'Finalidade e legítimo interesse',text:'Os arts. 6º, 7º, IX, e 10 exigem finalidade legítima, uso dos dados necessários e respeito às expectativas e aos direitos da pessoa. A previsão de legítimo interesse depende da avaliação do caso concreto; a origem pública, sozinha, não autoriza qualquer uso comercial.'},
 {title:'Seus direitos',text:'Os arts. 9º e 18 asseguram informações sobre o tratamento, acesso, correção e, nas hipóteses legais, bloqueio ou exclusão dos dados. Você também pode pedir que não façamos novos contatos comerciais. Para pedir esclarecimentos ou exercer seus direitos, use o contato abaixo.'},
] as const;
export const COMMERCIAL_RESUME_CONTROLLER={name:'Marcos Mysael de Jesus Santos',brand:'Vel Currículos',contact:'Para assuntos de privacidade, responda à equipe pelo mesmo canal em que você recebeu este link.'} as const;
export const COMMERCIAL_RESUME_LEGAL_SOURCES=[
 {label:'Consultar a LGPD',url:'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm'},
 {label:'Orientações da ANPD',url:'https://www.gov.br/anpd/pt-br/acesso-a-informacao/perguntas-frequentes/perguntas-frequentes'},
] as const;
