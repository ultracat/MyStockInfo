import { readJson, resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { importHoldingsRecords } from '../src/routes/holdingsStore';
import { listHoldings, replaceHoldingsFromImport, replaceSnapshot } from '../src/db/holdingsStore';
import { cacheStockName } from '../src/db/stockNames';
import type { StoredHolding } from '../src/db/holdingsStore';

// 브로커를 하나도 연동하지 않은 상태라 종목명은 캐시로만 풀린다 — 캐시에 넣은
// 심볼은 성공, 안 넣은 심볼(999999)은 "종목명 자동조회 실패"로 실패 행이 된다.
cacheStockName({ symbol: '005930', name: '삼성전자', market: 'KR', currency: 'KRW', cachedAt: new Date().toISOString() });
cacheStockName({ symbol: '000660', name: 'SK하이닉스', market: 'KR', currency: 'KRW', cachedAt: new Date().toISOString() });

const row = (broker: string, accountId: string, symbol: string) => ({
  broker,
  accountId,
  symbol,
  currency: 'KRW',
  market: 'KR',
  quantity: 10,
  averagePurchasePrice: 1000,
});

function seed(): void {
  // 수동 계좌 행 하나 + 실시간 조회가 쓴 토스 미러 행 하나
  replaceSnapshot('toss', 'T1', [
    {
      symbol: '005930',
      name: '삼성전자',
      market: 'KR',
      currency: 'KRW',
      quantity: 1,
      lastPrice: 1,
      averagePurchasePrice: 1,
      purchaseAmount: 1,
      marketValue: 1,
      profitLossAmount: 0,
      profitLossRate: 0,
      commission: null,
      tax: null,
    },
  ]);
}

beforeEach(async () => {
  resetDataDir();
  seed();
  await importHoldingsRecords([row('samsung', 'S1', '005930')]);
});

test('Sheets 전체 교체: 한 행이라도 실패하면 아무것도 바꾸지 않는다', async () => {
  const before = readJson<StoredHolding[]>('holdings.json');

  const result = await importHoldingsRecords(
    [row('mirae', 'M1', '000660'), row('mirae', 'M1', '999999')],
    { fullReplace: true }
  );

  assert.equal(result.aborted, true);
  assert.equal(result.added, 0);
  assert.deepEqual(result.failed.map((f) => f.row), [2]);
  assert.deepEqual(readJson<StoredHolding[]>('holdings.json'), before);
});

test('Sheets 전체 교체: 성공하면 수동 행만 바꾸고 API 계좌 행은 남긴다', async () => {
  const result = await importHoldingsRecords([row('mirae', 'M1', '000660')], { fullReplace: true });

  assert.equal(result.aborted, undefined);
  assert.equal(result.added, 1);
  const keys = listHoldings().map((h) => `${h.broker}/${h.accountId}/${h.symbol}`).sort();
  // samsung/S1은 시트에 없어서 지워지고, toss/T1은 동기화 소유라 남는다
  assert.deepEqual(keys, ['mirae/M1/000660', 'toss/T1/005930']);
});

test('가져오기는 API·동기화 계좌 행을 건너뛴다(skipped)', async () => {
  const result = await importHoldingsRecords([row('toss', 'T1', '000660'), row('samsung', 'S1', '000660')], {
    fullReplace: true,
  });

  assert.equal(result.skipped, 1);
  const toss = listHoldings({ broker: 'toss', accountId: 'T1' });
  assert.deepEqual(toss.map((h) => h.symbol), ['005930']); // 시트의 토스 행으로 덮어쓰지 않음
});

test('시트 행이 전부 API 계좌 것이면 수동 행을 지우지 않는다', async () => {
  const before = readJson<StoredHolding[]>('holdings.json');
  const result = await importHoldingsRecords([row('toss', 'T1', '000660')], { fullReplace: true });

  assert.equal(result.added, 0);
  assert.equal(result.skipped, 1);
  assert.deepEqual(readJson<StoredHolding[]>('holdings.json'), before);
});

test('CSV 가져오기(부분 병합)는 실패 행만 빼고 나머지를 반영한다', async () => {
  const result = await importHoldingsRecords([row('mirae', 'M1', '000660'), row('mirae', 'M1', '999999')]);

  assert.equal(result.aborted, undefined);
  assert.equal(result.added, 1);
  assert.equal(result.failed.length, 1);
  assert.equal(listHoldings({ broker: 'samsung' }).length, 1); // 다른 계좌는 그대로
});

test('CSV 가져오기: 실패한 행의 종목은 기존 저장 행을 지우지 않는다', async () => {
  // S1에 이미 저장된 999999(예전엔 이름이 풀렸던 종목)·005930이 있다
  replaceHoldingsFromImport([
    { ...row('samsung', 'S1', '005930'), name: '삼성전자' } as never,
    { ...row('samsung', 'S1', '999999'), name: '예전종목' } as never,
    { ...row('samsung', 'S1', '123456'), name: '형식오류종목' } as never,
  ]);

  const result = await importHoldingsRecords([
    row('samsung', 'S1', '000660'),
    row('samsung', 'S1', '999999'), // 종목명 조회 실패
    { ...row('samsung', 'S1', '123456'), quantity: 'abc' }, // 형식 오류
  ]);

  assert.equal(result.added, 1);
  assert.deepEqual(result.failed.map((f) => f.row), [2, 3]);
  const s1 = listHoldings({ broker: 'samsung', accountId: 'S1' });
  // 005930은 CSV에 없으니 교체로 지워지고, 실패한 999999·123456은 기존 행이 남는다
  assert.deepEqual(s1.map((h) => h.symbol).sort(), ['000660', '123456', '999999']);
  assert.equal(s1.find((h) => h.symbol === '999999')?.name, '예전종목');
});

test('CSV 가져오기: 같은 종목의 행 중 일부만 실패하면 기존 행을 남기지 않는다(이중 집계 방지)', async () => {
  // IRP 개인·회사 부담분처럼 한 종목이 두 행으로 나뉜 계좌 — 기존에 두 행이 저장돼 있다
  replaceHoldingsFromImport([
    { ...row('samsung', 'S1', '005930'), name: '삼성전자', memo: '개인' } as never,
    { ...row('samsung', 'S1', '005930'), name: '삼성전자', memo: '회사' } as never,
  ]);

  const result = await importHoldingsRecords([
    { ...row('samsung', 'S1', '005930'), quantity: 3, memo: '개인' },
    { ...row('samsung', 'S1', '005930'), quantity: 'abc', memo: '회사' }, // 형식 오류
  ]);

  assert.equal(result.added, 1);
  assert.deepEqual(result.failed.map((f) => f.row), [2]);
  const s1 = listHoldings({ broker: 'samsung', accountId: 'S1' });
  // 이번 가져오기에서 성공한 행이 있는 종목은 새 행으로 교체된다 — 기존 두 행 + 새 행이 쌓이면 수량이 세 번 잡힌다
  assert.deepEqual(
    s1.map((h) => [h.symbol, h.quantity]),
    [['005930', 3]]
  );
});

test('Sheets 전체 교체: API 계좌 행의 형식 오류(수량 0 등)는 건너뛴 행일 뿐 — 수동 행 가져오기를 취소하지 않는다', async () => {
  const result = await importHoldingsRecords(
    [{ ...row('toss', 'T1', '000660'), quantity: 0 }, { ...row('kis', 'K1', '000660'), quantity: 'abc' }, row('mirae', 'M1', '000660')],
    { fullReplace: true }
  );
  assert.equal(result.aborted, undefined);
  assert.deepEqual([result.added, result.skipped, result.failed.length], [1, 2, 0]);
  assert.deepEqual(listHoldings({ broker: 'toss' }).map((h) => h.symbol), ['005930']);

  // 수동 행의 오류는 전처럼 취소하고, 행 번호는 원래 시트 순서다
  const bad = await importHoldingsRecords([row('toss', 'T1', '000660'), { ...row('mirae', 'M1', '000660'), quantity: 0 }], { fullReplace: true });
  assert.equal(bad.aborted, true);
  assert.deepEqual(bad.failed.map((f) => f.row), [2]);
});
