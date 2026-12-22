import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdingsRefreshTarget } from '../src/calc/holdingsRefresh';
import { ALL_ACCOUNTS } from '../src/calc/portfolio';

// 보유 화면 새로고침·다시 보기가 무엇을 다시 받을지. 계좌 목록 조회부터 실패해 계좌가 없는 API 증권사(예: 허용 IP 밖에서 처음 열었다가
// 네트워크를 바꾼 경우)는 계좌 목록부터 다시 받아야 한다 — 예전엔 아무것도 하지 않아 앱을 다시 켜기 전까지 오류 문구가 남았다.
test('계좌가 없는 API 증권사는 계좌 목록부터 다시 받는다', () => {
  assert.equal(holdingsRefreshTarget('toss', null), 'accounts');
  assert.equal(holdingsRefreshTarget('kis', null), 'accounts');
});

test('계좌가 있으면 보유를 다시 받는다(전체 계좌 포함)', () => {
  assert.equal(holdingsRefreshTarget('toss', '123-45-678901'), 'portfolio');
  assert.equal(holdingsRefreshTarget('toss', ALL_ACCOUNTS), 'portfolio');
  assert.equal(holdingsRefreshTarget('samsung', 'a'), 'portfolio');
});

test('증권사가 없거나, 계좌가 없는 CSV 전용 증권사는 할 일이 없다', () => {
  assert.equal(holdingsRefreshTarget(null, null), 'none');
  assert.equal(holdingsRefreshTarget('samsung', null), 'none');
  assert.equal(holdingsRefreshTarget('kb', null), 'none');
});
