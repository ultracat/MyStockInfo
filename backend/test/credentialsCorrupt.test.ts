import { DATA_DIR, resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  credentialsResetNotice,
  getCredentialFields,
  hasCredential,
  listConfiguredBrokers,
  setCredentialFields,
} from '../src/credentials';
import { createBackupZip, restoreBackupZip } from '../src/backup';
import { autoBackupBlockers } from '../src/autoBackup';

// credentials.json(API 키 봉투 맵)이 깨졌을 때 — 예전엔 사용자 데이터처럼 'block'이라 격리 뒤 hasCredential이 던져서
// 대부분의 라우트가 500, 비밀번호 백업 복원도 실패, 하루 자동 백업은 영영 멈췄다(credentials.json은 자동 백업에 들어가지도 않는데).
// 키는 사용자가 다시 입력하면 되는 값이라 'reset' — 격리본은 남기고, 키가 없는 상태로 계속 + 다시 입력하라는 안내.

beforeEach(() => resetDataDir());

const quarantineFiles = () => fs.readdirSync(DATA_DIR).filter((n) => n.startsWith('credentials.json.') && n.includes('corrupt-'));

// ⚠ 이 파일의 첫 테스트여야 한다 — JsonStore가 격리본 유무를 경로마다 처음 한 번만 훑어 기억하므로(jsonStore.ts findQuarantine),
// 앱을 새로 켠 상태(아직 아무도 credentials.json을 읽지 않음)를 재현하려면 이 프로세스의 첫 조회여야 한다.
test('예전 버전이 남긴 격리본(.corrupt-)만 있어도 막지 않는다 — 키 없음으로 계속하고 비밀번호 백업 복원이 된다', async () => {
  fs.writeFileSync(path.join(DATA_DIR, 'credentials.json.corrupt-20261201T000000000Z'), '{ not json');
  assert.equal(hasCredential('kis'), false);
  assert.deepEqual(listConfiguredBrokers(), []);

  await setCredentialFields('kis', { appKey: 'k', appSecret: 's', accountNumber: '12345678-01' });
  const { buffer } = await createBackupZip('correct-password');
  fs.rmSync(path.join(DATA_DIR, 'credentials.json'));
  const r = await restoreBackupZip(buffer, 'correct-password');
  assert.equal(r.secrets, 'restored');
  assert.equal(hasCredential('kis'), true);
});

test('credentials.json이 깨지면 격리본을 남기고 "키 없음"으로 계속한다(던지지 않음)', async () => {
  fs.writeFileSync(path.join(DATA_DIR, 'credentials.json'), '{ not json');
  assert.equal(hasCredential('kis'), false);
  assert.deepEqual(listConfiguredBrokers(), []);
  assert.equal(await getCredentialFields('kis'), null);
  assert.equal(quarantineFiles().length, 1, '격리본은 지우지 않고 남긴다');
  assert.match(credentialsResetNotice() ?? '', /다시 입력/);

  // 다시 입력하면 정상으로 돌아가고 안내도 사라진다
  await setCredentialFields('kis', { appKey: 'k', appSecret: 's', accountNumber: '12345678-01' });
  assert.equal(hasCredential('kis'), true);
  assert.equal(credentialsResetNotice(), null);
});

test('자동 백업: 자동 백업에 들어가지 않는 키체인 파일(credentials.json)의 격리본은 하루 백업을 멈추지 않는다', () => {
  fs.writeFileSync(path.join(DATA_DIR, 'credentials.json.corrupt-20261201T000000000Z'), 'x');
  assert.deepEqual(autoBackupBlockers(), []);
  fs.writeFileSync(path.join(DATA_DIR, 'holdings.json.corrupt-20261201T000000000Z'), 'x');
  assert.deepEqual(autoBackupBlockers(), ['holdings.json'], '사용자 데이터 격리본은 여전히 멈춘다');
});

test('안내 문구는 접두사(.corrupt-·.cache-corrupt-)와 상관없이 가장 최근 격리본을 가리킨다', () => {
  fs.writeFileSync(path.join(DATA_DIR, 'credentials.json.corrupt-20261201T000000000Z'), 'x'); // 예전 버전이 남긴 것
  fs.writeFileSync(path.join(DATA_DIR, 'credentials.json.cache-corrupt-20261205T000000000Z'), 'x'); // 이번 버전이 남긴 것
  fs.writeFileSync(path.join(DATA_DIR, 'credentials.json.cache-corrupt-20261203T000000000Z'), 'x');
  const notice = credentialsResetNotice() ?? '';
  assert.match(notice, /credentials\.json\.cache-corrupt-20261205T000000000Z/);
});
