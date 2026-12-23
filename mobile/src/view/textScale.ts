// iOS 글자 크기 — 네이티브가 준 Dynamic Type 배율을 CSS `-webkit-text-size-adjust` 값으로 바꾼다(글자만 커지고 여백·배치는 그대로,
// Android WebView의 textZoom과 같다). 순수(테스트). Android는 WebView가 알아서 하므로 쓰지 않는다.

const MIN_SCALE = 0.8;
/** Android 14의 가장 큰 글꼴 배율과 같다. iOS 접근성 크기는 3배를 넘는다. */
const MAX_SCALE = 2;
/** 자리가 좁거나 원래 큰 글자(하단 탭, 총자산, 월별 막대의 달)의 상한. */
const MAX_COMPACT_SCALE = 1.3;

export type TextSizes = { text: string; compact: string };

export function iosTextSizes(scale: unknown): TextSizes {
  const value = typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1;
  const percent = (max: number) => `${Math.round(Math.min(max, Math.max(MIN_SCALE, value)) * 100)}%`;
  return { text: percent(MAX_SCALE), compact: percent(MAX_COMPACT_SCALE) };
}
