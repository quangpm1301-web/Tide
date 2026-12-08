import { useCallback, useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import {
  FEEDBACK_MAX_LENGTH,
  fetchPublicFeedback,
  formatFeedbackRelativeTime,
  submitPublicFeedback,
  type PublicFeedbackItem,
} from '../../lib/feedbackService';
import { useI18n } from '../../lib/i18n';
import { FeedbackIcon } from '../../components/ui/FeedbackIcon';

interface FeedbackBoardProps {
  onSubmitted?: (source: 'cloud' | 'local') => void;
}

export function FeedbackBoard({ onSubmitted }: FeedbackBoardProps) {
  const { lang, pick } = useI18n();
  const [items, setItems] = useState<PublicFeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [justPostedId, setJustPostedId] = useState<string | null>(null);
  const [, setTimeTick] = useState(0);

  const loadFeedback = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetchPublicFeedback(60);
      setItems(res.items);
      setNeedsSetup(Boolean(res.needsSetup));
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

        {needsSetup && (
          <p
            className="rounded-2xl px-4 py-2.5 text-[0.8125rem] border"
            style={{
              borderColor: 'var(--line)',
              background: 'var(--soft)',
              color: 'var(--muted)',
            }}
          >
            {pick(
              'Bảng góp ý đang tạm lưu trên thiết bị này. Chạy tệp supabase/feedback_schema.sql trong Supabase SQL Editor để đồng bộ công khai cho mọi người.',
              'Feedback is temporarily stored on this device. Run supabase/feedback_schema.sql in Supabase SQL Editor to enable shared public storage.'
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
                  <div
                    className="mt-2 flex items-center gap-1.5 text-[0.75rem]"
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
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
