import { resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setCredentialFields } from '../src/credentials';
import { syncAllDividends } from '../src/dividendSyncAll';

// 배당 일괄 동기화의 증권사별 오류 문구는 화면(배당금 화면 경고)에 그대로 나간다 — 증권사 오류 본문엔 계좌번호 같은
// 긴 숫자열이 섞여 올 수 있어 handleBrokerApiError와 같은 가리기(redactText)를 건다. 계좌번호는 가짜 값.
const FAKE_ACCOUNT = '1234567890';

const realFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  throw new Error(`계좌 ${FAKE_ACCOUNT} 조회 실패`);
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

beforeEach(async () => {
  resetDataDir();
  await setCredentialFields('kiwoom', { appKey: 'kw-app-redact', appSecret: 'kw-secret' });
});

test('syncAllDividends: errors[].error의 긴 숫자열(계좌번호 등)은 가린다', async () => {
  const { errors } = await syncAllDividends();
  const kw = errors.find((e) => e.broker === 'kiwoom');
  assert.ok(kw, '키움 동기화 실패가 errors에 있다');
  assert.ok(!kw.error.includes(FAKE_ACCOUNT), kw.error);
  assert.match(kw.error, /#{10}/);
});
