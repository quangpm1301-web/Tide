import { useState } from 'react';
import { Check, Coffee, Copy, Download, ExternalLink, Heart, MessageCircle, Sparkles, X } from 'lucide-react';
import { handleTabListKeyDown } from '../../lib/a11y';
import { SOCIAL_LINKS, SUPPORT_INFO, useI18n } from '../../lib/i18n';
import { useUiStore } from '../../store/uiStore';
import { ModalDialog } from '../ui/ModalDialog';

type PaymentChannel = 'mbbank' | 'momo';

const CHANNELS: readonly PaymentChannel[] = ['mbbank', 'momo'];

export function SupportModal() {
  const { supportOpen, closeSupport, showNotice } = useUiStore();
  const { pick } = useI18n();
  const [channel, setChannel] = useState<PaymentChannel>('mbbank');
  const [copiedField, setCopiedField] = useState<'account' | 'note' | null>(null);

  const isMb = channel === 'mbbank';
  const accentColor = isMb ? '#2563eb' : '#d82d8b';
  const glowStyle = isMb
    ? 'radial-gradient(circle at 80% 18%, rgba(37, 99, 235, 0.22), transparent 62%), radial-gradient(circle at 12% 88%, rgba(14, 165, 233, 0.16), transparent 58%)'
    : 'radial-gradient(circle at 80% 18%, rgba(216, 45, 139, 0.22), transparent 62%), radial-gradient(circle at 12% 88%, rgba(244, 114, 182, 0.16), transparent 58%)';

  const handleCopy = async (value: string, field: 'account' | 'note') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1800);
      showNotice(
        'success',
        field === 'account'
          ? pick('Đã sao chép số tài khoản 0961288579.', 'Copied account number 0961288579.')
          : pick('Đã sao chép lời nhắn ủng hộ.', 'Copied transfer note.')
      );
    } catch {
      showNotice('error', pick('Trình duyệt không hỗ trợ sao chép tự động.', 'Clipboard copy is unavailable.'));
    }
  };

  return (
    <ModalDialog
      open={supportOpen}
      onClose={closeSupport}
      titleId="support-modal-title"
      wide
    >
      <div className="space-y-5">
        {/* Header */}
        <div
          className="pb-4 flex items-start justify-between gap-4 border-b"
          style={{ borderColor: 'var(--line)' }}
        >
          <div className="flex items-center gap-3.5">
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-sm"
              style={{
                background: 'linear-gradient(135deg, rgba(244, 63, 94, 0.16), rgba(14, 165, 233, 0.16))',
                border: '1px solid var(--line)',
                color: '#f43f5e',
              }}
            >
              <Heart className="w-5 h-5 fill-current" />
            </div>
            <div>
              <h2 id="support-modal-title" className="font-title font-extrabold text-[1.35rem] leading-tight">
                {pick('Tiếp thêm nhịp sóng cho Tide', 'Fuel the Waves Behind Tide')}
              </h2>
              <p className="text-[0.875rem] mt-0.5 leading-snug" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Tide miễn phí và không quảng cáo. Nếu ứng dụng giúp ngày của bạn dịu lại, bạn có thể mời mình một ly cà phê nhé.',
                  'Tide is free and ad-free. If it brings a calmer rhythm to your day, feel free to treat me to a coffee.'
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeSupport}
            aria-label={pick('Đóng cửa sổ ủng hộ', 'Close support dialog')}
            className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-5">
          {/* Animated Channel Switcher */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div
              role="tablist"
              aria-label={pick('Chọn kênh ủng hộ', 'Choose support channel')}
              className="relative inline-grid grid-cols-2 rounded-full p-1 glass-panel min-w-[236px]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full shadow-sm tide-lang-thumb"
                style={{
                  background: accentColor,
                  transform: isMb ? 'translateX(0%)' : 'translateX(100%)',
                }}
              />
              {CHANNELS.map((ch) => {
                const active = channel === ch;
                return (
                  <button
                    key={ch}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setChannel(ch)}
                    onKeyDown={(e) => handleTabListKeyDown(e, CHANNELS, channel, setChannel)}
                    className="relative z-10 px-5 py-2 rounded-full text-[0.9375rem] font-bold cursor-pointer transition-colors duration-200"
                    style={{ color: active ? '#ffffff' : 'var(--ink)' }}
                  >
                    {ch === 'mbbank' ? 'MB Bank' : 'MoMo'}
                  </button>
                );
              })}
            </div>

            <span
              className="inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold px-3 py-1.5 rounded-full"
              style={{ background: 'var(--soft)', color: 'var(--muted)' }}
            >
              <Coffee className="w-3.5 h-3.5" />
              {pick('Quét trực tiếp bằng app ngân hàng hoặc MoMo', 'Scan with any banking app or MoMo')}
            </span>
          </div>

          {/* Creative Ocean Payment Stage */}
          <div
            className="relative rounded-3xl border p-5 md:p-6 overflow-hidden transition-[background] duration-300"
            style={{
              borderColor: 'var(--line)',
              background: glowStyle,
            }}
          >
            {/* Subtle decorative ocean wave at card bottom */}
            <svg
              aria-hidden="true"
              viewBox="0 0 600 72"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-14 opacity-25"
            >
              <path
                d="M0 36 C120 12, 230 58, 360 32 C460 12, 535 42, 600 28 L600 72 L0 72 Z"
                fill={accentColor}
              />
            </svg>

            <div className="relative z-10 grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-6 items-center">
              {/* Crisp White QR Frame with corner scan brackets + Save QR */}
              <div className="mx-auto sm:mx-0 flex flex-col items-center gap-2.5">
                <div className="relative bg-white p-3.5 rounded-2xl shadow-md inline-block">
                  {/* Corner scan brackets */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-2 left-2 w-4 h-4 rounded-tl-lg border-t-[2.5px] border-l-[2.5px]"
                    style={{ borderColor: accentColor }}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-2 right-2 w-4 h-4 rounded-tr-lg border-t-[2.5px] border-r-[2.5px]"
                    style={{ borderColor: accentColor }}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-2 left-2 w-4 h-4 rounded-bl-lg border-b-[2.5px] border-l-[2.5px]"
                    style={{ borderColor: accentColor }}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-2 right-2 w-4 h-4 rounded-br-lg border-b-[2.5px] border-r-[2.5px]"
                    style={{ borderColor: accentColor }}
                  />

                  <img
                    key={channel}
                    src={isMb ? '/qr-mbbank.png' : '/qr-momo.png'}
                    alt={
                      isMb
                        ? pick('Mã QR chuyển khoản MB Bank của PHAM MINH QUANG', 'MB Bank QR code for PHAM MINH QUANG')
                        : pick('Mã QR ví MoMo của PHAM MINH QUANG', 'MoMo QR code for PHAM MINH QUANG')
                    }
                    width={176}
                    height={176}
                    className="w-44 h-44 object-contain rounded-lg block tide-view-enter"
                  />
                </div>
                <a
                  href={isMb ? '/qr-mbbank.png' : '/qr-momo.png'}
                  download={isMb ? 'tide-mbbank-qr.png' : 'tide-momo-qr.png'}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[0.75rem] font-semibold glass-panel hover:scale-[1.03] transition-transform"
                >
                  <Download className="w-3.5 h-3.5" />
                  {pick('Tải mã QR', 'Save QR')}
                </a>
              </div>

              {/* Account Details & One-Click Copy */}
              <div className="space-y-4">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span
                    className="px-3 py-1 rounded-full text-[0.8125rem] font-extrabold text-white tracking-wide"
                    style={{ background: accentColor }}
                  >
                    {isMb ? 'MB BANK' : 'MOMO'}
                  </span>
                  <span className="text-[0.875rem] font-medium" style={{ color: 'var(--muted)' }}>
                    {isMb
                      ? pick('Ngân hàng TMCP Quân đội', 'Military Commercial Joint Stock Bank')
                      : pick('Ví điện tử MoMo (hỗ trợ quét 50+ ngân hàng)', 'MoMo E-Wallet (VietQR compatible)')}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div
                    className="rounded-2xl px-4 py-3 border flex items-center justify-between gap-3"
                    style={{ borderColor: 'var(--line)', background: 'var(--surface-strong)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-[0.75rem] font-semibold uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                        {pick('Chủ tài khoản', 'Account Holder')}
                      </div>
                      <div className="font-title font-extrabold text-[1.0625rem] tracking-tight truncate mt-0.5">
                        {SUPPORT_INFO.holderName}
                      </div>
                    </div>
                    <Sparkles className="w-4 h-4 opacity-50 shrink-0" />
                  </div>

                  <div
                    className="rounded-2xl px-4 py-3 border flex items-center justify-between gap-3"
                    style={{ borderColor: 'var(--line)', background: 'var(--surface-strong)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-[0.75rem] font-semibold uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                        {isMb ? pick('Số tài khoản', 'Account Number') : pick('Số điện thoại / STK', 'Phone / Account')}
                      </div>
                      <div className="font-title font-extrabold text-[1.2rem] tracking-[0.04em] tabular-nums mt-0.5">
                        0961 288 579
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy(SUPPORT_INFO.accountNumber, 'account')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.8125rem] font-bold cursor-pointer shrink-0 transition-transform active:scale-95"
                      style={{
                        background: copiedField === 'account' ? '#10b981' : 'var(--active-pill-bg)',
                        color: copiedField === 'account' ? '#ffffff' : 'var(--active-pill-ink)',
                      }}
                    >
                      {copiedField === 'account' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedField === 'account' ? pick('Đã chép', 'Copied') : pick('Sao chép', 'Copy')}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 px-1 pt-0.5">
                    <span className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
                      {pick('Lời nhắn gợi ý:', 'Suggested note:')}{' '}
                      <strong style={{ color: 'var(--ink)' }}>{SUPPORT_INFO.transferNote}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(SUPPORT_INFO.transferNote, 'note')}
                      className={`inline-flex items-center gap-1 text-[0.8125rem] font-semibold hover:underline cursor-pointer ${
                        isMb
                          ? 'text-blue-700 dark:text-sky-300'
                          : 'text-pink-700 dark:text-pink-300'
                      }`}
                    >
                      {copiedField === 'note' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedField === 'note' ? pick('Đã chép', 'Copied') : pick('Chép lời nhắn', 'Copy note')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Direct Feedback & Contact Bar (Facebook + Instagram) */}
          <div
            className="rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          >
            <div className="flex items-center gap-2.5">
              <MessageCircle className="w-4 h-4 shrink-0 opacity-80" />
              <div>
                <div className="text-[0.9375rem] font-bold">
                  {pick('Góp ý hoặc báo lỗi trực tiếp', 'Send Feedback or Report a Bug')}
                </div>
                <div className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
                  {pick('Nhắn thẳng cho mình qua Facebook hoặc Instagram nhé.', 'Message me directly on Facebook or Instagram.')}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <a
                href={SOCIAL_LINKS.facebook}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.875rem] font-semibold glass-panel hover:scale-[1.02] transition-transform"
              >
                <span>Facebook</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-70" />
              </a>
              <a
                href={SOCIAL_LINKS.instagram}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.875rem] font-semibold glass-panel hover:scale-[1.02] transition-transform"
              >
                <span>Instagram</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-70" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
