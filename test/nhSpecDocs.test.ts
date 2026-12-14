import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// NH 명세 감시는 자산군별 Markdown(llms-full.txt·README.md)을 OpenAPI 모양으로 옮긴다(scripts/spec-watch.cjs, 2026-12-03 개정부터
// openapi.json이 없다). 문서 모양이 바뀌어 필드를 못 읽으면 스냅샷이 통째로 "삭제됨"이 되므로 그 해석을 여기서 고정한다.
// 필드 이름은 공식 문서 표기법을 흉내 낸 가짜다.
const { parseNhDoc, nhOperationIds } = createRequire(__filename)('../scripts/spec-watch.cjs');

const README = [
  '| API Name | Method | URI | operationId |',
  '|---|---|---|---|',
  '| 토큰 | POST | `/oauth2/token` | demoAuthToken |',
  '| 잔고 | POST | `/demo/inquiry/v1/balance` | demoInquiryBalance |',
].join('\r\n');

const DOC = [
  '# 데모 (llms-full)',
  '> 생성일: 2026-12-03 · hash `abc123`',
  '',
  '### 토큰 — `POST /oauth2/token`',
  '환경: live',
  '- 요청 쿼리: `appkey`* 앱키, `scope`* 고정값 oob',
  '- 응답: `access_token` 접근 토큰, `expires_in`(정수) 남은 초',
  '',
  '### 잔고 — `POST /demo/inquiry/v1/balance`',
  '잔고 API 입니다.',
  '환경: mock,live · 연속조회: 응답 헤더 `cts`·`cts_flag` → 다음 요청 헤더 `cts`',
  '- 요청 `Input_0`: `act_no`* 계좌번호 / 길이 11, `opt_cd` 선택코드 / 길이 1 / 1.A, 2.B',
  '- 응답 `Output_0` (객체): `tot_amt`(정수) 총액 / 길이 18, `rt`(실수) 비율 / 길이 15.9',
  '- 응답 `Output_1` (배열): `item_cd` 종목코드 / 길이 12, `qty`(실수) 수량 / 길이 21.6',
  '',
  '### 문서에만 있는 API — `POST /demo/other`',
  '- 요청 `Input_0`: `x`* 값',
].join('\r\n');

test('README 표에서 메서드·경로 → operationId', () => {
  assert.deepEqual(nhOperationIds(README), {
    'post /oauth2/token': 'demoAuthToken',
    'post /demo/inquiry/v1/balance': 'demoInquiryBalance',
  });
});

test('llms-full.txt(CRLF) → OpenAPI 모양: 필수·숫자 타입·연속조회 헤더·응답 블록·봉투', () => {
  const paths = parseNhDoc(DOC, nhOperationIds(README));
  assert.deepEqual(Object.keys(paths).sort(), ['/demo/inquiry/v1/balance', '/oauth2/token']); // operationId 없는 API는 뺀다

  const bal = paths['/demo/inquiry/v1/balance'].post;
  assert.equal(bal.operationId, 'demoInquiryBalance');
  assert.deepEqual(bal.parameters, [{ name: 'cts', in: 'header', required: false, schema: { type: 'string' } }]);
  assert.deepEqual(bal.requestBody.content['application/json'].schema.properties.Input_0, {
    type: 'object',
    properties: { act_no: { type: 'string' }, opt_cd: { type: 'string' } },
    required: ['act_no'],
  });
  const res = bal.responses[200].content['application/json'].schema.properties;
  assert.deepEqual(res.Output_0, {
    type: 'object',
    properties: { tot_amt: { type: 'integer', format: 'int64' }, rt: { type: 'number', format: 'double' } },
  });
  assert.deepEqual(res.Output_1, {
    type: 'array',
    items: { type: 'object', properties: { item_cd: { type: 'string' }, qty: { type: 'number', format: 'double' } } },
  });
  assert.deepEqual(res.rsp_cd, { type: 'string' });

  const tok = paths['/oauth2/token'].post;
  assert.equal(tok.requestBody, undefined);
  assert.deepEqual(tok.parameters.map((p: { name: string; in: string; required: boolean }) => [p.in, p.name, p.required]), [
    ['query', 'appkey', true],
    ['query', 'scope', true],
  ]);
  assert.deepEqual(Object.keys(tok.responses[200].content['application/json'].schema.properties).sort(), ['access_token', 'expires_in']);
});

test('필드를 하나도 못 읽는 줄은 조용히 넘기지 않고 오류', () => {
  const bad = DOC.replace('`act_no`* 계좌번호 / 길이 11, `opt_cd` 선택코드 / 길이 1 / 1.A, 2.B', 'act_no 계좌번호');
  assert.throws(() => parseNhDoc(bad, nhOperationIds(README)), /필드 줄을 읽지 못했습니다/);
});
