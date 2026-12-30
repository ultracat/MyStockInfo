import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BROKER_ORDER } from '@frontend/brokers';
import type { BrokerId, CredentialFieldSpec } from '@frontend/types';
import { brokerStatusRows, mobileHint, settledMessage } from '../src/view/settings';

// 모바일 설정 화면 계산 — 계좌번호는 가짜 값.

const KEY_FIELDS: CredentialFieldSpec[] = [
  { key: 'appKey', label: '앱 키', secret: true },
  { key: 'appSecret', label: '앱 시크릿', secret: true },
];
const KIS_FIELDS: CredentialFieldSpec[] = [
  ...KEY_FIELDS,
  { key: 'accountNo', label: '계좌번호', secret: false, kind: 'account' },
  { key: 'productCode', label: '상품코드', secret: false, kind: 'account' },
];

function specs(): Record<BrokerId, CredentialFieldSpec[]> {
  const out = {} as Record<BrokerId, CredentialFieldSpec[]>;
  for (const id of BROKER_ORDER) out[id] = [];
  out.toss = KEY_FIELDS;
  out.kis = KIS_FIELDS;
  return out;
}

test('brokerStatusRows: 키 저장됨·미설정·CSV 전용, 증권사 순서대로', () => {
  const rows = brokerStatusRows({ toss: true }, specs(), {});
  assert.deepEqual(
    rows.map((r) => r.broker),
    BROKER_ORDER,
  );
  const byId = Object.fromEntries(rows.map((r) => [r.broker, r]));
  assert.deepEqual(byId.toss, { broker: 'toss', label: '토스증권', state: 'saved', text: '키 저장됨', accountText: null, failure: null });
  assert.deepEqual(byId.kis, { broker: 'kis', label: '한국투자증권', state: 'missing', text: '미설정', accountText: null, failure: null });
  assert.deepEqual(byId.samsung, { broker: 'samsung', label: '삼성증권', state: 'csv', text: 'CSV 전용', accountText: null, failure: null });
});

test('brokerStatusRows: 계좌 정보는 account 칸 중 값 있는 것만 "label: 값" · 로 잇는다', () => {
  const rows = brokerStatusRows({ kis: true }, specs(), { kis: { accountNo: '12345678', productCode: '01' } });
  assert.equal(rows.find((r) => r.broker === 'kis')!.accountText, '계좌번호: 12345678 · 상품코드: 01');
  const partial = brokerStatusRows({ kis: true }, specs(), { kis: { accountNo: '12345678' } });
  assert.equal(partial.find((r) => r.broker === 'kis')!.accountText, '계좌번호: 12345678');
});

test('brokerStatusRows: 실제 조회로 확인했을 때만 "연결 확인됨" — 실패했으면 키 저장됨', () => {
  const row = (check: Parameters<typeof brokerStatusRows>[3]) => brokerStatusRows({ toss: true }, specs(), {}, check).find((r) => r.broker === 'toss')!;
  const good = row({ toss: { ok: true, accounts: 2 } });
  assert.deepEqual([good.state, good.text], ['verified', '연결 확인됨 · 계좌 2개']);
  const bad = row({ toss: { ok: false, reason: '허용되지 않은 IP' } });
  assert.deepEqual([bad.state, bad.text, bad.failure], ['saved', '키 저장됨', '허용되지 않은 IP']);
  assert.equal(good.failure, null);
  assert.equal(row({ toss: { ok: false, reason: '토큰 발급 실패\n\n[상세] 키 오류' } }).failure, '토큰 발급 실패 [상세] 키 오류', '목록 줄에서는 한 줄로');
});

test('settledMessage: 그 증권사의 "확인하는 중"일 때만 결과로 바꾼다 — 두 곳을 잇달아 저장해도 서로 덮지 않는다', () => {
  const ok = { ok: true, accounts: 1 } as const;
  const checkingNh = { kind: 'info', text: '확인 중', broker: 'nh' } as const;
  assert.deepEqual(settledMessage(checkingNh, 'toss', ok), checkingNh);
  assert.deepEqual(settledMessage(checkingNh, 'nh', ok), { kind: 'ok', text: 'NH투자증권 연결 확인됨 · 계좌 1개', broker: 'nh' });
  assert.equal(settledMessage(null, 'toss', { ok: false, reason: 'x' }), null);
  assert.equal(settledMessage({ kind: 'info', text: '', broker: 'toss' }, 'toss', { ok: false, reason: 'x' })!.kind, 'fail');
});

test('brokerStatusRows: 연결 상태를 아직 못 받았으면 입력칸 있는 증권사는 미설정', () => {
  const rows = brokerStatusRows(null, specs(), {});
  assert.equal(rows.find((r) => r.broker === 'toss')!.state, 'missing');
});

test('mobileHint: PC·IP·safeStorage 낱말이 없고(토스의 PC 같은 키·허용 IP 안내만 예외), 안내가 있는 증권사는 토스·KIS·NH·키움·LS·DB·KB', () => {
  for (const id of BROKER_ORDER) {
    const hint = mobileHint(id);
    if (['toss', 'kis', 'nh', 'kiwoom', 'ls', 'db', 'kb'].includes(id)) assert.ok(hint, id);
    else assert.equal(hint, null, id);
    if (hint) {
      for (const word of ['PC', 'IP', 'safeStorage', '키체인']) {
        if (id === 'toss' && (word === 'PC' || word === 'IP')) continue;
        assert.ok(!hint.includes(word), `${id}: ${word}`);
      }
    }
  }
  // 매뉴얼 16절 "PC와 같은 키를 쓸 때"와 같은 말
  assert.match(mobileHint('toss')!, /마지막에 연결한 기기만/);
  assert.match(mobileHint('toss')!, /다른 기기에서 사용 중/);
  assert.match(mobileHint('toss')!, /허용 IP/);
  assert.match(mobileHint('toss')!, /와이파이/);
  assert.match(mobileHint('kiwoom')!, /휴대폰/);
  assert.match(mobileHint('kb')!, /계좌 목록 조회 API가 없어/);
  assert.match(mobileHint('kb')!, /실제 번호를 직접/);
});
