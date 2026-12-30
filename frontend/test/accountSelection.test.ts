import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountAfterAdd, accountAfterImport, brokerAfterCredentialChange, forcedLinkedAccount } from '../src/calc/accountSelection';

const LINKED = '123-45-000001';
const IRP = '123-45-000002';

// 목록을 바꾼 뒤 KB 병합 effect까지 돈 최종 선택.
const settle = (s: { accountId: string | null; userPicked: boolean }) => forcedLinkedAccount(LINKED, s.userPicked) ?? s.accountId;

test('직접 추가: 연동 계좌를 기본으로 보던 중 다른 KB 계좌에 추가하면 병합 effect 뒤에도 추가한 계좌가 남는다', () => {
  const next = accountAfterAdd([LINKED, IRP], IRP, LINKED, LINKED, false);
  assert.equal(settle(next), IRP);
});

test('사용자가 고르지 않았으면 연동 계좌가 기본 선택이다(기존 동작)', () => {
  assert.equal(settle({ accountId: IRP, userPicked: false }), LINKED);
  assert.equal(settle({ accountId: IRP, userPicked: true }), IRP);
});

test('직접 추가: 저장된 목록에 없으면 보던 계좌와 고른 표시를 그대로 둔다', () => {
  assert.deepEqual(accountAfterAdd([LINKED], IRP, LINKED, LINKED, false), { accountId: LINKED, userPicked: false });
});

test('가져오기: 보던 계좌를 유지한다 — 저장된 행이 아직 없는 연동 계좌도', () => {
  assert.equal(accountAfterImport([LINKED, IRP], IRP, LINKED), IRP);
  assert.equal(accountAfterImport([IRP], LINKED, LINKED), LINKED);
});

test('가져오기: 보던 계좌가 사라졌을 때만 남은 계좌로 옮긴다', () => {
  assert.equal(accountAfterImport([IRP], '123-45-000009', null), IRP);
  assert.equal(accountAfterImport([], IRP, LINKED), LINKED);
  assert.equal(accountAfterImport([], IRP, null), null);
});

test('키를 바꾸거나 지운 뒤: 쓸 수 있으면 그 증권사를 그대로, 아니면 쓸 수 있는 첫 증권사', () => {
  const list = (toss: boolean) => [
    { id: 'toss' as const, configured: toss },
    { id: 'kis' as const, configured: false },
    { id: 'samsung' as const, configured: true },
  ];
  assert.equal(brokerAfterCredentialChange(list(true), 'toss'), 'toss');
  assert.equal(brokerAfterCredentialChange(list(false), 'toss'), 'samsung');
  assert.equal(brokerAfterCredentialChange(list(false), 'toss', (b) => b === 'toss'), 'toss'); // 휴대폰: PC 기준 보유가 있다
  assert.equal(brokerAfterCredentialChange(list(true), null), 'toss');
  assert.equal(brokerAfterCredentialChange([{ id: 'toss', configured: false }], 'toss'), null);
});
