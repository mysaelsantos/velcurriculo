import fs from 'node:fs';
import path from 'node:path';
import {buildSecurityMigrationSql,readSecurityMigrations} from './security-migration-plan';

// Prepare reviewable SQL for the authenticated official CLI. Never read its token.
if(!process.argv.includes('--without-backup'))throw new Error('Use --without-backup somente após dispensa expressa do usuário.');
const directory=path.resolve('..','artifacts','security-validation');
fs.mkdirSync(directory,{recursive:true});
const migrations=readSecurityMigrations(),backupDecision='waived_by_user' as const;
for(const rollback of [true,false])fs.writeFileSync(path.join(directory,rollback?'security-migrations-dry-run.sql':'security-migrations-apply.sql'),buildSecurityMigrationSql(migrations,{rollback,backupDecision}));
fs.writeFileSync(path.join(directory,'security-migrations-plan.json'),JSON.stringify({preparedAt:new Date().toISOString(),backupDecision,migrations:migrations.map(({version,checksum})=>({version,checksum}))},null,2));
console.log(`Plano preparado: ${migrations.length} migrações, transação única, backup dispensado pelo usuário.`);
