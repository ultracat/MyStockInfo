import { setTestCredentials, useMemoryBrokers } from './helpers';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brokerDeps } from '../src/config';

useMemoryBrokers();

// 실서버 점검 본체(scripts/live-check/core.cjs) — 이 패키지 단독 실행(cli.cjs)과 앱 쪽 실행이 같이 쓴다.
// 실서버 대신 가짜 fetch로 KIS 잔고 하나를 받아, --record 기록에 값 없이 필드 모양만 남는지 본다.
// 기록 저장은 core가 run과 extra가 다 끝난 뒤 한 번 한다 — 쓰는 쪽 점검(extra)이 부른 API의 모양도 같은 파일에 들어간다.
const requireCjs = createRequire(__filename);
const { runLiveCheck } = requireCjs(path.join(__dirname, '..', 'scripts', 'live-check', 'core.cjs')) as {
  runLiveCheck(
    broker: string,
    opts: { deps?: unknown; record: boolean; out?: string; moduleRoot?: string; run?: (ctx: any) => Promise<void>; extra?: (ctx: any) => Promise<void>; quiet?: boolean }
  ): Promise<{ pass: number; warn: number; fail: number }>;
};

const FAKE_AMOUNT = '12345678';
const BALANCE = '/uapi/domestic-stock/v1/trading/inquire-balance';

test('기록 모드: extra가 부른 응답까지 필드 이름은 남고 값(금액)은 남지 않는다, 결과 개수를 돌려준다', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const u = new URL(String(url));
    if (u.pathname === '/oauth2/tokenP') return new Response(JSON.stringify({ access_token: 'fake-tok', token_type: 'Bearer', expires_in: 86400 }));
    if (u.pathname === BALANCE) {
      return new Response(
        JSON.stringify({
          rt_cd: '0',
          msg_cd: 'KIOK0000',
          msg1: 'ok',
          output1: [{ pdno: '005930', prdt_name: '가짜전자', hldg_qty: '10', pchs_amt: FAKE_AMOUNT, evlu_amt: FAKE_AMOUNT }],
          output2: [{ pchs_amt_smtl_amt: FAKE_AMOUNT, evlu_amt_smtl_amt: FAKE_AMOUNT, dnca_tot_amt: FAKE_AMOUNT }],
        })
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  try {
    await setTestCredentials('kis', { appKey: 'fake-key', appSecret: 'fake-secret', accountNumber: '12345678', accountProductCode: '01' });
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kba-live-'));
    const result = await runLiveCheck('kis', {
      deps: brokerDeps(),
      record: true,
      out,
      moduleRoot: path.join(__dirname, '..', 'src'),
      quiet: true,
      run: async (ctx) => {
        ctx.startRecording('kis');
      },
      extra: async (ctx) => {
        const kis = ctx.require('kis/kisClient');
        const bal = await ctx.check.step('국내 잔고', () => kis.fetchKisBalance({ forceRefresh: true }));
        ctx.check.fields('국내 잔고 요약', bal.summary, ['pchs_amt_smtl_amt', 'evlu_amt_smtl_amt']);
      },
    });
    assert.equal(result.fail, 0);
    assert.ok(result.pass >= 2);
    const text = fs.readFileSync(path.join(out, 'kis-live.json'), 'utf8');
    assert.doesNotMatch(text, new RegExp(FAKE_AMOUNT));
    assert.doesNotMatch(text, /가짜전자/);
    assert.match(text, /evlu_amt_smtl_amt/);
    assert.match(text, /prdt_name/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('점검 중 던진 오류는 FAIL 하나로 세고 계속 요약한다', async () => {
  const result = await runLiveCheck('kis', {
    record: false,
    moduleRoot: path.join(__dirname, '..', 'src'),
    quiet: true,
    run: async () => {
      throw new Error('boom');
    },
  });
  assert.equal(result.fail, 1);
});
