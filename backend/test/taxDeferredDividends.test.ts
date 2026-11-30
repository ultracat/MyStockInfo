import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { isTaxDeferredAccount, upsertAccountTaxType } from '../src/db/accountTaxTypes';

// 계좌 세금 유형(ISA·연금저축·IRP는 세금 이연) — 배당 분류에서 세금을 0으로 만드는 근거. 분류 쪽은 brokers/test/taxDeferredDividends.test.ts.

beforeEach(() => resetDataDir());

test('계좌 세금 유형: ISA·연금저축·IRP는 세금 이연, 일반·미등록은 아니다', () => {
  upsertAccountTaxType('kis', '11111111-01', 'ISA');
  upsertAccountTaxType('kis', '22222222-01', 'GENERAL');
  upsertAccountTaxType('ls', '33333333301', 'PENSION_SAVINGS');
  upsertAccountTaxType('db', '123-45-678901', 'IRP');
  assert.equal(isTaxDeferredAccount('kis', '11111111-01'), true);
  assert.equal(isTaxDeferredAccount('kis', '22222222-01'), false);
  assert.equal(isTaxDeferredAccount('kis', '99999999-01'), false, '등록 안 된 계좌는 일반');
  assert.equal(isTaxDeferredAccount('ls', '33333333301'), true);
  assert.equal(isTaxDeferredAccount('db', '123-45-678901'), true);
});
