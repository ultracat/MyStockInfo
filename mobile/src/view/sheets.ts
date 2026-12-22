import { formatLocalDateTime } from '@frontend/format';
import type { SheetTab } from '@mystock/backend/core';
import type { TabSkip } from '../sheets/sheetImport';

// 설정 Google 카드 문구 — 순수(테스트). 시각은 format.ts 공용 함수(이 휴대폰 시간대).

const TAB_LABELS: Record<SheetTab, string> = {
  holdings: '보유종목',
  trades: '매매내역',
  dividends: '배당',
  accountLabels: '계좌 별칭',
  snapshots: '월별 흐름',
  fxMonthly: '배당 월평균 환율',
  meta: 'Meta',
};

/** "마지막 가져오기: … · PC 내보낸 시각: …" — 아직 없으면 안내. */
export function sheetsStatusText(state: { lastImportAt: string | null; exportedAt: string | null }): string {
  if (!state.lastImportAt) return '아직 가져오지 않았습니다.';
  const pc = state.exportedAt ? formatLocalDateTime(state.exportedAt) : '알 수 없음';
  return `마지막 가져오기: ${formatLocalDateTime(state.lastImportAt)} · PC 내보낸 시각: ${pc}`;
}

const krw = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });

/** "PC 기준 환율: 1,350.5원" — 없으면 null. */
export function sheetsFxText(rate: number | null): string | null {
  return rate !== null && rate > 0 ? `PC 기준 환율: ${krw.format(rate)}원` : null;
}

function skipReason(s: TabSkip): string {
  if (s.reason === 'missing') return '탭 없음';
  if (s.reason === 'header') return '헤더가 맞지 않음';
  const rows = s.rows ?? [];
  const shown = rows.slice(0, 5).join('·');
  return `${shown}${rows.length > 5 ? ` 외 ${rows.length - 5}` : ''}행 형식 오류`;
}

/** 건너뛴 탭 한 줄 — 없으면 null. */
export function sheetsSkippedText(skipped: TabSkip[]): string | null {
  if (skipped.length === 0) return null;
  const parts = skipped.map((s) => `${TAB_LABELS[s.tab]}(${skipReason(s)})`);
  return `가져오지 않은 탭: ${parts.join(', ')} — 이 탭은 이전 데이터를 그대로 둡니다.`;
}

/** 연결된 시트 ID 표시 — 끝 6자만(길어서 좁은 화면을 넘친다). */
export function shortSheetId(id: string): string {
  return id.length > 10 ? `…${id.slice(-6)}` : id;
}
