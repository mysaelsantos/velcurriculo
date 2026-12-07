export const JOB_CATALOG_PATHS=[
  'jobs/publications/registry-v1.json','jobs/publications/registry-jobicy-v1.json',
  'jobs/publications/registry-wwr-v1.json','jobs/publications/checks-v1.json',
  ...Array.from({length:16},(_,index)=>`jobs/publications/registry-empregando-${index.toString(16)}-v1.json`),
  'jobs/employers/registry-v1.json','jobs/free-remote/catalog-v1.json.gz',
  'jobs/free-remote/catalog-v1.json','jobs/empregando-br/catalog-v1.json',
  'jobs/jobicy-br/catalog-v1.json','jobs/wwr-br/catalog-v1.json','jobs/jooble-br/catalog-v1.json',
] as const;
const paths=new Set<string>(JOB_CATALOG_PATHS);
export function isRevalidatedJobCatalog(path:string){return paths.has(path);}
