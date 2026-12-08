import { useI18n } from '../../lib/i18n';
import { useUiStore } from '../../store/uiStore';
import { FeedbackBoard } from './FeedbackBoard';

export function FeedbackPage() {
  const { showNotice } = useUiStore();
  const { pick } = useI18n();

  return (
    <FeedbackBoard
      onSubmitted={() => {
        showNotice(
          'success',
          pick('Đã gửi góp ý ẩn danh. Cảm ơn bạn!', 'Anonymous feedback posted. Thank you!')
        );
      }}
    />
  );
}
