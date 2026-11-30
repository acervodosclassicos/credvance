import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url) throw new Error('Configure NEXT_PUBLIC_SUPABASE_URL nas variáveis de ambiente.');
if (!secret) throw new Error('Configure SUPABASE_SECRET_KEY somente nas variáveis de ambiente do servidor/Vercel.');

export const supabaseAdmin = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
