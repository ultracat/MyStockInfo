import type { RouteDef } from '@mystock/backend/core';
import type { SheetFxMonthly } from './sheetImport';

// 폰의 월평균 환율 라우트 — 코어 `/market-info/exchange-rate/monthly-avg`는 한국수출입은행 키로 받는데 폰에는 그 키가 없다
// (mobilePlatform secrets = null → 늘 null → 달러 배당이 현재 환율로 바뀌어 PC와 금액이 달랐다, 2026-12-22 실기기).
// 그래서 PC가 시트 FxMonthly 탭으로 내보낸 월평균(sheetFxMonthly.json)을 같은 응답 모양으로 돌려준다. 앱 안 전송에서 코어 라우트보다 앞에 둔다(boot.ts).
// 출처(지금 연결된 시트 또는 가져온 파일)가 유효한 값만 쓴다 — 연결 해제·다른 시트면 모든 달 null(화면은 현재 환율로 되돌아가고 그렇다고 표시한다).
// 노트: mobile/notes/모바일-골격.md "올해 배당이 PC와 조금 다른 이유"

export const MONTHLY_AVG_PATH = '/market-info/exchange-rate/monthly-avg';

export interface FxMonthlySources {
  read(): SheetFxMonthly | null;
  /** 월평균 파일에 적힌 출처(시트 ID 또는 `'file'`)를 지금 써도 되는지(phoneFileImport.ts `isPcSourceValid`). */
  isValidSource(sourceId: string | undefined): boolean;
}

export function createSheetMonthlyAvgRoute(src: FxMonthlySources): RouteDef {
  return {
    method: 'GET',
    path: MONTHLY_AVG_PATH,
    handler: async (req) => {
      const months = [...new Set((req.query.months ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
      const file = src.read();
      const rates = file && src.isValidSource(file.spreadsheetId) ? file.rates : {};
      // sampleCount는 PC가 평균 낸 영업일 수인데 시트에는 싣지 않는다(화면은 rate만 쓴다) — 0.
      const json = Object.fromEntries(
        months.map((m) => [m, Object.hasOwn(rates, m) && rates[m] > 0 ? { rate: rates[m], sampleCount: 0 } : null]),
      );
      return { status: 200, json };
    },
  };
}
