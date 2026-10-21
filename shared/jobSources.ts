export const JOB_SOURCES:Record<string,{name:string;url:string}>={
  'Pandapé':{name:'Página do empregador · Pandapé',url:'https://www.pandape.com/'},
  'Recrut.ai':{name:'Página do empregador · Recrut.ai',url:'https://recrut.ai/'},
  Greenhouse:{name:'Página do empregador · Greenhouse',url:'https://job-boards.greenhouse.io/'},
  Lever:{name:'Página do empregador · Lever',url:'https://jobs.lever.co/'},
  'Sólides':{name:'Página do empregador · Sólides',url:'https://vagas.solides.com.br/'},
  Jooble:{name:'Jooble',url:'https://br.jooble.org/'},
  Jobicy:{name:'Jobicy',url:'https://jobicy.com/'},
  'We Work Remotely':{name:'We Work Remotely',url:'https://weworkremotely.com/'},
  'Empregando Brasil':{name:'Empregando Brasil',url:'https://empregandobrasil.com.br/'},
  Himalayas:{name:'Himalayas',url:'https://himalayas.app/'},
  Remotive:{name:'Remotive',url:'https://remotive.com/'},
};

/** A review of an individual job cannot override the provider's distribution contract. */
export const GOOGLE_RESTRICTED_JOB_SOURCES=new Set(['Himalayas','Remotive']);
