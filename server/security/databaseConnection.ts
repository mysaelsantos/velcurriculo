import fs from 'node:fs';

export function secureDatabaseConnection(connectionString: string, caFile?: string) {
  let url:URL;
  try {url=new URL(connectionString);} catch {throw new Error('Invalid database URL.');}
  if (!['postgres:','postgresql:'].includes(url.protocol)) throw new Error('Invalid database URL.');
  // node-postgres lets SSL options in a connection URL override its explicit ssl config.
  // Remove them so a copied URL cannot disable verification or replace the approved CA.
  for (const key of ['ssl','sslmode','sslcert','sslkey','sslrootcert','uselibpqcompat']) url.searchParams.delete(key);
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  return {
    connectionString:url.toString(),
    ssl:local ? false as const : {rejectUnauthorized:true,...(caFile ? {ca:fs.readFileSync(caFile,'utf8')} : {})},
  };
}
