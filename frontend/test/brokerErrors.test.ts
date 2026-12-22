import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ipNotAllowedHint, isIpNotAllowed, objectParticle } from '../src/brokerErrors';

// 증권사 오류 문구 → 사용자 안내. 토스 Open API는 허용 IP 밖에서 토큰 발급이 OAuth2 access_denied("IP address not allowed")로,
// 다른 호출은 403 ip-not-allowed로 막힌다(공식 문서 오류 표). 값은 지어낸 것.
test('토스 허용 IP 오류를 알아본다 — 토큰 발급·API 호출 둘 다', () => {
  assert.equal(isIpNotAllowed('토스증권 토큰 발급 실패\n\n[상세] {"error":"access_denied","error_description":"IP address not allowed"}'), true);
  assert.equal(isIpNotAllowed('토스증권 API 오류 (403) [상세] {"code":"ip-not-allowed","message":"허용되지 않은 IP 주소입니다."}'), true);
  assert.equal(isIpNotAllowed('토스증권 토큰 발급 실패 [상세] {"error":"invalid_client"}'), false);
  assert.equal(isIpNotAllowed(''), false);
  assert.equal(isIpNotAllowed(null), false);
});

test('허용 IP 안내는 증권사 이름과 WTS 메뉴, 등록한 네트워크에서 다시 시도하라는 말을 담는다', () => {
  const t = ipNotAllowedHint('toss');
  assert.match(t, /^토스증권이 지금 네트워크의 IP를 허용하지 않았습니다/);
  assert.match(t, /허용 IP 관리/);
  assert.match(t, /등록해 둔 네트워크/);
});

test('목적격 조사 — 받침 있으면 을, 없으면 를, 한글이 아니면 를', () => {
  assert.equal(objectParticle('토스증권'), '을');
  assert.equal(objectParticle('삼성증권 계좌 1개의 미국 잔고'), '를');
  assert.equal(objectParticle('NH투자증권·DB증권'), '을');
  assert.equal(objectParticle('KB'), '를');
});

test('대시보드 실패 문구 — 조사를 맞추고, 허용 IP 오류면 원인 안내를 덧붙인다', async () => {
  // allHoldings.ts는 api.ts를 불러오고 api.ts는 연결 정보를 읽을 때 window를 본다 — 가짜를 먼저 둔다.
  (globalThis as unknown as { window: unknown }).window = { location: { hash: '#token=t&port=1' } };
  const { holdingsFailureMessage } = await import('../src/allHoldings');
  assert.equal(holdingsFailureMessage({ failedBrokers: ['toss'], failedAccounts: [] }), '토스증권을 불러오지 못해 합계에서 빠졌습니다.');
  assert.equal(
    holdingsFailureMessage({ failedBrokers: [], failedAccounts: [], partialAccounts: [{ broker: 'toss', accountId: 'a', markets: ['US'] }] }),
    '토스증권 계좌 1개의 미국 잔고를 불러오지 못해 합계에서 빠졌습니다.'
  );
  const msg = holdingsFailureMessage({
    failedBrokers: ['toss'],
    failedAccounts: [],
    failedReasons: { toss: '토스증권 API 호출 실패: /api/v1/holdings [상세] {"error":{"code":"ip-not-allowed"}}' },
  })!;
  assert.match(msg, /^토스증권을 불러오지 못해 합계에서 빠졌습니다\. 토스증권이 지금 네트워크의 IP를 허용하지 않았습니다/);
  // 다른 원인은 덧붙이지 않는다
  assert.equal(
    holdingsFailureMessage({ failedBrokers: ['toss'], failedAccounts: [], failedReasons: { toss: '토스증권 API 호출 실패 (500)' } }),
    '토스증권을 불러오지 못해 합계에서 빠졌습니다.'
  );
});
