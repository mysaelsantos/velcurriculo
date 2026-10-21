/** Loads/refreshes the shared catalog using the same quota protection as production. */
import {getJoobleCatalog} from '../server/jobs/jooble.js';
import {rememberCatalog} from '../server/jobs/registry.js';
try{
  const catalog=await getJoobleCatalog();
  await rememberCatalog(catalog);
  console.log(JSON.stringify({source:catalog.provider,updatedAt:catalog.fetchedAt,count:catalog.jobs.length,
    examples:catalog.jobs.slice(0,5).map(({title,company,location,workMode})=>({title,company,location,workMode}))},null,2));
}catch{console.error('Não foi possível carregar o catálogo compartilhado.');process.exitCode=1;}
