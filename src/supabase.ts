import { createClient, type User as SupabaseUser } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !publishableKey) throw new Error('Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');

export const supabase = createClient(url, publishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const BOOTSTRAP_ADMIN_EMAIL = 'wesleycorreacdm2023@gmail.com';
export interface User {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}
const mapUser = (user: SupabaseUser | null): User | null => user ? ({
  uid: user.id,
  email: user.email ?? null,
  emailVerified: Boolean(user.email_confirmed_at),
}) : null;

let currentUser: User | null = null;
const listeners = new Set<(user: User | null) => void>();
supabase.auth.getSession().then(({ data }) => {
  currentUser = mapUser(data.session?.user ?? null);
  listeners.forEach((listener) => listener(currentUser));
});
supabase.auth.onAuthStateChange((_event, session) => {
  currentUser = mapUser(session?.user ?? null);
  listeners.forEach((listener) => listener(currentUser));
});

export const auth = Object.defineProperty({}, 'currentUser', { get: () => currentUser }) as { readonly currentUser: User | null };
export function onAuthStateChanged(_auth: typeof auth, callback: (user: User | null) => void): () => void {
  listeners.add(callback);
  callback(currentUser);
  return () => listeners.delete(callback);
}
export async function signInWithGoogleForAdmin(): Promise<User | null> {
  if (currentUser) return currentUser;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.href, queryParams: { prompt: 'select_account' } },
  });
  if (error) throw error;
  return null;
}
export async function signOutSupabase(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
export function isSupabaseBootstrapAdmin(user: User | null | undefined): boolean {
  return Boolean(user?.emailVerified && user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase());
}
