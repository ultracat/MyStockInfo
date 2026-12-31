import { createHmac } from 'node:crypto';

// 비중만 보내기의 숫자 — 정확한 비중은 내보내지 않는다.
//
// 왜: 국내 주식 수량은 정수이고 주가는 공개돼 있다. 0.1% 단위 비중이면 "모든 종목의 수량이 정수가 되는 가장 작은 총액"을 찾는 것만으로 총액과
// 수량이 거의 맞는다(2026-12-31 보안 검토에서 10~15종목·2천만~5천만 원이면 20번 중 20번). 그래서 둘을 함께 쓴다.
// 1. 몫은 모두 5% 너비의 구간 글자로만("10~15%").
// 2. 구간을 정하기 전에 종목마다 **고정된** 비밀 배율(±10%)을 곱한다. 구간만 쓰면 주가가 움직여 구간이 바뀌는 순간을 여러 날 지켜보고 그날의
//    정확한 비중을 알아낼 수 있다. 배율이 고정이라 여러 번 읽어도 평균이 나지 않고, 합계(계좌·통화·배당)도 같은 배율의 합이라 견줘도 더 나오지 않는다.
// 남는 것: 한 주는 있으므로 비싼 주식을 적게 가진 작은 포트폴리오는 총액의 아래쪽을 짐작할 수 있다. 측정값은 notes/AI-연결.md.

export const BAND_WIDTH = 5;
export const BLUR = 0.1;

/** 종목(또는 현금 등 항목)의 고정 배율 — 0.9~1.1. */
export function blurOf(seed: string, key: string): number {
  return 1 + BLUR * (2 * (createHmac('sha256', seed).update(key).digest().readUInt32BE(0) / 0xffffffff) - 1);
}

/** 몫 → "10~15%" · "5% 미만" · "없음". 전체를 모르면 null. */
export function shareBand(part: number, whole: number): string | null {
  if (!(whole > 0)) return null;
  if (part === 0) return '없음';
  const v = (part / whole) * 100;
  const lo = v >= 95 && v <= 100 + 1e-9 ? 95 : Math.floor(v / BAND_WIDTH) * BAND_WIDTH;
  return lo <= 0 ? `${BAND_WIDTH}% 미만` : `${lo}~${lo + BAND_WIDTH}%`;
}

const STEPS = [5, 10, 20, 50, 100, 200, 500, 1000, 5000];

/**
 * 전체 수익률의 구간 — 종목별 수익률은 따로 나가므로, 전체 수익률이 자세하면 두세 종목의 비중을 거꾸로 풀 수 있다.
 * 종목 수익률이 벌어진 만큼(차이의 10%) 구간을 넓힌다.
 */
export function returnBand(value: number, cost: number, returns: number[]): string | null {
  if (!(cost > 0)) return null;
  const spread = returns.length ? Math.max(...returns) - Math.min(...returns) : 0;
  const step = STEPS.find((s) => s >= spread * 10) ?? STEPS[STEPS.length - 1]; // spread는 비율(1 = 100%)
  const lo = Math.floor(((value / cost - 1) * 100) / step) * step;
  return `${lo}~${lo + step}%`;
}

/** 큰 구간부터 줄 세우는 값 — 같은 구간 안의 순서는 이름으로 정한다(크기순이면 순서가 비중을 더 알려 준다). */
export const bandRank = (band: string | null): number => (band === null ? -2 : band === '없음' ? -1 : (Number(/^(\d+)~/.exec(band)?.[1] ?? 0)));
