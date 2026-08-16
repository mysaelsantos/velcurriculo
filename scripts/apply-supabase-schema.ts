import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Client } = pg;

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required to apply the Supabase schema.');
}

const schemaSql = fs.readFileSync('supabase/schema.sql', 'utf8');
const supplementalMigrations = [
  '202605260001_erp_public_interface_compat.sql'
];
const migrationsDir = 'supabase/migrations';
const migrationSql = supplementalMigrations
  .map((file) => path.join(migrationsDir, file))
  .filter((filePath) => fs.existsSync(filePath))
  .map((filePath) => fs.readFileSync(filePath, 'utf8'))
  .join('\n\n');
const client = new Client({
  connectionString,
  ssl: { rejectUnauthorized: false }
});

try {
  await client.connect();
  await client.query(schemaSql);
  if (migrationSql.trim()) await client.query(migrationSql);
  console.log('Supabase schema and migrations applied.');
} finally {
  await client.end().catch(() => undefined);
}
