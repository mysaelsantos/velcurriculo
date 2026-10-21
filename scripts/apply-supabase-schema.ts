import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { secureDatabaseConnection } from '../server/security/databaseConnection.js';

const { Client } = pg;

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required to apply the Supabase schema.');
}

const schemaSql = fs.readFileSync('supabase/schema.sql', 'utf8');
const supplementalMigrations = [
  '202605260001_erp_public_interface_compat.sql',
  '202610050001_api_rate_limits.sql',
  '202610080001_security_hardening.sql', '202610080002_payment_reconciliation.sql', '202610080003_permission_guards.sql', '202610080004_profile_capabilities.sql', '202610080005_site_entitlements.sql', '202610080006_verified_profile_binding.sql', '202610080007_public_settings_catalog.sql', '202610080008_legacy_financial_guards.sql','202610080009_verified_admin_identity.sql','202610080010_portal_job_actions.sql','202610080011_retire_erp_browser_access.sql','202610080012_remove_inherited_browser_writes.sql','202610090001_internal_trigger_permissions.sql','202610210001_resume_conversations_and_personal_updates.sql'
];
const migrationsDir = 'supabase/migrations';
const migrationSql = supplementalMigrations
  .map((file) => path.join(migrationsDir, file))
  .filter((filePath) => fs.existsSync(filePath))
  .map((filePath) => fs.readFileSync(filePath, 'utf8'))
  .join('\n\n');
const client = new Client(secureDatabaseConnection(connectionString,process.env.DB_SSL_CA_FILE));

try {
  await client.connect();
  await client.query(schemaSql);
  if (migrationSql.trim()) await client.query(migrationSql);
  console.log('Supabase schema and migrations applied.');
} finally {
  await client.end().catch(() => undefined);
}
