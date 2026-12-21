import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialBroker, missingFieldLabels, missingFieldsMessage, trimmedFields } from '../src/pages/settings/credentialForm';
import { BROKER_ORDER } from '../src/brokers';
import type { BrokerId, CredentialFieldSpec } from '../src/types';

// 키 입력 폼 규칙 — 데스크톱 ApiKeyCard와 모바일 설정 화면이 함께 쓴다. 값은 모두 가짜.

const KIS_FIELDS: CredentialFieldSpec[] = [
  { key: 'appKey', label: '앱 키', secret: true },
  { key: 'appSecret', label: '앱 시크릿', secret: true },
  { key: 'accountNo', label: '계좌번호', secret: false, kind: 'account' },
];

function specsWith(ids: BrokerId[]): Record<BrokerId, CredentialFieldSpec[]> {
  const out = {} as Record<BrokerId, CredentialFieldSpec[]>;
  for (const id of BROKER_ORDER) out[id] = ids.includes(id) ? KIS_FIELDS : [];
  return out;
}

test('missingFieldLabels: 비었거나 공백만 있는 칸의 label을 필드 순서대로', () => {
  assert.deepEqual(missingFieldLabels(KIS_FIELDS, {}), ['앱 키', '앱 시크릿', '계좌번호']);
  assert.deepEqual(missingFieldLabels(KIS_FIELDS, { appKey: 'k', appSecret: '   ', accountNo: '12345678' }), ['앱 시크릿']);
  assert.deepEqual(missingFieldLabels(KIS_FIELDS, { appKey: 'k', appSecret: 's', accountNo: '12345678' }), []);
});

test('missingFieldsMessage: 데스크톱과 같은 문구', () => {
  assert.equal(missingFieldsMessage(['앱 키', '계좌번호']), '다음 항목을 입력해주세요: 앱 키, 계좌번호');
});

test('trimmedFields: 필드에 있는 키만, 앞뒤 공백을 뗀다', () => {
  assert.deepEqual(trimmedFields(KIS_FIELDS, { appKey: ' k ', appSecret: 's\n', accountNo: '12345678', extra: 'x' }), {
    appKey: 'k',
    appSecret: 's',
    accountNo: '12345678',
  });
});

test('initialBroker: 입력칸이 있고 아직 연결 안 된 첫 증권사', () => {
  const specs = specsWith(['toss', 'kis', 'nh']);
  assert.equal(initialBroker(BROKER_ORDER, specs, { toss: true }), 'kis');
  assert.equal(initialBroker(BROKER_ORDER, specs, {}), 'toss');
  // 입력칸 없는 증권사(CSV 전용)는 고르지 않는다.
  assert.equal(initialBroker(BROKER_ORDER, specs, { toss: true, kis: true, nh: true }), 'toss');
});

test('initialBroker: 상태를 아직 모르면 토스', () => {
  assert.equal(initialBroker(BROKER_ORDER, specsWith(['kis']), null), 'toss');
});
