import { formatLocalDateTime, plain } from '@frontend/format';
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
  watchlist: '관심종목',
  meta: 'Meta',
};

export interface SheetsRow {
  label: string;
  value: string;
}

/** 시각·환율이 지금 연결된 시트의 것이 아니다 — 시트를 바꾸고 아직 새 시트에서 가져오지 못했다. */
export function isFromPreviousSheet(state: { spreadsheetId: string | null; importedFrom?: string | null; lastImportAt: string | null }): boolean {
  return state.lastImportAt !== null && !!state.importedFrom && state.importedFrom !== state.spreadsheetId;
}

export const PREVIOUS_SHEET_TEXT = '이 시트에서는 아직 가져오지 않았습니다. 위 시각과 환율은 이전 시트의 것입니다.';

/** 마지막 가져오기·PC 내보낸 시각 — 한 줄씩. 아직 가져온 적이 없으면 빈 배열(화면이 안내 문구를 보인다). `previous`면 이전 시트의 값이라고 적는다. */
export function sheetsTimeRows(state: { lastImportAt: string | null; exportedAt: string | null }, previous = false): SheetsRow[] {
  if (!state.lastImportAt) return [];
  const of = previous ? '이전 시트 · ' : '';
  return [
    { label: `${of}마지막 가져오기`, value: formatLocalDateTime(state.lastImportAt) },
    { label: `${of}PC 내보낸 시각`, value: state.exportedAt ? formatLocalDateTime(state.exportedAt) : '알 수 없음' },
  ];
}

/** PC 기준 환율 줄 — 없으면 null. */
export function sheetsFxRow(rate: number | null, previous = false): SheetsRow | null {
  return rate !== null && rate > 0 ? { label: `${previous ? '이전 시트 · ' : ''}PC 기준 환율`, value: `${plain.krw2dp.format(rate)}원` } : null;
}

function badRows(rows: number[] = []): string {
  const shown = rows.slice(0, 5).join('·');
  return `${shown}${rows.length > 5 ? ` 외 ${rows.length - 5}` : ''}행 형식 오류`;
}

function skipReason(s: TabSkip): string {
  if (s.reason === 'missing') return '탭 없음';
  if (s.reason === 'header') return '헤더가 맞지 않음';
  return badRows(s.rows);
}

/** 건너뛴 탭 한 줄 — 없으면 null. */
export function sheetsSkippedText(skipped: TabSkip[]): string | null {
  const tabs = skipped.filter((s) => s.reason !== 'apiRows').map((s) => `${TAB_LABELS[s.tab]}(${skipReason(s)})`);
  const lines = tabs.length > 0 ? [`가져오지 않은 탭: ${tabs.join(', ')} — 이 탭은 이전 데이터를 그대로 둡니다.`] : [];
  const api = skipped.find((s) => s.reason === 'apiRows');
  if (api) lines.push(`API로 연결하는 증권사의 매매내역은 가져오지 못해(${badRows(api.rows)}) 이전 것을 그대로 둡니다. 나머지 매매내역은 새로 가져왔습니다.`);
  return lines.length > 0 ? lines.join(' ') : null;
}

/** 보유 탭에서 뺀 행(수량 0이거나 형식이 틀림) — 없으면 null. */
export function droppedHoldingsText(dropped: number): string | null {
  return dropped > 0 ? `수량이 0이거나 형식이 맞지 않는 보유 ${dropped}건은 뺐습니다.` : null;
}

/** 연결된 시트 ID 표시 — 끝 6자만(길어서 좁은 화면을 넘친다). */
export function shortSheetId(id: string): string {
  return id.length > 10 ? `…${id.slice(-6)}` : id;
}
