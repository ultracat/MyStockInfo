import type { CardNoticeValue } from '../pages/settings/notify';

/**
 * 카드 안의 결과 문구 — 누른 버튼 바로 아래에 둔다(pages/settings/notify.ts `useCardNotice`). 화면 낭독기가 읽도록 오류는 `alert`,
 * 나머지는 `status`다. `status`는 글이 바뀔 때 읽히므로 문구가 없을 때도 빈 자리를 남겨 둔다.
 */
export default function CardNotice({ notice }: { notice: CardNoticeValue | null }) {
  const error = notice?.kind === 'error';
  return (
    <>
      <div role="status">
        {notice && !error && (
          <p className={`card-notice ${notice.kind === 'good' ? 'text-good' : 'card-notice-info'}`}>{notice.text}</p>
        )}
      </div>
      {error && (
        <p role="alert" className="card-notice text-critical">
          {notice.text}
        </p>
      )}
    </>
  );
}
