import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phase1Routes } from '@mystock/backend/core';
import { createInAppTransport } from '../src/inAppTransport';
import { createSheetMonthlyAvgRoute, MONTHLY_AVG_PATH } from '../src/sheets/fxMonthlyRoute';
import type { SheetFxMonthly } from '../src/sheets/sheetImport';

// 폰의 월평균 환율 라우트 — PC가 시트 FxMonthly 탭으로 내보낸 값(한국수출입은행 월평균)을 그대로 돌려준다. 값은 가짜.

const FILE: SheetFxMonthly = { spreadsheetId: 'fake-sheet', exportedAt: '2026-12-22T06:05:00.000Z', rates: { '2026-01': 1400, '2026-03': 1450.25 } };

function route(file: SheetFxMonthly | null, connected: string | null) {
  return createSheetMonthlyAvgRoute({ read: () => file, isValidSource: (id) => id !== undefined && id === connected });
}

test('연결된 시트에서 받은 달은 PC 값, 없는 달은 null — 데스크톱 라우트와 같은 응답 모양', async () => {
  const reply = await route(FILE, 'fake-sheet').handler({ params: {}, query: { months: '2026-01, 2026-02,2026-03,2026-01' }, body: undefined });
  assert.deepEqual(reply, {
    status: 200,
    json: { '2026-01': { rate: 1400, sampleCount: 0 }, '2026-02': null, '2026-03': { rate: 1450.25, sampleCount: 0 } },
  });
});

test('연결 해제·다른 시트·파일 없음이면 모든 달 null(현재 환율로 되돌아간다)', async () => {
  for (const r of [route(FILE, null), route(FILE, 'other-sheet'), route(null, 'fake-sheet')]) {
    const reply = await r.handler({ params: {}, query: { months: '2026-01' }, body: undefined });
    assert.deepEqual(reply, { status: 200, json: { '2026-01': null } });
  }
});

test('앱 안 전송에서 코어 라우트보다 먼저 잡힌다', async () => {
  const transport = createInAppTransport([route(FILE, 'fake-sheet'), ...phase1Routes]);
  const res = await transport('GET', `${MONTHLY_AVG_PATH}?months=2026-03`, undefined);
  assert.deepEqual(res, { status: 200, json: { '2026-03': { rate: 1450.25, sampleCount: 0 } } });
});
