import { useEffect, useState } from 'react';
import ActionMenu from '../../components/ActionMenu';
import CardNotice from '../../components/CardNotice';
import type { UpcomingDividendsState } from '../../components/UpcomingDividends';
import { buildIcs, dividendIcsPlan, icsIncompleteReason, type DividendIcsOptions } from '../../calc/dividendIcs';
import { downloadBlob } from '../../csv';
import { localToday } from '../../format';
import { useHideAmounts } from '../../hideAmounts';
import type { DividendRecord, UpcomingDividend } from '../../types';
import { useCardNotice } from '../settings/notify';

/**
 * 다가오는 배당을 캘린더 파일(.ics)로 저장 — 배당 달력 카드 안. 무엇을 넣을지는 calc/dividendIcs.ts.
 * 선택은 저장해 두지 않는다 — 금액 넣기가 켜진 채 남으면 모르고 클라우드 캘린더에 올릴 수 있다.
 */
export function DividendIcsMenu({
  state,
  pending,
  records,
}: {
  state: UpcomingDividendsState;
  pending: UpcomingDividend[] | null;
  records: DividendRecord[];
}) {
  const hiding = useHideAmounts();
  const [options, setOptions] = useState<DividendIcsOptions>({ payDays: true, lastBuyDays: true, amounts: false });
  const { notice, notify } = useCardNotice();
  // 가리기를 켜면 고른 것을 푼다 — 다시 껐을 때 켜진 채 돌아오지 않게
  useEffect(() => {
    if (hiding) setOptions((o) => ({ ...o, amounts: false }));
  }, [hiding]);
  if (!state.available) return null; // 키가 필요하다는 안내는 "다가오는 배당" 카드에 있다

  const loading = state.refreshing || (state.items === null && !state.error);
  const check = (key: keyof DividendIcsOptions, label: string, disabled = false) => (
    <label className="menu-row">
      <input
        type="checkbox"
        checked={options[key] && !disabled}
        disabled={disabled}
        onChange={(e) => setOptions((o) => ({ ...o, [key]: e.target.checked }))}
      />{' '}
      {label}
    </label>
  );

  function save() {
    if (state.items === null) {
      notify.fail('배당 일정을 받지 못해 파일을 만들 수 없습니다. 다가오는 배당 카드의 새로고침을 누른 뒤 다시 해 보세요.');
      return;
    }
    const today = localToday();
    const plan = dividendIcsPlan({ all: state.items, pending: pending ?? [], buyable: state.buyable ?? [], unpaid: state.unpaid, records, today }, options);
    const incomplete = icsIncompleteReason(state, today);
    if (plan.events.length === 0) {
      notify.fail(['캘린더에 넣을 일정이 없습니다.', plan.noPayDate ? `지급일이 정해지지 않은 배당이 ${plan.noPayDate}건 있습니다.` : '', incomplete].filter(Boolean).join('\n'));
      return;
    }
    downloadBlob(`mystock-dividends-${today}.ics`, new Blob([buildIcs(plan.events, new Date())], { type: 'text/calendar;charset=utf-8' })); // BOM 없이
    const counts = [plan.payDays ? `지급일 ${plan.payDays}건` : '', plan.lastBuyDays ? `마지막 매수일 ${plan.lastBuyDays}건` : ''].filter(Boolean).join(', ');
    const text = [
      `캘린더 파일을 만들었습니다(${counts}).`,
      plan.noPayDate ? `지급일이 정해지지 않은 배당 ${plan.noPayDate}건은 지급일을 넣지 않았습니다.` : '',
      incomplete ? `⚠ 빠지거나 바뀐 일정이 있을 수 있습니다. ${incomplete}` : '',
    ];
    (incomplete ? notify.info : notify.ok)(text.filter(Boolean).join('\n'));
  }

  return (
    <div className="no-print" style={{ marginBottom: 12 }}>
      <ActionMenu label="캘린더 파일로 저장" align="left">
        {check('payDays', '지급일')}
        {check('lastBuyDays', '마지막 매수일')}
        {check('amounts', '금액·수량도 넣기', hiding)}
        <p className="menu-note">
          {hiding
            ? '금액 가리기 중에는 금액을 넣을 수 없습니다.'
            : '종목 이름은 항상 들어갑니다. 캘린더는 대개 클라우드에 올라가니 금액은 필요할 때만 넣으세요.'}
        </p>
        <div className="menu-sep" />
        <button type="button" className="ghost" onClick={save} disabled={loading || !(options.payDays || options.lastBuyDays)}>
          {loading ? '일정을 받는 중…' : '.ics 파일 저장'}
        </button>
      </ActionMenu>
      <CardNotice notice={notice} />
    </div>
  );
}
