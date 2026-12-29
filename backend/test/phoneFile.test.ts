import { DATA_DIR, resetDataDir } from './setup';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { clearCredential, setCredentialFields } from '../src/credentials';
import { createApp } from '../src/server';
import { replaceAllHoldings } from '../src/db/holdingsStore';
import { addDividend } from '../src/db/dividends';
import { PHONE_HOLDINGS_SHEET_HEADER } from '../src/google/sheetSchemas';
import { _setMonthlyAvgRateSourceForTest, buildExportPayload, buildPhoneFileTabs } from '../src/google/sheetsSync';
import {
  MIN_PHONE_FILE_PASSPHRASE_LENGTH,
  openPhoneFile,
  parsePhoneFileEnvelope,
  PHONE_FILE_ITERATIONS,
  PHONE_FILE_MAX_ITERATIONS,
  PHONE_FILE_MIN_ITERATIONS,
  PhoneFileError,
  phoneFileName,
  phoneFilePassphraseProblem,
  sealPhoneFile,
  type PhoneFileContent,
  type PhoneFileEnvelope,
} from '../src/phoneFile';

// 휴대폰용 파일 — 암호화 형식(왕복·틀린 암호·변조·버전·반복 횟수 범위)과 내보내기 라우트. 값은 전부 가짜.

const PASS = 'correct horse 배터리';

const CONTENT: PhoneFileContent = {
  tabs: {
    holdings: [PHONE_HOLDINGS_SHEET_HEADER, ['samsung', '123-45-678901', '005930', '3', '70000', '71000', '210000', '213000', '3000', '0.0143', '', '', 'KRW', 'KOSPI', '', '삼성전자']],
    meta: [
      ['key', 'value'],
      ['schemaVersion', '1'],
      ['exportedAt', '2026-12-24T03:00:00.000Z'],
      ['usdKrwRate', '1400'],
    ],
  },
};

const code = (c: string) => (err: unknown) => err instanceof PhoneFileError && err.code === c;

function edit(file: string, change: (e: PhoneFileEnvelope) => void): string {
  const e = JSON.parse(file) as PhoneFileEnvelope;
  change(e);
  return JSON.stringify(e);
}

let sealedOnce: Promise<string> | null = null;
/** 키 유도가 느려 한 번만 만든다. */
const sealed = () => (sealedOnce ??= sealPhoneFile(CONTENT, PASS));

beforeEach(() => {
  resetDataDir();
});

test('왕복 — 같은 암호로 열면 내용이 그대로고, 헤더는 v·kdf·iter·salt·iv를 적는다', async () => {
  const file = await sealed();
  const e = JSON.parse(file) as PhoneFileEnvelope;
  assert.equal(e.format, 'mystock-phone');
  assert.equal(e.v, 1);
  assert.equal(e.kdf, 'PBKDF2-SHA256');
  assert.equal(e.iter, PHONE_FILE_ITERATIONS);
  assert.ok(e.iter >= 310_000);
  assert.equal(Buffer.from(e.salt, 'base64').length, 16);
  assert.equal(Buffer.from(e.iv, 'base64').length, 12);
  // 평문이 파일에 보이지 않는다
  assert.ok(!file.includes('005930') && !file.includes('123-45-678901') && !file.includes('삼성전자'));
  assert.ok(!Buffer.from(e.data, 'base64').toString('utf-8').includes('005930'));
  assert.deepEqual(await openPhoneFile(file, PASS), CONTENT);
});

test('salt·IV는 매번 새로 뽑는다', async () => {
  const a = JSON.parse(await sealed()) as PhoneFileEnvelope;
  const b = JSON.parse(await sealPhoneFile(CONTENT, PASS)) as PhoneFileEnvelope;
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.data, b.data);
});

test('틀린 암호 → passphrase 오류', async () => {
  await assert.rejects(openPhoneFile(await sealed(), `${PASS}!`), code('passphrase'));
});

test('바뀐 암호문·태그 → passphrase 오류', async () => {
  const file = await sealed();
  const flip = (at: (len: number) => number) =>
    edit(file, (e) => {
      const bytes = Buffer.from(e.data, 'base64');
      bytes[at(bytes.length)] ^= 0x01;
      e.data = bytes.toString('base64');
    });
  await assert.rejects(openPhoneFile(flip(() => 0), PASS), code('passphrase'));
  await assert.rejects(openPhoneFile(flip((len) => len - 1), PASS), code('passphrase'));
});

test('바뀐 헤더(salt·IV·반복 횟수)도 열리지 않는다 — 헤더가 암호문에 묶여 있다', async () => {
  const file = await sealed();
  const other = JSON.parse(await sealPhoneFile(CONTENT, PASS)) as PhoneFileEnvelope;
  await assert.rejects(openPhoneFile(edit(file, (e) => (e.salt = other.salt)), PASS), code('passphrase'));
  await assert.rejects(openPhoneFile(edit(file, (e) => (e.iv = other.iv)), PASS), code('passphrase'));
  await assert.rejects(openPhoneFile(edit(file, (e) => (e.iter += 1)), PASS), code('passphrase'));
});

test('모르는 버전·KDF → version 오류(키를 만들기 전에)', async () => {
  const file = await sealed();
  assert.throws(() => parsePhoneFileEnvelope(edit(file, (e) => (e.v = 2))), code('version'));
  assert.throws(() => parsePhoneFileEnvelope(edit(file, (e) => (e.kdf = 'scrypt'))), code('version'));
  await assert.rejects(openPhoneFile(edit(file, (e) => (e.v = 2)), PASS), code('version'));
});

test('반복 횟수 하한·상한 — 범위 밖이면 params 오류', async () => {
  const file = await sealed();
  for (const iter of [1, 1000, PHONE_FILE_MIN_ITERATIONS - 1, PHONE_FILE_MAX_ITERATIONS + 1, 310_000.5, Number.NaN]) {
    assert.throws(() => parsePhoneFileEnvelope(edit(file, (e) => (e.iter = iter))), code('params'), String(iter));
  }
  assert.throws(() => parsePhoneFileEnvelope(edit(file, (e) => ((e as unknown as { iter: unknown }).iter = '600000'))), code('params'));
  assert.doesNotThrow(() => parsePhoneFileEnvelope(edit(file, (e) => (e.iter = PHONE_FILE_MIN_ITERATIONS))));
  assert.equal(PHONE_FILE_MIN_ITERATIONS, 310_000);
  // 만드는 쪽도 하한 아래로는 만들지 않는다
  await assert.rejects(sealPhoneFile(CONTENT, PASS, { iterations: 1000 }), code('params'));
});

test('salt·IV 길이가 다르면 params, 우리 파일이 아니면 format', async () => {
  const file = await sealed();
  assert.throws(() => parsePhoneFileEnvelope(edit(file, (e) => (e.salt = Buffer.alloc(8).toString('base64')))), code('params'));
  assert.throws(() => parsePhoneFileEnvelope(edit(file, (e) => (e.iv = Buffer.alloc(16).toString('base64')))), code('params'));
  assert.throws(() => parsePhoneFileEnvelope(edit(file, (e) => (e.iv = '***'))), code('params'));
  for (const bad of ['', 'not json', '[]', 'null', '{}', '{"format":"other"}', edit(file, (e) => (e.data = ''))]) {
    assert.throws(() => parsePhoneFileEnvelope(bad), code('format'), bad.slice(0, 20));
  }
});

test('풀린 내용의 모양이 틀리면 content, Meta schemaVersion이 다르면 version', async () => {
  const seal = (content: unknown) => sealPhoneFile(content as PhoneFileContent, PASS, { iterations: PHONE_FILE_MIN_ITERATIONS });
  await assert.rejects(openPhoneFile(await seal({}), PASS), code('content'));
  await assert.rejects(openPhoneFile(await seal({ tabs: { holdings: [] } }), PASS), code('content'));
  await assert.rejects(openPhoneFile(await seal({ tabs: { meta: [['key', 'value']], holdings: [[1, 2]] } }), PASS), code('content'));
  await assert.rejects(openPhoneFile(await seal({ tabs: { meta: [['key', 'value'], ['schemaVersion', '2']] } }), PASS), code('version'));
  // 모르는 탭은 버린다
  const opened = await openPhoneFile(await seal({ tabs: { ...CONTENT.tabs, extra: [['x']] } }), PASS);
  assert.deepEqual(Object.keys(opened.tabs).sort(), ['holdings', 'meta']);
});

test('암호 규칙 — 8자 이상, 확인 일치. 짧으면 만들지 않는다', async () => {
  assert.equal(MIN_PHONE_FILE_PASSPHRASE_LENGTH, 8);
  assert.match(phoneFilePassphraseProblem('1234567') ?? '', /8자 이상/);
  assert.match(phoneFilePassphraseProblem('12345678', '12345679') ?? '', /일치하지/);
  assert.equal(phoneFilePassphraseProblem('12345678', '12345678'), null);
  await assert.rejects(sealPhoneFile(CONTENT, '1234567'), /8자 이상/);
});

test('파일 이름 — mystock-phone-YYYYMMDD.mystock', () => {
  assert.equal(phoneFileName('2026-12-24'), 'mystock-phone-20261224.mystock');
});

test('buildPhoneFileTabs — 휴대폰용 시트와 같은 탭에 Meta exportedAt을 붙인다', async () => {
  _setMonthlyAvgRateSourceForTest(async () => null);
  try {
    replaceAllHoldings(
      [{ broker: 'samsung', accountId: '123-45-678901', symbol: '005930', name: '삼성전자', market: 'KOSPI', currency: 'KRW', quantity: 3, lastPrice: 71000, averagePurchasePrice: 70000 }],
      () => false,
    );
    addDividend({ broker: 'samsung', accountId: '123-45-678901', symbol: '005930', name: '삼성전자', currency: 'KRW', amount: 1000, paidDate: '2026-04-17', memo: null, tax: null });
    const sheet = await buildExportPayload();
    const { tabs, exportedAt } = await buildPhoneFileTabs(() => new Date('2026-12-24T03:00:00.000Z'));
    assert.equal(exportedAt, '2026-12-24T03:00:00.000Z');
    assert.deepEqual(tabs.holdings, sheet.holdings);
    assert.deepEqual(tabs.dividends, sheet.dividends);
    assert.deepEqual(tabs.watchlist, sheet.watchlist);
    assert.deepEqual(tabs.holdings[0], PHONE_HOLDINGS_SHEET_HEADER);
    assert.equal(tabs.holdings[1].at(-1), '삼성전자');
    assert.deepEqual(tabs.meta.slice(0, 3), [['key', 'value'], ['schemaVersion', '1'], ['exportedAt', exportedAt]]);
    assert.deepEqual(tabs.meta.slice(3), sheet.meta.slice(2));
  } finally {
    _setMonthlyAvgRateSourceForTest(null);
  }
});

// ---- 키를 지운 API 증권사가 남긴 옛 보유 행 — 휴대폰용(시트·파일)에서만 뺀다. 계좌·종목은 가짜.

const oldRow = (broker: 'nh' | 'kb' | 'samsung', symbol: string) => ({ broker, accountId: '123-45-678901', symbol, name: '가짜', quantity: 1, averagePurchasePrice: 100 });

async function phoneBrokers(): Promise<string[]> {
  _setMonthlyAvgRateSourceForTest(async () => null);
  try {
    return (await buildPhoneFileTabs()).tabs.holdings.slice(1).map((r) => r[0]).sort();
  } finally {
    _setMonthlyAvgRateSourceForTest(null);
  }
}

test('휴대폰용 보유: 키를 지운 API 증권사의 행은 빼고, CSV 전용·KB증권과 키 있는 증권사는 그대로', async () => {
  resetDataDir();
  replaceAllHoldings([oldRow('nh', '000001'), oldRow('kb', '000002'), oldRow('samsung', '000003')], () => false);
  await setCredentialFields('nh', { appKey: 'k', appSecret: 's' });
  assert.deepEqual(await phoneBrokers(), ['kb', 'nh', 'samsung']);
  clearCredential('nh');
  assert.deepEqual(await phoneBrokers(), ['kb', 'samsung']);
});

test('휴대폰용 보유: 키 저장 파일을 못 읽거나 손상돼 비었으면 "키 없음"으로 보지 않고 행을 남긴다', async () => {
  resetDataDir();
  replaceAllHoldings([oldRow('nh', '000001'), oldRow('samsung', '000003')], () => false);
  const file = path.join(DATA_DIR, 'credentials.json');
  fs.mkdirSync(file); // 읽으면 EISDIR — 잠깐 못 읽는 상황
  try {
    assert.deepEqual(await phoneBrokers(), ['nh', 'samsung']);
  } finally {
    fs.rmdirSync(file);
  }
  fs.writeFileSync(file, '{손상'); // 읽는 순간 격리되고 빈 값이 된다(credentials.ts onCorrupt: 'reset')
  assert.deepEqual(await phoneBrokers(), ['nh', 'samsung']);
  assert.deepEqual(await phoneBrokers(), ['nh', 'samsung'], '격리된 뒤에도 키를 다시 넣기 전까지');
  resetDataDir();
});

// ---- 라우트

const TOKEN = 'test-token';

async function post(body: unknown): Promise<Response> {
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/phone-file`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    await res.clone().arrayBuffer();
    return res;
  } finally {
    server.close();
  }
}

test('POST /api/phone-file — 암호가 없거나 짧으면 400, 파일을 만들지 않는다', async () => {
  for (const body of [{}, { passphrase: '' }, { passphrase: 'short' }, { passphrase: 12345678 }]) {
    const res = await post(body);
    assert.equal(res.status, 400);
    assert.equal(typeof ((await res.json()) as { error: unknown }).error, 'string');
  }
});

test('POST /api/phone-file — 암호로 잠근 파일을 돌려주고, 같은 암호로 열면 저장소 내용이 나온다', async () => {
  _setMonthlyAvgRateSourceForTest(async () => null);
  try {
    replaceAllHoldings(
      [{ broker: 'samsung', accountId: '123-45-678901', symbol: '005930', name: '삼성전자', market: 'KOSPI', currency: 'KRW', quantity: 3, lastPrice: 71000, averagePurchasePrice: 70000 }],
      () => false,
    );
    const res = await post({ passphrase: PASS });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="mystock-phone\.mystock"/);
    const text = await res.text();
    assert.ok(!text.includes('005930') && !text.includes('123-45-678901'));
    const opened = await openPhoneFile(text, PASS);
    assert.equal(opened.tabs.holdings?.[1][2], '005930');
    assert.equal(opened.tabs.holdings?.[1].at(-1), '삼성전자');
    assert.equal(opened.tabs.meta?.[2][0], 'exportedAt');
    assert.equal(opened.tabs.meta?.[2][1], res.headers.get('x-phone-file-exported-at'));
    await assert.rejects(openPhoneFile(text, 'wrong passphrase'), code('passphrase'));
  } finally {
    _setMonthlyAvgRateSourceForTest(null);
  }
});
