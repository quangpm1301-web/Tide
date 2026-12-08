import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { RefreshCw, Send, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import {
  applyOptimisticReaction,
  deletePublicFeedback,
  FEEDBACK_MAX_LENGTH,
  fetchPublicFeedback,
  formatFeedbackRelativeTime,
  isFeedbackAdmin,
  submitPublicFeedback,
  toggleFeedbackReaction,
  type ActiveFeedbackReaction,
  type PublicFeedbackItem,
} from '../../lib/feedbackService';
import { useI18n } from '../../lib/i18n';
import { FeedbackIcon } from '../../components/ui/FeedbackIcon';

interface FeedbackBoardProps {
  userEmail?: string | null;
  onSubmitted?: (source: 'cloud' | 'local') => void;
  onDeleted?: () => void;
  onError?: (message: string) => void;
}

export function FeedbackBoard({
  userEmail = null,
  onSubmitted,
  onDeleted,
  onError,
}: FeedbackBoardProps) {
  const { lang, pick } = useI18n();
  const isAdmin = isFeedbackAdmin(userEmail);

  const [items, setItems] = useState<PublicFeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [reactionsNeedSetup, setReactionsNeedSetup] = useState(false);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [justPostedId, setJustPostedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [, setTimeTick] = useState(0);
  const pendingReactionIdsRef = useRef<Set<string>>(new Set());

  const loadFeedback = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetchPublicFeedback(60);
      setItems(res.items);
      setNeedsSetup(Boolean(res.needsSetup));
      setReactionsNeedSetup(Boolean(res.reactionsNeedSetup));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadFeedback(false);
  }, [loadFeedback]);

  // Refresh relative timestamps gently every minute while open
  useEffect(() => {
    const timer = window.setInterval(() => setTimeTick((n) => n + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await submitPublicFeedback(draft, lang);
      setItems((prev) => [res.item, ...prev.filter((x) => x.id !== res.item.id)]);
      setNeedsSetup(Boolean(res.needsSetup));
      setDraft('');
      setJustPostedId(res.item.id);
      onSubmitted?.(res.source);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : pick('Không thể gửi góp ý lúc này.', 'Could not send feedback right now.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleReaction = async (item: PublicFeedbackItem, reaction: ActiveFeedbackReaction) => {
    if (pendingReactionIdsRef.current.has(item.id)) return;
    pendingReactionIdsRef.current.add(item.id);

    const snapshot = item;
    const optimistic = applyOptimisticReaction(item, reaction);
    setItems((prev) => prev.map((x) => (x.id === item.id ? optimistic : x)));

    try {
      const res = await toggleFeedbackReaction(snapshot, reaction, lang);
      if (res.reactionsNeedSetup) {
        setReactionsNeedSetup(true);
      }
      setItems((prev) =>
        prev.map((x) =>
          x.id === item.id
            ? {
                ...x,
                likeCount: res.likeCount,
                dislikeCount: res.dislikeCount,
                myReaction: res.myReaction,
              }
            : x
        )
      );
    } catch (err) {
      // Roll back optimistic state cleanly
      setItems((prev) => prev.map((x) => (x.id === item.id ? snapshot : x)));
      const msg =
        err instanceof Error
          ? err.message
          : pick('Không thể lưu tương tác lúc này.', 'Could not save reaction right now.');
      onError?.(msg);
    } finally {
      pendingReactionIdsRef.current.delete(item.id);
    }
  };

  const handleConfirmDelete = async (feedbackId: string) => {
    if (!isAdmin || deletingId) return;
    setDeletingId(feedbackId);
    try {
      await deletePublicFeedback(feedbackId, lang);
      setItems((prev) => prev.filter((x) => x.id !== feedbackId));
      setConfirmDeleteId(null);
      onDeleted?.();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : pick('Không thể xóa góp ý lúc này.', 'Could not delete feedback right now.');
      onError?.(msg);
    } finally {
      setDeletingId(null);
    }
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const trimmedLen = draft.trim().length;
  const nearLimit = draft.length >= FEEDBACK_MAX_LENGTH - 40;

  return (
    <section
      aria-labelledby="tide-feedback-heading"
      className="w-full max-w-[660px] mx-auto py-2 sm:py-4 space-y-6"
    >
      {/* Minimal Header */}
      <header className="space-y-1.5 px-1">
        <div className="flex items-center gap-2.5">
          <span
            className="w-9 h-9 rounded-2xl glass-panel flex items-center justify-center shrink-0"
            style={{ color: 'var(--accent-teal)' }}
          >
            <FeedbackIcon className="w-[19px] h-[19px]" strokeWidth={2} />
          </span>
          <h1
            id="tide-feedback-heading"
            className="font-title font-extrabold text-[1.5rem] sm:text-[1.75rem] tracking-tight leading-tight"
          >
            {pick('Góp ý công khai', 'Public Feedback')}
          </h1>
        </div>
        <p className="text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
          {pick(
            'Mọi người đều có thể gửi ý tưởng, báo lỗi hoặc nhận xét. Tất cả đều ẩn danh và hiển thị công khai.',
            'Anyone can share ideas, report bugs, or leave notes. Every post is anonymous and publicly visible.'
          )}
        </p>
      </header>

      {/* Ultra-Minimalist Anonymous Composer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="glass-panel rounded-[22px] p-4 sm:p-5 space-y-3"
        noValidate
      >
        <div
          className="rounded-2xl px-3.5 py-3 border tide-focus-shell"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
        >
          <label htmlFor="tide-feedback-input" className="sr-only">
            {pick('Nội dung góp ý ẩn danh', 'Anonymous feedback message')}
          </label>
          <textarea
            id="tide-feedback-input"
            rows={3}
            maxLength={FEEDBACK_MAX_LENGTH}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            onKeyDown={handleTextareaKeyDown}
            placeholder={pick(
              'Viết góp ý, ý tưởng tính năng hoặc lỗi bạn gặp...',
              'Write a suggestion, feature idea, or bug report...'
            )}
            className="w-full bg-transparent outline-none resize-none text-[0.95rem] leading-relaxed tide-bare-input"
          />
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="text-[0.8125rem] font-medium px-1"
            style={{ color: 'var(--accent-coral)' }}
          >
            {errorMsg}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 pt-0.5">
          <div className="flex items-center gap-2 text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
            <span>{pick('Ẩn danh', 'Anonymous')}</span>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <span
              className="tabular-nums"
              style={nearLimit ? { color: 'var(--accent-coral)', fontWeight: 600 } : undefined}
            >
              {draft.length}/{FEEDBACK_MAX_LENGTH}
            </span>
          </div>

          <button
            type="submit"
            disabled={submitting || trimmedLen === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[0.875rem] font-bold cursor-pointer transition-transform active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              background: 'var(--active-pill-bg)',
              color: 'var(--active-pill-ink)',
            }}
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {submitting
                ? pick('Đang gửi...', 'Sending...')
                : pick('Gửi góp ý', 'Post feedback')}
            </span>
          </button>
        </div>
      </form>

      {/* Public Anonymous Feed */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[0.8125rem] font-semibold tracking-wide uppercase" style={{ color: 'var(--muted)' }}>
            {pick('Góp ý gần đây', 'Recent feedback')}
            {!loading && (
              <span className="ml-1.5 tabular-nums opacity-75">({items.length})</span>
            )}
          </h2>

          <button
            type="button"
            onClick={() => void loadFeedback(true)}
            disabled={refreshing || loading}
            aria-label={pick('Làm mới danh sách góp ý', 'Refresh feedback list')}
            className="w-8 h-8 rounded-full glass-panel flex items-center justify-center cursor-pointer transition-transform active:scale-95 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>

        {(needsSetup || reactionsNeedSetup) && (
          <p
            className="rounded-2xl px-4 py-2.5 text-[0.8125rem] border"
            style={{
              borderColor: 'var(--line)',
              background: 'var(--soft)',
              color: 'var(--muted)',
            }}
          >
            {needsSetup
              ? pick(
                  'Bảng góp ý đang tạm lưu trên thiết bị này. Chạy tệp supabase/feedback_schema.sql trong Supabase SQL Editor để đồng bộ công khai cho mọi người.',
                  'Feedback is temporarily stored on this device. Run supabase/feedback_schema.sql in Supabase SQL Editor to enable shared public storage.'
                )
              : pick(
                  'Hãy chạy lại tệp supabase/feedback_schema.sql mới nhất trong Supabase SQL Editor để đồng bộ lượt Like / Dislike và quyền xóa.',
                  'Re-run the latest supabase/feedback_schema.sql in Supabase SQL Editor to enable cloud Like/Dislike and admin deletion.'
                )}
          </p>
        )}

        {loading ? (
          <div className="space-y-2.5" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="glass-panel rounded-[18px] px-4 py-4 space-y-2 animate-pulse"
              >
                <div className="h-3.5 w-4/5 rounded-full bg-current opacity-10" />
                <div className="h-3 w-2/5 rounded-full bg-current opacity-10" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div
            className="glass-panel rounded-[20px] px-5 py-10 text-center text-[0.9375rem]"
            style={{ color: 'var(--muted)' }}
          >
            {pick(
              'Chưa có góp ý nào. Hãy là người đầu tiên chia sẻ điều bạn mong muốn ở Tide.',
              'No feedback yet. Be the first to share what you would like to see in Tide.'
            )}
          </div>
        ) : (
          <ul className="space-y-2.5" aria-label={pick('Danh sách góp ý công khai', 'Public feedback list')}>
            {items.map((item) => {
              const isNew = item.id === justPostedId;
              const liked = item.myReaction === 1;
              const disliked = item.myReaction === -1;
              const isConfirmingDelete = confirmDeleteId === item.id;
              const isDeleting = deletingId === item.id;

              return (
                <li
                  key={item.id}
                  data-feedback-item="true"
                  className={`glass-panel rounded-[18px] px-4 py-3.5 sm:px-5 sm:py-4 transition-colors ${
                    isNew ? 'tide-view-enter' : ''
                  }`}
                  style={isNew ? { borderColor: 'var(--accent-teal)' } : undefined}
                >
                  <p className="text-[0.95rem] leading-relaxed whitespace-pre-wrap break-words">
                    {item.message}
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div
                      className="flex items-center gap-1.5 text-[0.75rem]"
                      style={{ color: 'var(--muted)' }}
                    >
                      <span>{pick('Ẩn danh', 'Anonymous')}</span>
                      <span aria-hidden="true" className="opacity-45">
                        ·
                      </span>
                      <time dateTime={item.createdAt}>
                        {formatFeedbackRelativeTime(item.createdAt, lang)}
                      </time>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleReaction(item, 1)}
                        aria-pressed={liked}
                        aria-label={pick(
                          `Thích góp ý này (${item.likeCount})`,
                          `Like this feedback (${item.likeCount})`
                        )}
                        data-feedback-like="true"
                        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[0.75rem] font-semibold border cursor-pointer transition-all active:scale-95 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                        style={
                          liked
                            ? {
                                background: 'color-mix(in srgb, var(--accent-teal) 14%, transparent)',
                                borderColor: 'color-mix(in srgb, var(--accent-teal) 36%, transparent)',
                                color: 'var(--accent-teal)',
                              }
                            : {
                                background: 'transparent',
                                borderColor: 'var(--line)',
                                color: 'var(--muted)',
                              }
                        }
                      >
                        <ThumbsUp
                          className="w-3.5 h-3.5 shrink-0"
                          strokeWidth={liked ? 2.2 : 1.85}
                          aria-hidden="true"
                        />
                        {item.likeCount > 0 && (
                          <span className="tabular-nums">{item.likeCount}</span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleReaction(item, -1)}
                        aria-pressed={disliked}
                        aria-label={pick(
                          `Không thích góp ý này (${item.dislikeCount})`,
                          `Dislike this feedback (${item.dislikeCount})`
                        )}
                        data-feedback-dislike="true"
                        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[0.75rem] font-semibold border cursor-pointer transition-all active:scale-95 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                        style={
                          disliked
                            ? {
                                background: 'color-mix(in srgb, var(--accent-coral) 13%, transparent)',
                                borderColor: 'color-mix(in srgb, var(--accent-coral) 34%, transparent)',
                                color: 'var(--accent-coral)',
                              }
                            : {
                                background: 'transparent',
                                borderColor: 'var(--line)',
                                color: 'var(--muted)',
                              }
                        }
                      >
                        <ThumbsDown
                          className="w-3.5 h-3.5 shrink-0"
                          strokeWidth={disliked ? 2.2 : 1.85}
                          aria-hidden="true"
                        />
                        {item.dislikeCount > 0 && (
                          <span className="tabular-nums">{item.dislikeCount}</span>
                        )}
                      </button>

                      {isAdmin && (
                        isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1 ml-0.5">
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleConfirmDelete(item.id)}
                              data-feedback-confirm-delete="true"
                              className="h-7 px-2.5 rounded-full text-[0.75rem] font-bold text-white cursor-pointer transition-opacity active:scale-95 disabled:opacity-50"
                              style={{ background: 'var(--accent-coral)' }}
                            >
                              {isDeleting ? '...' : pick('Xóa', 'Delete')}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-7 px-2.5 rounded-full text-[0.75rem] font-semibold border cursor-pointer transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                              style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
                            >
                              {pick('Hủy', 'Cancel')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            aria-label={pick('Xóa góp ý này', 'Delete this feedback')}
                            title={pick('Xóa góp ý', 'Delete feedback')}
                            data-feedback-delete="true"
                            className="inline-flex items-center justify-center w-7 h-7 rounded-full border cursor-pointer transition-colors hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                            style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.9} aria-hidden="true" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
