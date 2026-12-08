import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useMemoryBrokers } from './helpers';
import { BrokerCredentialsMissingError, fetchKbPortfolio, getAdapter } from '../src';
import type { ApiBrokerId } from '../src/types';

useMemoryBrokers();

const cases: { broker: ApiBrokerId; run: () => Promise<unknown> }[] = [
  ...(['toss', 'nh', 'kiwoom', 'ls'] as const).map((broker) => ({ broker, run: () => getAdapter(broker).listAccounts() })),
  // KIS·DB는 계좌 목록을 자격증명 필드에서 만들어(요청 없음) 비어 있을 뿐 — 실제 요청 경로로 확인한다
  ...(['kis', 'db'] as const).map((broker) => ({ broker, run: () => getAdapter(broker).getPortfolio('12345678-01') })),
  { broker: 'kb', run: () => fetchKbPortfolio() },
];

for (const c of cases) {
  test(`자격증명이 없으면 ${c.broker}: BrokerCredentialsMissingError(쓰는 쪽 화면을 가정하지 않는 문구)`, async () => {
    await assert.rejects(c.run(), (err: unknown) => {
      assert.ok(err instanceof BrokerCredentialsMissingError, String(err));
      assert.equal(err.broker, c.broker);
      assert.ok(err.label.length > 0 && err.fields.length > 0);
      assert.doesNotMatch(err.message, /설정 화면/);
      assert.match(err.message, /configureBrokers/);
      return true;
    });
  });
}
