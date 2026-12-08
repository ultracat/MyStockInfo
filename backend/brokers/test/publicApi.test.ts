// 공개 입구의 이름 규칙 — 증권사 함수는 증권사 이름을 달고, 공용 날짜 도우미는 /util에 둔다(0.1.0 전에 정리, 배포 뒤엔 빼면 호환이 깨진다).
// 공개 함수가 돌려주는 타입은 이름으로도 가져올 수 있어야 한다(아래 import type은 typecheck:test가 검사).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as lib from '../src';
import * as util from '../src/util';
import type {
  TossDailyCandle, TossExchangeRateResponse, TossIndicatorCandle, TossPriceItem, TossSector, TossStockWarning,
  NhAccount, CashFlowSummary, KisRow,
} from '../src';

export type _PublicReturnTypes = [TossDailyCandle, TossExchangeRateResponse, TossIndicatorCandle, TossPriceItem, TossSector, TossStockWarning, NhAccount, CashFlowSummary, KisRow<'FHKST66430300', 'output'>];

test('증권사 접두가 없는 내부 도우미는 메인 입구에 없다', () => {
  for (const name of ['displayNameOf', 'toHeldShareClass', 'monthsAgo', 'toMonthlyList']) assert.ok(!(name in lib), name);
  for (const name of ['tossDisplayName', 'tossHeldShareClass', 'tossMonthlyCloseList']) assert.equal(typeof (lib as Record<string, unknown>)[name], 'function', name);
});

test('kstMonthsAgo: 한국 날짜 기준 n달 전의 YYYY-MM(/util)', () => {
  // 2026-01-31 20:00 UTC = 2026-02-01 05:00 KST — PC 시간대가 UTC면 예전 구현은 1월로 셌다
  const now = Date.UTC(2026, 0, 31, 20);
  assert.equal(util.kstMonthsAgo(0, now), '2026-02');
  assert.equal(util.kstMonthsAgo(1, now), '2026-01');
  assert.equal(util.kstMonthsAgo(2, now), '2025-12');
  assert.equal(util.kstMonthsAgo(14, now), '2024-12');
});
