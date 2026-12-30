import type { ActiveWarning } from '../types';

/** `2026-12-01` → 올해면 `12.01`, 다른 해면 `2026.12.01`. 모르는 형식은 그대로. */
function shortDate(ymd: string, year: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const dotted = ymd.replaceAll('-', '.');
  return ymd.startsWith(`${year}-`) ? dotted.slice(5) : dotted;
}

/** 매수 유의사항 배지에 붙일 기간("12.01~12.31", 끝이 정해지지 않았으면 "12.01~"). 같은 라벨이 여러 번이면 쉼표로. 날짜가 없으면 빈 글. */
export function warningPeriod(warnings: ActiveWarning[], label: string, today: string): string {
  const year = today.slice(0, 4);
  const periods = warnings
    .filter((w) => w.label === label && w.startDate)
    .map((w) => `${shortDate(w.startDate!, year)}~${w.endDate ? shortDate(w.endDate, year) : ''}`);
  return [...new Set(periods)].join(', ');
}
