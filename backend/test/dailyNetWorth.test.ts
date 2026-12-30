import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { BrokerTokenRevokedError } from '@ultracat/korea-broker-api';
import { getBrokerAdapter } from '../src/brokerIds';
import { clearBrokerRevokedNotice } from '../src/brokerRevokedNotice';
import { clearCredential, setCredentialFields } from '../src/credentials';
import { maybeCaptureDailyNetWorth, resetDailyNetWorth } from '../src/dailyNetWorth';
import { replaceAllHoldings, replaceSnapshot } from '../src/db/holdingsStore';
import { updatePlanner } from '../src/db/planner';
import { listSnapshots, upsertSnapshot } from '../src/db/portfolioSnapshots';
import { setUsdKrwRate } from '../src/db/settings';

// 순자산 하루 한 번 자동 기록(dailyNetWorth.ts)과 저장된 보유 라우트(routes/storedHoldings.ts). 토스 어댑터의 조회 함수만 바꿔 끼운다 —
// 바깥 요청은 setup.ts가 막으므로 토큰을 발급하려 들면 실패한다. 계좌·종목·금액은 가짜다.
const at = (s: string) => Date.parse(`${s}+09:00`);
const MONDAY = at('2026-12-28T15:45:00');
const HOUR = 60 * 60_000;
const DATE = '2026-12-28';

const toss = getBrokerAdapter('toss');
const position = (o: object = {}) => ({ symbol: '000001', name: '가짜전자', market: 'KR', currency: 'KRW', quantity: 2, lastPrice: 100, averagePurchasePrice: 75, purchaseAmount: 150, marketValue: 200, profitLossAmount: 50, profitLossRate: 0.33, ...o });
let portfolio: () => object = () => ({});
let calls = 0;
toss.listAccounts = async () => [{ id: '1', accountNumber: '123-45-678901', accountType: 'GENERAL' }] as never;
toss.getPortfolio = (async () => {
  calls++;
  return { broker: 'toss', accountId: '1', cashBalanceKrw: 1000, cashBalanceUsd: 0, positions: [position()], ...portfolio() };
}) as never;
console.warn = () => {};
console.error = () => {};

beforeEach(async () => {
  resetDataDir();
  resetDailyNetWorth();
  calls = 0;
  portfolio = () => ({});
  setUsdKrwRate(1000);
  await setCredentialFields('toss', { clientId: 'fake-id', clientSecret: 'fake-secret' });
  clearBrokerRevokedNotice('toss');
});

test('평일 장 마감 뒤 기록이 없으면 주식·예수금·직접 입력 자산을 더해 한 번 적는다(키 없는 증권사는 건너뜀)', async () => {
  updatePlanner({ manualAssets: [{ id: 'l', name: '가짜대출', kind: 'LOAN', amountKrw: 300, updatedOn: '2026-12-01' }] });
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY), 'recorded');
  assert.deepEqual(listSnapshots(), [{ date: DATE, totalMarketValueKrw: 200, totalPurchaseAmountKrw: 150, totalProfitLossKrw: 50, totalAssetsKrw: 900 }]);
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY + 2 * HOUR), 'exists');
  assert.equal(calls, 1);
});

test('주말과 장 마감 전에는 증권사를 부르지 않는다', async () => {
  for (const t of ['2026-12-26T18:00:00', '2026-12-27T18:00:00', '2026-12-28T15:39:00', '2026-12-29T00:10:00']) {
    assert.equal(await maybeCaptureDailyNetWorth(at(t)), 'not-due', t);
  }
  assert.equal(calls, 0);
});

test('화면이 적은 기록은 덮어쓰지 않는다 — 받는 도중에 적었어도', async () => {
  const screen = { date: DATE, totalMarketValueKrw: 7, totalPurchaseAmountKrw: 7, totalProfitLossKrw: 0 };
  portfolio = () => {
    upsertSnapshot(screen);
    return {};
  };
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY), 'exists');
  assert.deepEqual(listSnapshots(), [screen]);
});

test('계좌 실패·일부 시장 실패·환율 없음이면 적지 않고, 한 시간 뒤에 다시 해 본다', async () => {
  const cases: [string, () => object][] = [
    ['계좌', () => { throw new Error('boom'); }],
    ['시장', () => ({ failedMarkets: ['US'] })],
    ['환율', () => { setUsdKrwRate(null); return { positions: [position(), position({ symbol: 'FAKE', currency: 'USD' })] }; }],
  ];
  for (const [name, broken] of cases) {
    resetDailyNetWorth();
    portfolio = broken;
    assert.equal(await maybeCaptureDailyNetWorth(MONDAY), 'incomplete', name);
    assert.deepEqual(listSnapshots(), [], name);
  }
  portfolio = () => ({});
  calls = 0;
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY + HOUR - 1), 'waiting');
  assert.equal(calls, 0);
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY + HOUR), 'recorded');
});

test('예수금만 못 받으면 주식만 적는다', async () => {
  portfolio = () => ({ cashBalanceKrw: null });
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY), 'recorded');
  assert.equal('totalAssetsKrw' in listSnapshots()[0], false);
});

test('토스가 다른 기기에 밀려나 있으면 적지 않고, 다시 연결 전까지 증권사를 부르지도 않는다', async () => {
  portfolio = () => {
    throw new BrokerTokenRevokedError('toss');
  };
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY), 'incomplete');
  portfolio = () => ({});
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY + 2 * HOUR), 'revoked');
  assert.equal(calls, 1);
  assert.deepEqual(listSnapshots(), []);
  clearBrokerRevokedNotice('toss'); // 사용자가 다시 연결
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY + 2 * HOUR), 'recorded');
});

test('받는 도중 키가 바뀌면 적지 않는다', async () => {
  portfolio = () => {
    clearBrokerRevokedNotice('toss');
    return {};
  };
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY), 'incomplete');
  assert.deepEqual(listSnapshots(), []);
});

test('연결된 증권사도 보유도 없으면 0원을 적지 않는다', async () => {
  clearCredential('toss');
  assert.equal(await maybeCaptureDailyNetWorth(MONDAY), 'incomplete');
  assert.deepEqual(listSnapshots(), []);
});

test('GET /api/stored-holdings: 키를 지운 증권사의 옛 행은 빼고, 증권사를 부르지 않으며, API 증권사의 마지막 조회 시각을 준다', async () => {
  replaceAllHoldings([
    { broker: 'samsung', accountId: 'a', symbol: '000002', name: '가짜화학', currency: 'KRW', quantity: 1, averagePurchasePrice: 10 },
    { broker: 'nh', accountId: 'b', symbol: '000003', name: '가짜건설', currency: 'KRW', quantity: 1, averagePurchasePrice: 10 },
  ], () => false);
  const before = Date.now();
  replaceSnapshot('toss', '1', [position()] as never);
  const server = (await import('../src/server')).createApp({ apiToken: 't' }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/stored-holdings`, { headers: { Authorization: 'Bearer t' } });
    const body = (await res.json()) as { rows: { broker: string }[]; fetchedAt: string };
    assert.deepEqual(body.rows.map((r) => r.broker).sort(), ['samsung', 'toss']);
    assert.ok(Date.parse(body.fetchedAt) >= before - 1);
    assert.equal(calls, 0);
  } finally {
    server.close();
  }
});

test('휴대폰에는 실리지 않고(코어 라우트 아님), 화면과 같이 쓰는 계산은 아무것도 import하지 않는다', async () => {
  const { phase1Routes } = await import('../src/core');
  assert.ok(!phase1Routes.some((r) => r.path.startsWith('/stored-holdings')));
  const src = fs.readFileSync(path.join(__dirname, '../src/shared/netWorth.ts'), 'utf-8');
  assert.doesNotMatch(src, /^\s*(import|export)\b[^\n]*\bfrom\b|\brequire\(|\bimport\(/m);
});
