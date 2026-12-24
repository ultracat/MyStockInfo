import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transport, TransportResponse } from '@frontend/api';
import { createLastLiveRate, withLastLiveRate, type LastLiveRateFile } from '../src/lastLive/lastLiveRate';

// 마지막 조회 환율 — 실시간 환율 응답이 지나갈 때만 남긴다. 값은 지어낸 것.
const PATH = '/market-info/exchange-rate/usd-krw';
const T = Date.parse('2026-12-24T01:00:00.000Z');

function setup(answer: () => TransportResponse, initial: LastLiveRateFile | null = null) {
  const state = { value: initial, fail: false };
  const rate = createLastLiveRate({
    read: () => state.value,
    write: (v) => {
      if (state.fail) throw new Error('disk');
      state.value = v;
    },
  });
  const inner: Transport = async () => answer();
  return { state, rate, call: withLastLiveRate(inner, rate, () => T) };
}

test('성공한 실시간 환율만 남긴다 — 화면이 쓰는 값(중간값 우선)과 받은 시각, 응답은 그대로', async () => {
  let res: TransportResponse = { status: 200, json: { rate: 1400, midRate: 1395, source: 'toss' } };
  const { rate, call } = setup(() => res);
  assert.equal(rate.read(), null);
  assert.equal(await call('GET', `${PATH}?refresh=true`, undefined), res);
  assert.deepEqual(rate.read(), { rate: 1395, fetchedAt: '2026-12-24T01:00:00.000Z' });
  // 못 받음·실패·이상한 값은 앞의 값을 그대로 둔다
  for (const bad of [{ status: 200, json: { rate: null } }, { status: 500, json: { error: 'x' } }, { status: 200, json: { rate: -1 } }, { status: 200, json: { rate: '1400' } }, { status: 200, json: null }]) {
    res = bad;
    await call('GET', PATH, undefined);
    assert.equal(rate.read()?.rate, 1395);
  }
});

test('설정의 수동 환율·월평균 환율은 남기지 않는다', async () => {
  const { rate, call } = setup(() => ({ status: 200, json: { usdKrwRate: 1000, rate: 1000 } }));
  await call('GET', '/settings/fx-rate', undefined);
  await call('POST', '/settings/fx-rate', { usdKrwRate: 1000 });
  await call('GET', '/market-info/exchange-rate/monthly-avg?months=2026-03', undefined);
  assert.equal(rate.read(), null);
});

test('저장이 실패해도 응답은 그대로, 파일 모양이 틀리면 없는 것으로', async () => {
  const s = setup(() => ({ status: 200, json: { rate: 1400 } }));
  s.state.fail = true;
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal((await s.call('GET', PATH, undefined)).status, 200);
  } finally {
    console.error = original;
  }
  for (const value of [{ rate: 0, fetchedAt: '2026-12-24T01:00:00.000Z' }, { rate: 1400, fetchedAt: 'x' }, { rate: 1400 }, []]) {
    s.state.value = value as never;
    assert.equal(s.rate.read(), null);
  }
});
