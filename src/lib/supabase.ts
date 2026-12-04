import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { savePendingReturnPath } from './authFlow';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

let client: SupabaseClient | null = null;

export function isCloudConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_URL.startsWith('http'));
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isCloudConfigured()) return null;
  if (!client) {
    client = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

export async function signInWithGoogleOAuth(returnPath?: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Chưa cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY.');
  }
  if (typeof window !== 'undefined') {
    const target = returnPath ?? `${window.location.pathname}${window.location.search}${window.location.hash}`;
    savePendingReturnPath(target);
  }
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/`,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) throw error;
}

export async function signInWithTidePassword(email: string, password: string): Promise<Session> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Chưa cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY.');
  }
  const { data, error } = await sb.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  if (!data.session) {
    throw new Error('Không nhận được phiên đăng nhập từ máy chủ. Vui lòng thử lại.');
  }
  return data.session;
}

export async function signUpWithTidePassword(email: string, password: string): Promise<Session> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Chưa cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY.');
  }
  const { data, error } = await sb.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;

  if (!data.session) {
    // When an email already exists and Supabase obfuscates duplicates, identities is empty
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('User already registered');
    }
    throw new Error(
      'Đăng ký chưa tạo được phiên vào Tide ngay vì Supabase đang bật xác minh email (Confirm email). Hãy tắt Confirm email trong Supabase Auth rồi thử lại.'
    );
  }

  return data.session;
}

export async function requestTidePasswordReset(email: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Chưa cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY.');
  }
  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/?recovery=1` : undefined;
  const { error } = await sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo,
  });
  if (error) throw error;
}

export async function updateTideAccountPassword(newPassword: string): Promise<Session> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Chưa cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY.');
  }
  const { error } = await sb.auth.updateUser({ password: newPassword });
  if (error) throw error;
  const { data } = await sb.auth.getSession();
  if (!data.session) {
    throw new Error('Không nhận được phiên đăng nhập mới. Vui lòng đăng nhập lại.');
  }
  return data.session;
}

export async function signOutCloud(): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  const { error } = await sb.auth.signOut();
  if (error) throw error;
}

export async function getCurrentSession(): Promise<Session | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session ?? null;
}
