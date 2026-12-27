import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addedTradeNotice, knownAccountIds, resolveAccountId, type TradesView } from '../src/calc/tradeAdd';
import type { AccountLabel } from '../src/types';

const IRP = '123-45-678901';
const labels = [{ broker: 'kb', accountId: IRP, label: '연습 IRP' }] as AccountLabel[];

test('계좌 후보: 고른 증권사의 매매내역·별칭·KB 연동 계좌를 겹치지 않게 모은다', () => {
  const trades = [
    { broker: 'kb' as const, accountId: IRP },
    { broker: 'kb' as const, accountId: '123-45-000002' },
    { broker: 'samsung' as const, accountId: 'S1' },
  ];
  assert.deepEqual(knownAccountIds('kb', trades, labels, '123-45-000001'), [IRP, '123-45-000002', '123-45-000001']);
  assert.deepEqual(knownAccountIds('samsung', trades, labels, '123-45-000001'), ['S1']);
});

test('계좌 표기: 숫자가 모두 같은 기존 계좌가 하나면 그 id를 쓴다', () => {
  assert.equal(resolveAccountId(' 12345678901 ', [IRP]), IRP);
  assert.equal(resolveAccountId('123 45 678901', [IRP]), IRP);
  assert.equal(resolveAccountId(IRP, [IRP, '12345678901']), IRP);
});

test('계좌 표기: 숫자가 다르거나, 후보가 여럿이거나, 글자가 섞이면 합치지 않는다', () => {
  assert.equal(resolveAccountId('12345678902', [IRP]), '12345678902');
  assert.equal(resolveAccountId('1234567890', [IRP]), '1234567890');
  assert.equal(resolveAccountId('123-4567-8901', [IRP, '12345678901']), '123-4567-8901');
  assert.equal(resolveAccountId('1', ['IRP-1']), '1');
  assert.equal(resolveAccountId('IRP1', ['1']), 'IRP1');
  assert.equal(resolveAccountId('-', [' ']), '-');
});

const added = { broker: 'kb' as const, accountId: IRP, executedAt: '2026-03-05' };
const view: TradesView = { broker: 'kb', accountId: IRP, year: 2026, month: null, years: [2026, 2025] };

test('추가 안내: 보이는 목록이면 들어간 곳만 알린다', () => {
  const saved = `KB증권 연습 IRP · ${IRP} 계좌에 2026-03-05 매매내역을 추가했습니다.`;
  assert.equal(addedTradeNotice(added, view, labels), saved);
  assert.equal(addedTradeNotice(added, { ...view, broker: 'ALL', accountId: null, month: 3 }, labels), saved);
});

test('추가 안내: 다른 증권사·연도·월을 보고 있으면 무엇을 바꿀지 알린다', () => {
  assert.match(addedTradeNotice(added, { ...view, broker: 'samsung', accountId: 'S1' }, labels), /보이지 않습니다\. .*: 증권사 KB증권, 계좌 연습 IRP/);
  assert.match(addedTradeNotice(added, { ...view, year: 2025, month: 1 }, labels), /보이지 않습니다\. .*: 연도 2026년, 월 3월$/);
  assert.match(addedTradeNotice({ ...added, executedAt: '2011-03-05' }, view, labels), /2011년은 연도 칸에서 고를 수 없는 해/);
});
