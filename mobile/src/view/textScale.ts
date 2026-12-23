// iOS 글자 크기 — 네이티브가 준 Dynamic Type 배율을 mobile.css의 글자 크기에 곱할 값으로 자른다(글자만 커지고 여백은 그대로,
// Android WebView의 textZoom과 같다). 순수(테스트). Android는 WebView가 알아서 하므로 쓰지 않는다.

const MIN_SCALE = 0.8;
/** 이보다 크면 휴대폰 폭에서 카드·제목 줄이 깨진다(2026-12-24 시뮬레이터). Android에서 확인한 1.3배보다 조금 크게. */
const MAX_SCALE = 1.5;
/** 자리가 좁거나 원래 큰 글자(하단 탭, 총자산, 월별 막대의 달)의 상한. */
const MAX_COMPACT_SCALE = 1.2;

export type TextScales = { text: number; compact: number };

export function iosTextScales(scale: unknown): TextScales {
  const value = typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1;
  const clamp = (max: number) => Math.round(Math.min(max, Math.max(MIN_SCALE, value)) * 100) / 100;
  return { text: clamp(MAX_SCALE), compact: clamp(MAX_COMPACT_SCALE) };
}
