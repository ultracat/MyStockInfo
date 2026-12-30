import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTransport } from '../src/api';
import { withAccountPlan } from '../src/calc/taxAccounts';
import { updatePlanner } from '../src/usePlanner';
import type { PlannerState, TaxAccountPlan } from '../src/types';

const plan = (accountId: string, amount: number): TaxAccountPlan => ({ broker: 'kb', accountId, contributions: { '2026': amount } });

test('계획 저장: 응답을 기다리는 사이 다시 고쳐도 앞의 수정이 남는다(함수로 넘기면 최신 값에서 만든다)', async () => {
  let server = { taxAccounts: [] as TaxAccountPlan[] };
  let fail = false;
  setTransport(async (method, _path, body) => {
    await new Promise((r) => setTimeout(r, 5));
    if (fail) return { status: 500, json: { error: '저장 실패' } };
    if (method !== 'GET') server = { ...server, ...(body as Partial<PlannerState>) };
    return { status: 200, json: server };
  });
  const add = (p: TaxAccountPlan) => updatePlanner((latest) => ({ taxAccounts: withAccountPlan(latest.taxAccounts, p) }));
  await Promise.all([add(plan('123-45-678901', 100)), add(plan('123-45-678902', 200))]);
  assert.deepEqual(server.taxAccounts.map((p) => p.accountId), ['123-45-678901', '123-45-678902']);

  // 하나가 실패해도 다음 저장은 이어진다
  fail = true;
  await assert.rejects(add(plan('123-45-678903', 1)), /저장 실패/);
  fail = false;
  await add(plan('123-45-678901', 300));
  assert.deepEqual(server.taxAccounts.map((p) => p.contributions['2026']), [300, 200]);
});
