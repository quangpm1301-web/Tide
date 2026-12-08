import { getSupabaseClient } from './supabase';
import type { TideLang } from './i18n';

export const FEEDBACK_MIN_LENGTH = 3;
export const FEEDBACK_MAX_LENGTH = 500;
export const FEEDBACK_COOLDOWN_MS = 8_000;
export const FEEDBACK_ADMIN_EMAIL = 'quangpm1301@gmail.com';

const LOCAL_STORAGE_KEY = 'tide_public_feedback_local_v1';
const LAST_SUBMIT_KEY = 'tide_public_feedback_last_submit_at';

export type FeedbackReaction = -1 | 0 | 1;
export type ActiveFeedbackReaction = -1 | 1;

export interface PublicFeedbackItem {
  id: string;
  message: string;
  createdAt: string;
  likeCount: number;
  dislikeCount: number;
  myReaction: FeedbackReaction;
}

export interface FeedbackListResult {
  items: PublicFeedbackItem[];
  source: 'cloud' | 'local';
  needsSetup?: boolean;
  reactionsNeedSetup?: boolean;
}

export interface FeedbackSubmitResult {
  item: PublicFeedbackItem;
  source: 'cloud' | 'local';
  needsSetup?: boolean;
}

export interface FeedbackReactionResult {
  likeCount: number;
  dislikeCount: number;
  myReaction: FeedbackReaction;
  source: 'cloud' | 'local';
  reactionsNeedSetup?: boolean;
}

interface SupabaseFeedbackBasicRow {
  id: string;
  message: string;
  created_at: string;
}

interface SupabaseFeedbackRpcRow extends SupabaseFeedbackBasicRow {
  like_count: number;
  dislike_count: number;
  my_reaction: number;
}

interface SupabaseToggleReactionRpcResult {
  feedback_id: string;
  like_count: number;
  dislike_count: number;
  my_reaction: number;
}

export function isFeedbackAdmin(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === FEEDBACK_ADMIN_EMAIL;
}

function normalizeReactionValue(raw: unknown): FeedbackReaction {
  if (raw === 1) return 1;
  if (raw === -1) return -1;
  return 0;
}

export function applyOptimisticReaction(
  item: PublicFeedbackItem,
  target: ActiveFeedbackReaction
): PublicFeedbackItem {
  let likeCount = item.likeCount;
  let dislikeCount = item.dislikeCount;
  let myReaction: FeedbackReaction;

  if (item.myReaction === target) {
    myReaction = 0;
    if (target === 1) likeCount = Math.max(0, likeCount - 1);
    else dislikeCount = Math.max(0, dislikeCount - 1);
  } else if (item.myReaction === 0) {
    myReaction = target;
    if (target === 1) likeCount += 1;
    else dislikeCount += 1;
  } else {
    myReaction = target;
    if (target === 1) {
      likeCount += 1;
      dislikeCount = Math.max(0, dislikeCount - 1);
    } else {
      dislikeCount += 1;
      likeCount = Math.max(0, likeCount - 1);
    }
  }

  return {
    ...item,
    likeCount,
    dislikeCount,
    myReaction,
  };
}

function isMissingTableError(error: { code?: string; message?: string; status?: number } | null): boolean {
  if (!error) return false;
  const code = (error.code ?? '').toUpperCase();
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('relation "public.public_feedback" does not exist')
  );
}

function isMissingRpcError(error: { code?: string; message?: string; status?: number } | null): boolean {
  if (!error) return false;
  const code = (error.code ?? '').toUpperCase();
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('function public.rpc_')
  );
}

export function normalizeFeedbackMessage(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function validateFeedbackMessage(
  raw: string,
  lang: TideLang
): { ok: true; message: string } | { ok: false; error: string } {
  const message = normalizeFeedbackMessage(raw);
  if (message.length < FEEDBACK_MIN_LENGTH) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? `Please enter at least ${FEEDBACK_MIN_LENGTH} characters.`
          : `Vui lòng nhập ít nhất ${FEEDBACK_MIN_LENGTH} ký tự.`,
    };
  }
  if (message.length > FEEDBACK_MAX_LENGTH) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? `Feedback must be ${FEEDBACK_MAX_LENGTH} characters or fewer.`
          : `Góp ý tối đa ${FEEDBACK_MAX_LENGTH} ký tự.`,
    };
  }
  return { ok: true, message };
}

export function getFeedbackCooldownRemainingMs(now = Date.now()): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.sessionStorage.getItem(LAST_SUBMIT_KEY);
    if (!raw) return 0;
    const elapsed = now - Number(raw);
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    return Math.max(0, FEEDBACK_COOLDOWN_MS - elapsed);
  } catch {
    return 0;
  }
}

function markSubmittedNow(now = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(LAST_SUBMIT_KEY, String(now));
  } catch {
    // ignore storage errors
  }
}

function readLocalFeedback(): PublicFeedbackItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is Record<string, unknown> =>
          Boolean(x) &&
          typeof x.id === 'string' &&
          typeof x.message === 'string' &&
          typeof x.createdAt === 'string'
      )
      .map((x) => ({
        id: x.id as string,
        message: x.message as string,
        createdAt: x.createdAt as string,
        likeCount: typeof x.likeCount === 'number' && Number.isFinite(x.likeCount) ? Math.max(0, x.likeCount) : 0,
        dislikeCount:
          typeof x.dislikeCount === 'number' && Number.isFinite(x.dislikeCount) ? Math.max(0, x.dislikeCount) : 0,
        myReaction: normalizeReactionValue(x.myReaction),
      }))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch {
    return [];
  }
}

function writeLocalFeedback(items: PublicFeedbackItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items.slice(0, 60)));
  } catch {
    // ignore quota errors
  }
}

function generateFallbackId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fb-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function formatFeedbackRelativeTime(iso: string, lang: TideLang, now = Date.now()): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 45) return lang === 'en' ? 'Just now' : 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'en' ? `${diffMin}m ago` : `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return lang === 'en' ? `${diffHour}h ago` : `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return lang === 'en' ? `${diffDay}d ago` : `${diffDay} ngày trước`;
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(ts));
  } catch {
    return iso.slice(0, 10);
  }
}

export async function fetchPublicFeedback(limit = 60): Promise<FeedbackListResult> {
  const sb = getSupabaseClient();
  if (!sb) {
    return { items: readLocalFeedback(), source: 'local' };
  }

  try {
    const { data: rpcData, error: rpcError } = await sb.rpc('rpc_list_public_feedback', {
      p_limit: limit,
    });

    if (!rpcError && Array.isArray(rpcData)) {
      const items: PublicFeedbackItem[] = (rpcData as SupabaseFeedbackRpcRow[]).map((row) => ({
        id: row.id,
        message: row.message,
        createdAt: row.created_at,
        likeCount: Number(row.like_count) || 0,
        dislikeCount: Number(row.dislike_count) || 0,
        myReaction: normalizeReactionValue(Number(row.my_reaction)),
      }));
      return { items, source: 'cloud' };
    }

    // Backwards-compatible fallback when v1 table exists but v2 reactions RPC hasn't been run yet
    if (isMissingRpcError(rpcError)) {
      const { data, error } = await sb
        .from('public_feedback')
        .select('id, message, created_at')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        if (isMissingTableError(error)) {
          return { items: readLocalFeedback(), source: 'local', needsSetup: true };
        }
        throw error;
      }

      const items: PublicFeedbackItem[] = ((data ?? []) as SupabaseFeedbackBasicRow[]).map((row) => ({
        id: row.id,
        message: row.message,
        createdAt: row.created_at,
        likeCount: 0,
        dislikeCount: 0,
        myReaction: 0,
      }));
      return { items, source: 'cloud', reactionsNeedSetup: true };
    }

    if (isMissingTableError(rpcError)) {
      return { items: readLocalFeedback(), source: 'local', needsSetup: true };
    }

    throw rpcError;
  } catch {
    return { items: readLocalFeedback(), source: 'local' };
  }
}

export async function submitPublicFeedback(
  rawMessage: string,
  lang: TideLang
): Promise<FeedbackSubmitResult> {
  const validation = validateFeedbackMessage(rawMessage, lang);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const remainingMs = getFeedbackCooldownRemainingMs();
  if (remainingMs > 0) {
    const secs = Math.ceil(remainingMs / 1000);
    throw new Error(
      lang === 'en'
        ? `Please wait ${secs}s before sending another note.`
        : `Vui lòng đợi ${secs} giây trước khi gửi góp ý tiếp.`
    );
  }

  const sb = getSupabaseClient();
  const saveLocalFallback = (needsSetup?: boolean): FeedbackSubmitResult => {
    const item: PublicFeedbackItem = {
      id: generateFallbackId(),
      message: validation.message,
      createdAt: new Date().toISOString(),
      likeCount: 0,
      dislikeCount: 0,
      myReaction: 0,
    };
    const next = [item, ...readLocalFeedback()];
    writeLocalFeedback(next);
    markSubmittedNow();
    return { item, source: 'local', needsSetup };
  };

  if (!sb) {
    return saveLocalFallback(false);
  }

  const { data, error } = await sb
    .from('public_feedback')
    .insert({ message: validation.message })
    .select('id, message, created_at')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      return saveLocalFallback(true);
    }
    throw new Error(
      lang === 'en'
        ? 'Could not send feedback right now. Please try again.'
        : 'Không thể gửi góp ý lúc này. Vui lòng thử lại sau.'
    );
  }

  const row = data as SupabaseFeedbackBasicRow;
  markSubmittedNow();
  return {
    item: {
      id: row.id,
      message: row.message,
      createdAt: row.created_at,
      likeCount: 0,
      dislikeCount: 0,
      myReaction: 0,
    },
    source: 'cloud',
  };
}

export async function toggleFeedbackReaction(
  item: PublicFeedbackItem,
  reaction: ActiveFeedbackReaction,
  lang: TideLang
): Promise<FeedbackReactionResult> {
  const sb = getSupabaseClient();

  const applyLocal = (reactionsNeedSetup?: boolean): FeedbackReactionResult => {
    const updated = applyOptimisticReaction(item, reaction);
    const localItems = readLocalFeedback();
    if (localItems.some((x) => x.id === item.id)) {
      writeLocalFeedback(localItems.map((x) => (x.id === item.id ? updated : x)));
    }
    return {
      likeCount: updated.likeCount,
      dislikeCount: updated.dislikeCount,
      myReaction: updated.myReaction,
      source: 'local',
      reactionsNeedSetup,
    };
  };

  if (!sb) {
    return applyLocal(false);
  }

  const { data, error } = await sb.rpc('rpc_toggle_feedback_reaction', {
    p_feedback_id: item.id,
    p_reaction: reaction,
  });

  if (error) {
    if (isMissingRpcError(error) || isMissingTableError(error)) {
      return applyLocal(true);
    }
    throw new Error(
      lang === 'en'
        ? 'Could not save reaction right now. Please try again.'
        : 'Không thể lưu tương tác lúc này. Vui lòng thử lại.'
    );
  }

  const res = data as SupabaseToggleReactionRpcResult;
  return {
    likeCount: Number(res.like_count) || 0,
    dislikeCount: Number(res.dislike_count) || 0,
    myReaction: normalizeReactionValue(Number(res.my_reaction)),
    source: 'cloud',
  };
}

export async function deletePublicFeedback(
  feedbackId: string,
  lang: TideLang
): Promise<{ source: 'cloud' | 'local' }> {
  const sb = getSupabaseClient();
  const removeLocal = () => {
    const localItems = readLocalFeedback();
    if (localItems.some((x) => x.id === feedbackId)) {
      writeLocalFeedback(localItems.filter((x) => x.id !== feedbackId));
    }
  };

  if (!sb) {
    removeLocal();
    return { source: 'local' };
  }

  const { data, error } = await sb
    .from('public_feedback')
    .delete()
    .eq('id', feedbackId)
    .select('id');

  if (error) {
    if (isMissingTableError(error)) {
      removeLocal();
      return { source: 'local' };
    }
    throw new Error(
      lang === 'en'
        ? 'Could not delete this feedback. Please ensure admin SQL policy is enabled.'
        : 'Không thể xóa góp ý này. Hãy kiểm tra lại quyền xóa trong Supabase SQL.'
    );
  }

  if (!Array.isArray(data) || data.length === 0) {
    throw new Error(
      lang === 'en'
        ? 'Delete was denied by database policy. Re-run supabase/feedback_schema.sql in Supabase SQL Editor.'
        : 'Không có quyền xóa trên Supabase. Hãy chạy lại tệp supabase/feedback_schema.sql trong SQL Editor.'
    );
  }

  removeLocal();
  return { source: 'cloud' };
}
