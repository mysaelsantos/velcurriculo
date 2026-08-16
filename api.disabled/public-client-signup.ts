import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

async function findAuthUserIdByEmail(supabase: ReturnType<typeof getSupabaseServerClient>, email: string) {
  const normalized = email.toLowerCase();
  for (let page = 1; page <= 20; page += 1) {
    const lookup = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (lookup.error) throw lookup.error;
    const found = lookup.data.users.find((user) => user.email?.toLowerCase() === normalized);
    if (found?.id) return found.id;
    if (lookup.data.users.length < 1000) break;
  }
  return null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  if (!hasSupabaseServerConfig()) {
    return res.status(500).json({ error: 'Supabase server environment is not configured.' });
  }

  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim() || email.split('@')[0] || 'Cliente';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email e senha sao obrigatorios.' });
    }

    const supabase = getSupabaseServerClient();
    const created = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name }
    });

    if (created.error && !/already registered|already exists/i.test(created.error.message || '')) {
      throw created.error;
    }

    let userId = created.data.user?.id || null;
    if (!userId) {
      userId = await findAuthUserIdByEmail(supabase, email);
    }

    if (!userId) {
      return res.status(409).json({ error: 'Este e-mail ja existe no Auth, mas nao foi possivel localizar o usuario para vincular.' });
    }

    const existing = await supabase
      .from('clients')
      .select('id')
      .eq('email', email)
      .order('updatedAt', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existing.error) throw existing.error;

    const clientPayload = {
      name,
      email,
      phone: req.body?.phone || null,
      cpfCnpj: req.body?.cpfCnpj || null,
      birthday: req.body?.birthday || null,
      gender: req.body?.gender || null,
      authUserId: userId,
      status: 'ACTIVE',
      updatedAt: new Date().toISOString()
    };

    if (existing.data?.id) {
      const updated = await supabase.from('clients').update(clientPayload).eq('id', existing.data.id);
      if (updated.error) throw updated.error;
    } else {
      const inserted = await supabase.from('clients').insert(clientPayload);
      if (inserted.error) throw inserted.error;
    }

    return res.status(200).json({ userId, email, mode: req.body?.mode || 'signup' });
  } catch (error: any) {
    console.error('[public-client-signup]', error);
    return res.status(500).json({ error: error?.message || 'Nao foi possivel criar a conta.' });
  }
}
