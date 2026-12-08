import { describe, expect, it } from 'vitest';
import {
  applyOptimisticReaction,
  FEEDBACK_MAX_LENGTH,
  formatFeedbackRelativeTime,
  isFeedbackAdmin,
  normalizeFeedbackMessage,
  validateFeedbackMessage,
  type PublicFeedbackItem,
} from '../../lib/feedbackService';
import { sanitizeInternalReturnPath } from '../../lib/authFlow';
import { parseSectionFromLocation, SECTION_PATHS } from '../../store/uiStore';

describe('Anonymous Public Feedback helpers & routing', () => {
  it('normalizes whitespace and collapses excessive newlines', () => {
    expect(normalizeFeedbackMessage('  Xin chào\r\n\r\n\r\nTide!  ')).toBe('Xin chào\n\nTide!');
  });

  it('validates minimum and maximum message length in vi and en', () => {
    expect(validateFeedbackMessage('  hi ', 'vi').ok).toBe(false);
    expect(validateFeedbackMessage('  hi ', 'en').ok).toBe(false);

    const valid = validateFeedbackMessage('  Thêm hẹn giờ Pomodoro trong mục Thư giãn nhé!  ', 'vi');
    expect(valid).toEqual({
      ok: true,
      message: 'Thêm hẹn giờ Pomodoro trong mục Thư giãn nhé!',
    });

    const overLimit = 'a'.repeat(FEEDBACK_MAX_LENGTH + 1);
    expect(validateFeedbackMessage(overLimit, 'vi').ok).toBe(false);
    expect(validateFeedbackMessage('a'.repeat(FEEDBACK_MAX_LENGTH), 'en').ok).toBe(true);
  });

  it('formats relative timestamps concisely in vi and en', () => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    expect(formatFeedbackRelativeTime('2026-12-08T11:59:40Z', 'vi', now)).toBe('Vừa xong');
    expect(formatFeedbackRelativeTime('2026-12-08T11:59:40Z', 'en', now)).toBe('Just now');
    expect(formatFeedbackRelativeTime('2026-12-08T11:45:00Z', 'vi', now)).toBe('15 phút trước');
    expect(formatFeedbackRelativeTime('2026-12-08T09:00:00Z', 'en', now)).toBe('3h ago');
    expect(formatFeedbackRelativeTime('2026-12-06T12:00:00Z', 'vi', now)).toBe('2 ngày trước');
  });

  it('wires /feedback across NavSection routing and internal return path sanitization', () => {
    expect(SECTION_PATHS.feedback).toBe('/feedback');
    expect(parseSectionFromLocation('/feedback')).toBe('feedback');
    expect(parseSectionFromLocation('/', '?section=feedback')).toBe('feedback');
    expect(sanitizeInternalReturnPath('/feedback')).toBe('/feedback');
  });

  it('recognizes only quangpm1301@gmail.com as feedback admin', () => {
    expect(isFeedbackAdmin('quangpm1301@gmail.com')).toBe(true);
    expect(isFeedbackAdmin('  QUANGPM1301@GMAIL.COM ')).toBe(true);
    expect(isFeedbackAdmin('other@gmail.com')).toBe(false);
    expect(isFeedbackAdmin(null)).toBe(false);
    expect(isFeedbackAdmin(undefined)).toBe(false);
    expect(isFeedbackAdmin('')).toBe(false);
  });

  it('toggles and switches optimistic like/dislike reactions accurately', () => {
    const base: PublicFeedbackItem = {
      id: 'fb-1',
      message: 'Test',
      createdAt: '2026-12-08T12:00:00Z',
      likeCount: 2,
      dislikeCount: 1,
      myReaction: 0,
    };

    const liked = applyOptimisticReaction(base, 1);
    expect(liked).toMatchObject({ likeCount: 3, dislikeCount: 1, myReaction: 1 });

    // Clicking like again removes like
    const unliked = applyOptimisticReaction(liked, 1);
    expect(unliked).toMatchObject({ likeCount: 2, dislikeCount: 1, myReaction: 0 });

    // Switching directly from like to dislike
    const switchedToDislike = applyOptimisticReaction(liked, -1);
    expect(switchedToDislike).toMatchObject({ likeCount: 2, dislikeCount: 2, myReaction: -1 });

    // Clicking dislike again removes dislike
    const unDisliked = applyOptimisticReaction(switchedToDislike, -1);
    expect(unDisliked).toMatchObject({ likeCount: 2, dislikeCount: 1, myReaction: 0 });
  });
});
