import { setTestCredentials, useMemoryBrokers } from './helpers';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { KbApiError, fetchKbTradeHistory } from '../src/kb/kbClient';
import { KbHasMorePagesError } from '../src';

useMemoryBrokers();

// KB증권 매매내역(SWQA2301 — 계좌원장). 실서버에서 거래가 있는 계좌로 확인한 적이 없어(연동 계좌 0건) 명세 필드명으로 지은 값만 쓴다.
// 원장이라 매수·매도가 아닌 줄(입출금·이자 등)이 섞일 수 있고, 다음 페이지 키(nxt_key)를 아직 따라가지 않는다.

let ledger: { rows: Record<string, string>[]; nxtKey: string } = { rows: [], nxtKey: '' };
let ledgerReply: unknown = null; // 설정하면 SWQA2301 응답 본문을 이걸로 바꾼다
globalThis.fetch = (async (url: string | URL) => {
  const path = new URL(String(url)).pathname;
  if (path === '/oauth2/token') return new Response(JSON.stringify({ dataBody: { access_token: 't', expires_in: 3600 } }), { status: 200 });
  if (path === '/api/v1/swqa2301' && ledgerReply) return new Response(JSON.stringify(ledgerReply), { status: 200 });
  if (path === '/api/v1/swqa2301') return new Response(JSON.stringify({ dataBody: { nxt_key: ledger.nxtKey, Record1: ledger.rows } }), { status: 200 });
  return new Response('{}', { status: 404 });
}) as typeof fetch;

beforeEach(() => {
  setTestCredentials('kb', { appKey: 'k', appSecret: 's', accountId: '123-45-678901' });
  ledger = { rows: [], nxtKey: '' };
  ledgerReply = null;
});

const row = (smry_nm: string, extra: Record<string, string> = {}) => ({
  dl_dt: '20260105', dl_sq: String(Math.random()).slice(2, 6), stnd_is_cd: '005930', is_nm: '삼성전자', smry_nm,
  q: '10', dl_uprc: '70000', dl_amt: '700000', crncy_clsf_nm: '원화', fee: '0', dl_tx: '0', ...extra,
});

test('KB 매매내역: 매수·매도 줄만 거래로 — 입출금·이자 같은 원장 줄은 매도로 바꾸지 않는다', async () => {
  ledger.rows = [row('장내매수'), row('장내매도'), row('이체입금', { stnd_is_cd: '', is_nm: '', q: '0' }), row('예탁금이용료', { stnd_is_cd: '' })];
  const trades = await fetchKbTradeHistory('2026-01-01', '2026-01-31');
  assert.deepEqual(trades.map((t) => t.side), ['BUY', 'SELL']);
  assert.equal(trades[0].executedAt, '2026-01-05');
  assert.equal(trades[0].commission, null); // 0은 다른 증권사처럼 null
});

test('KB 매매내역: 다음 페이지 키가 오면 잘린 목록을 돌려주지 않고 던진다(연속조회 미구현)', async () => {
  ledger.rows = [row('장내매수')];
  ledger.nxtKey = 'NEXT';
  await assert.rejects(fetchKbTradeHistory('2026-01-01', '2026-01-31'), /다음 페이지/);
});

test('KB: HTTP 200이어도 dataBody가 없는 응답(업무 오류 봉투)은 빈 목록이 아니라 KbApiError', async () => {
  ledgerReply = { dataHeader: { resultCode: 9999, resultMessage: '처리 중 오류' } };
  await assert.rejects(fetchKbTradeHistory('2026-01-01', '2026-01-31'), (err: unknown) => {
    assert.ok(err instanceof KbApiError);
    assert.match(err.message, /처리 중 오류/);
    return true;
  });
});

test('KB 매매내역: 다음 페이지 오류는 KbHasMorePagesError(KbApiError의 하위) — 쓰는 쪽이 기간을 나눠 다시 부를 수 있게', async () => {
  ledger = { rows: [], nxtKey: 'NEXT' };
  await assert.rejects(fetchKbTradeHistory('2026-01-01', '2026-12-31'), (err: unknown) => {
    assert.ok(err instanceof KbHasMorePagesError);
    assert.ok(err instanceof KbApiError);
    return true;
  });
});
