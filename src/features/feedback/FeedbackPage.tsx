import { useI18n } from '../../lib/i18n';
import { useUiStore } from '../../store/uiStore';
import { FeedbackBoard } from './FeedbackBoard';

interface FeedbackPageProps {
  userEmail: string | null;
}

export function FeedbackPage({ userEmail }: FeedbackPageProps) {
  const { showNotice } = useUiStore();
  const { pick } = useI18n();

  return (
    <FeedbackBoard
      userEmail={userEmail}
      onSubmitted={() => {
        showNotice(
          'success',
          pick('Đã gửi góp ý ẩn danh. Cảm ơn bạn!', 'Anonymous feedback posted. Thank you!')
        );
      }}
      onDeleted={() => {
        showNotice('info', pick('Đã xóa góp ý.', 'Feedback deleted.'));
      }}
      onError={(msg) => {
        showNotice('error', msg);
      }}
    />
  );
}
