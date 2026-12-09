import type { ReactNode } from 'react';

/**
 * 요약 타일의 "기준" 표시 — 제목 오른쪽의 기간 배지(`누적`, `2026년`)와 값 아래의 범위 한 줄(+ⓘ 설명).
 * 대시보드와 종목별 수익의 배당 금액이 기간·범위가 달라 숫자가 다른 것을 한눈에 알게 한다(2026-12-09, 문구는 calc/dividendBasis.ts).
 * ⓘ 설명은 title 툴팁이 Electron에서 안 떠서 `.name-tip.help-tip` CSS 툴팁을 쓴다(키보드 포커스로도 열림).
 */
export function TileLabel({ children, badge }: { children: ReactNode; badge: string }) {
  return (
    <div className="label label-with-badge">
      <span>{children}</span>
      <span className="basis-badge">{badge}</span>
    </div>
  );
}

export function TileScope({ text, help }: { text: string; help?: string }) {
  return (
    <div className="tile-scope">
      {text}
      {help && (
        <>
          {' '}
          <span className="name-tip name-tip-below-end help-tip" data-full={help} tabIndex={0} aria-label={help}>
            ⓘ
          </span>
        </>
      )}
    </div>
  );
}
