import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { addDividend, listDividends, replaceSyncedDividends } from '../src/db/dividends';
import { setCredentialFields } from '../src/credentials';
import { isDividendSyncOwned } from '../src/rowOwnership';
import { importDividendsRecords } from '../src/routes/dividends';
import { cacheStockName } from '../src/db/stockNames';

beforeEach(async () => resetDataDir());

test('replaceSyncedDividends: 그 계좌 기록만 API 내용으로 교체하고, 같은 내용은 id를 이어받는다', () => {
  const kept = addDividend({ broker: 'kis', accountId: '11111111-01', symbol: 'X', name: 'x', currency: 'KRW', amount: 100, paidDate: '2026-01-01', tax: 0 });
  addDividend({ broker: 'kis', accountId: '11111111-01', symbol: 'TYPO', name: 't', currency: 'KRW', amount: 5, paidDate: '2026-01-02' });
  const other = addDividend({ broker: 'kb', accountId: 'K', symbol: 'Y', name: 'y', currency: 'KRW', amount: 7, paidDate: '2026-01-03' });

  const r = replaceSyncedDividends('kis', ({ accountId }) => accountId === '11111111-01', [
    { broker: 'kis', accountId: '11111111-01', symbol: 'X', name: 'x', currency: 'KRW', amount: 100, tax: 0, paidDate: '2026-01-01' },
    { broker: 'kis', accountId: '11111111-01', symbol: 'Z', name: 'z', currency: 'KRW', amount: 50, tax: 10, paidDate: '2026-02-01' },
  ]);
  assert.deepEqual(r, { added: 1, removed: 1, unchanged: 1 });
  const all = listDividends();
  assert.ok(all.some((d) => d.id === kept.id), '같은 내용은 id 유지');
  assert.ok(all.some((d) => d.id === other.id), '다른 증권사 기록은 그대로');
  assert.ok(!all.some((d) => d.symbol === 'TYPO'), 'API에 없는 기록은 지워짐');
  assert.equal(all.find((d) => d.symbol === 'Z')?.tax, 10);

  // 두 번 돌려도 바뀌는 것이 없다
  const again = replaceSyncedDividends('kis', ({ accountId }) => accountId === '11111111-01', [
    { broker: 'kis', accountId: '11111111-01', symbol: 'X', name: 'x', currency: 'KRW', amount: 100, tax: 0, paidDate: '2026-01-01' },
    { broker: 'kis', accountId: '11111111-01', symbol: 'Z', name: 'z', currency: 'KRW', amount: 50, tax: 10, paidDate: '2026-02-01' },
  ]);
  assert.deepEqual(again, { added: 0, removed: 0, unchanged: 2 });
});

test('KIS 동기화 소유는 원화 기록만 — 직접 적은 달러(미국 주식) 배당은 교체·가져오기 대상이 아니다', async () => {
  await setCredentialFields('kis', { appKey: 'k', appSecret: 's', accountNumber: '11111111', accountProductCode: '01' });
  assert.equal(isDividendSyncOwned({ broker: 'kis', currency: 'KRW' }), true);
  assert.equal(isDividendSyncOwned({ broker: 'kis', currency: 'USD' }), false);

  const usd = addDividend({ broker: 'kis', accountId: '11111111-01', symbol: 'USX', name: 'u', currency: 'USD', amount: 3, paidDate: '2026-01-01' });
  addDividend({ broker: 'kis', accountId: '11111111-01', symbol: 'OLD', name: 'o', currency: 'KRW', amount: 9, paidDate: '2026-01-01' });
  const r = replaceSyncedDividends(
    'kis',
    (rec) => rec.currency !== 'USD' && rec.accountId === '11111111-01',
    [{ broker: 'kis', accountId: '11111111-01', symbol: 'K', name: 'k', currency: 'KRW', amount: 10, tax: 0, paidDate: '2026-02-01' }]
  );
  assert.deepEqual(r, { added: 1, removed: 1, unchanged: 0 });
  const all = listDividends();
  assert.ok(all.some((d) => d.id === usd.id), '달러 기록은 남는다');
  assert.ok(!all.some((d) => d.symbol === 'OLD'), '원화 기록은 API 내용으로 교체');
});

test('가져오기: API 동기화 증권사(키가 있는 토스)의 배당 행은 건너뛰고, 전체 교체에서도 남긴다', async () => {
  await setCredentialFields('toss', { clientId: 'test-id', clientSecret: 'test-secret' });
  cacheStockName({ symbol: 'MANUAL', name: '수동 종목', market: 'KR', currency: 'KRW', cachedAt: new Date().toISOString() });
  const synced = addDividend({ broker: 'toss', accountId: '1', symbol: 'SYNC', name: 's', currency: 'USD', amount: 1, paidDate: '2026-01-01' });

  const r = await importDividendsRecords(
    [
      { broker: 'toss', symbol: 'SYNC2', currency: 'USD', amount: 2, paidDate: '2026-01-05' },
      { broker: 'samsung', symbol: 'MANUAL', currency: 'KRW', amount: 300, paidDate: '2026-01-06', tax: '46' },
    ],
    { fullReplace: true }
  );
  assert.equal(r.skipped, 1);
  assert.equal(r.added, 1);
  const all = listDividends();
  assert.ok(all.some((d) => d.id === synced.id), '토스 기록은 시트 전체 교체에서도 남는다');
  assert.ok(!all.some((d) => d.symbol === 'SYNC2'), '토스 행은 가져오지 않는다');
  assert.equal(all.find((d) => d.symbol === 'MANUAL')?.tax, 46);
});

test('replaceSyncedDividends: since보다 이른 기록은 API가 조회하지 않은 기간이라 남긴다', () => {
  const old = addDividend({ broker: 'kiwoom', accountId: 'A1', symbol: 'OLD', name: 'o', currency: 'KRW', amount: 10, paidDate: '2014-12-31', tax: 0 });
  addDividend({ broker: 'kiwoom', accountId: 'A1', symbol: 'GONE', name: 'g', currency: 'KRW', amount: 20, paidDate: '2015-01-01', tax: 0 });

  const r = replaceSyncedDividends('kiwoom', ({ accountId }) => accountId === 'A1', [
    { broker: 'kiwoom', accountId: 'A1', symbol: 'NEW', name: 'n', currency: 'KRW', amount: 30, tax: 0, paidDate: '2026-01-01' },
  ], { since: '2015-01-01' });
  assert.deepEqual(r, { added: 1, removed: 1, unchanged: 0 });
  const syms = listDividends().map((d) => d.symbol).sort();
  assert.deepEqual(syms, ['NEW', 'OLD']);
  assert.ok(listDividends().some((d) => d.id === old.id));
});

test('replaceSyncedDividends: API가 since보다 이른 행을 주면 그 날짜까지 교체 범위를 넓힌다(중복 방지)', () => {
  addDividend({ broker: 'kiwoom', accountId: 'A1', symbol: 'OLD', name: 'o', currency: 'KRW', amount: 10, paidDate: '2014-06-01', tax: 0 });
  replaceSyncedDividends('kiwoom', ({ accountId }) => accountId === 'A1', [
    { broker: 'kiwoom', accountId: 'A1', symbol: 'OLD', name: 'o', currency: 'KRW', amount: 10, tax: 0, paidDate: '2014-06-01' },
  ], { since: '2015-01-01' });
  assert.equal(listDividends().filter((d) => d.symbol === 'OLD').length, 1);
});
