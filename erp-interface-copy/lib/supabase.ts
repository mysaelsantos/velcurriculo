import { createClient } from '@supabase/supabase-js';

const runtimeEnv = (import.meta as any).env || (typeof process !== 'undefined' ? process.env : {});
const supabaseUrl = runtimeEnv.VITE_SUPABASE_URL || runtimeEnv.SUPABASE_URL;
const supabaseAnonKey = runtimeEnv.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('ATENÇÃO: As variáveis de ambiente do Supabase não foram encontradas no arquivo .env');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
