// 체험 도구(`npm run try -- <증권사>`) — 저장소를 받은 개발자가 자기 키로 이 라이브러리를 먼저 시험해 본다(npm 패키지에는 없음).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  credentialsFromEnv, envName, homeDir, loadOrCreateKey, main, maskAccount, missingFields, parseTryArgs, runTry,
  type TryIo, type TryTarget,
} from '../scripts/try/try';

const POSIX = process.platform !== 'win32';
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kba-try-'));

function fakeIo(opts: { tty?: boolean; answers?: string[] } = {}) {
  const lines: string[] = [];
  const asked: { q: string; hidden: boolean }[] = [];
  const answers = [...(opts.answers ?? [])];
  const io: TryIo = {
    out: (l) => void lines.push(l),
    err: (l) => void lines.push(l),
    isTTY: opts.tty ?? false,
    ask: async (q, o) => {
      asked.push({ q, hidden: o.hidden });
      return answers.shift() ?? '';
    },
  };
  return { io, lines, asked, text: () => lines.join('\n') };
}

const fakeTarget = (): TryTarget => ({
  listAccounts: async () => [
    { id: 'a1', accountNumber: '123-45-678901' },
    { id: 'a2', accountNumber: '98765432-03', paper: true },
  ],
  getPortfolio: async () => ({
    totalMarketValueKrw: 1234567,
    cashBalanceKrw: 50000,
    positions: [{ symbol: '000000', name: '가짜종목', quantity: 7, marketValue: 70000, currency: 'KRW' }],
  }),
});

test('parseTryArgs: <증권사> [--show] [--yes] [--dir], forget, 도움말, 잘못된 입력', () => {
  assert.deepEqual(parseTryArgs(['toss']), { command: 'try', broker: 'toss', show: false, yes: false });
  assert.deepEqual(parseTryArgs(['kis', '--show', '--yes', '--dir', '/x']), { command: 'try', broker: 'kis', show: true, yes: true, dir: '/x' });
  assert.deepEqual(parseTryArgs(['forget']), { command: 'forget', show: false, yes: false });
  assert.equal(parseTryArgs([]).command, 'help');
  assert.equal(parseTryArgs(['--help']).command, 'help');
  assert.match(parseTryArgs(['samsung']).error ?? '', /samsung/);
  assert.match(parseTryArgs(['toss', '--dir']).error ?? '', /--dir/);
  assert.match(parseTryArgs(['toss', 'kis']).error ?? '', /kis/);
});

test('credentialsFromEnv: KBA_<증권사>_<필드 대문자>(실서버 점검과 같은 이름), 빠진 필드 목록', () => {
  assert.equal(envName('toss', 'clientId'), 'KBA_TOSS_CLIENTID');
  const env = { KBA_TOSS_CLIENTID: 'id', KBA_TOSS_CLIENTSECRET: '  ', KBA_KIS_APPKEY: 'k' };
  assert.deepEqual(credentialsFromEnv('toss', env), { clientId: 'id' }, '빈 값은 없는 것으로');
  assert.deepEqual(missingFields('toss', credentialsFromEnv('toss', env)).map((f) => f.key), ['clientSecret']);
});

test('maskAccount: 끝 두 자리만 남기고 숫자를 가린다(구분자는 그대로)', () => {
  assert.equal(maskAccount('123-45-678901'), '***-**-****01');
  assert.equal(maskAccount('98765432-03'), '********-03');
  assert.equal(maskAccount('7'), '*');
});

test('homeDir: KBA_HOME이 있으면 그것, 없으면 ~/.korea-broker-api', () => {
  assert.equal(homeDir({ KBA_HOME: '/tmp/kba' }, '/home/u'), '/tmp/kba');
  assert.equal(homeDir({}, '/home/u'), path.join('/home/u', '.korea-broker-api'));
});

test('loadOrCreateKey: 처음엔 32바이트 키 파일(0600)을 만들고 다음엔 같은 키, KBA_TOKEN_KEY가 있으면 그것', { skip: !POSIX }, () => {
  const dir = tempDir();
  const k1 = loadOrCreateKey(dir, {});
  assert.equal(Buffer.from(k1, 'base64').length, 32);
  assert.equal(fs.statSync(path.join(dir, 'token.key')).mode & 0o777, 0o600);
  assert.equal(loadOrCreateKey(dir, {}), k1, '다시 실행해도 같은 키 — 저장된 토큰을 다시 쓴다(재발급 없음)');
  const envKey = Buffer.alloc(32, 1).toString('base64');
  assert.equal(loadOrCreateKey(tempDir(), { KBA_TOKEN_KEY: envKey }), envKey);
});

test('runTry: 계좌번호·금액·수량·종목은 기본으로 가리고 --show면 보인다, 모의투자 표시', async () => {
  const hidden = fakeIo();
  await runTry(fakeTarget(), { label: '토스증권', show: false, out: hidden.io.out });
  const t = hidden.text();
  assert.match(t, /계좌 2개/);
  assert.match(t, /\*\*\*-\*\*-\*\*\*\*01/);
  assert.match(t, /모의투자/);
  assert.match(t, /보유 종목 1개/);
  assert.match(t, /--show/, '가린 것을 보는 법을 알려 준다');
  assert.doesNotMatch(t, /678901|1,234,567|70,000|50,000|가짜종목|000000/);

  const shown = fakeIo();
  await runTry(fakeTarget(), { label: '토스증권', show: true, out: shown.io.out });
  assert.match(shown.text(), /123-45-678901/);
  assert.match(shown.text(), /1,234,567/);
  assert.match(shown.text(), /70,000/);
  assert.match(shown.text(), /000000 가짜종목/);
});

test('runTry: 계좌가 없으면 그렇다고 알려 주고 실패하지 않는다', async () => {
  const f = fakeIo();
  await runTry({ listAccounts: async () => [], getPortfolio: async () => { throw new Error('부르면 안 됨'); } }, { label: 'LS증권', show: false, out: f.io.out });
  assert.match(f.text(), /계좌가 없습니다/);
});

test('main: 키가 없고 터미널이 아니면 export 할 환경변수 이름을 알려 주고 1', async () => {
  const f = fakeIo();
  const code = await main(['kis'], { KBA_HOME: tempDir() }, f.io, { targetFor: () => fakeTarget() });
  assert.equal(code, 1);
  assert.match(f.text(), /KBA_KIS_APPKEY/);
  assert.match(f.text(), /KBA_KIS_APPSECRET/);
});

test('main: 터미널이면 빠진 키를 물어보고 비밀 필드는 숨겨 입력받는다', async () => {
  const f = fakeIo({ tty: true, answers: ['fake-key', 'fake-secret'] });
  const code = await main(['ls'], { KBA_HOME: tempDir() }, f.io, { targetFor: () => fakeTarget() });
  assert.equal(code, 0, f.text());
  assert.deepEqual(f.asked.map((a) => a.hidden), [false, true]);
  assert.doesNotMatch(f.text(), /fake-secret/, '입력한 비밀값을 다시 찍지 않는다');
});

test('main: 토스는 계정당 토큰 1개라 확인을 받는다 — 터미널이 아니면 --yes가 있어야 진행', async () => {
  const env = { KBA_HOME: tempDir(), KBA_TOSS_CLIENTID: 'id', KBA_TOSS_CLIENTSECRET: 'secret' };
  const refused = fakeIo();
  assert.equal(await main(['toss'], env, refused.io, { targetFor: () => fakeTarget() }), 1);
  assert.match(refused.text(), /--yes/);

  const no = fakeIo({ tty: true, answers: ['n'] });
  assert.equal(await main(['toss'], env, no.io, { targetFor: () => fakeTarget() }), 1);

  const yes = fakeIo();
  assert.equal(await main(['toss', '--yes'], env, yes.io, { targetFor: () => fakeTarget() }), 0, yes.text());
  assert.match(yes.text(), /토스증권/);
  // 토스는 토큰을 저장하지 않는다(실행마다 새로 받음) — "다시 받지 않는다"고 말하면 안 된다
  assert.match(yes.text(), /저장하지 않/);
  assert.doesNotMatch(yes.text(), /새로 받지 않습니다/);
});

test('main: 증권사 API 오류는 상태 코드와 가린 본문으로 보여 주고 1', async () => {
  const f = fakeIo();
  const err = Object.assign(new Error('인증 실패'), { status: 401, body: '{"msg":"bad key","acct":"12345678901234"}' });
  const target: TryTarget = { listAccounts: async () => { throw err; }, getPortfolio: async () => ({ positions: [] }) };
  const env = { KBA_HOME: tempDir(), KBA_LS_APPKEY: 'k', KBA_LS_APPSECRET: 's' };
  assert.equal(await main(['ls'], env, f.io, { targetFor: () => target }), 1);
  assert.match(f.text(), /401/);
  assert.doesNotMatch(f.text(), /12345678901234/, '긴 숫자열(계좌번호 등)은 가린다');
});

test('main forget: 이 명령이 만든 것(tokens·cache·token.key)만 지운다', async () => {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'tokens'));
  fs.writeFileSync(path.join(dir, 'tokens', 'kis-token.json'), '{}');
  fs.writeFileSync(path.join(dir, 'token.key'), 'x');
  fs.writeFileSync(path.join(dir, 'mine.txt'), '남겨야 함');
  const f = fakeIo();
  assert.equal(await main(['forget'], { KBA_HOME: dir }, f.io), 0);
  assert.equal(fs.existsSync(path.join(dir, 'tokens')), false);
  assert.equal(fs.existsSync(path.join(dir, 'token.key')), false);
  assert.equal(fs.existsSync(path.join(dir, 'mine.txt')), true);
});

test('main: 도움말은 0, 잘못된 입력은 사용법과 1', async () => {
  const h = fakeIo();
  assert.equal(await main(['--help'], {}, h.io), 0);
  assert.match(h.text(), /npm run try -- <증권사>/);
  const bad = fakeIo();
  assert.equal(await main(['samsung'], {}, bad.io), 1);
  assert.match(bad.text(), /npm run try -- <증권사>/);
});

test('main: 한국투자증권 안내는 발급 제한을 1분에 1회로 말하고, 토큰은 저장해 다시 쓴다고 알린다', async () => {
  const f = fakeIo();
  const env = { KBA_HOME: tempDir(), KBA_KIS_APPKEY: 'k', KBA_KIS_APPSECRET: 's', KBA_KIS_ACCOUNTNUMBER: '12345678', KBA_KIS_ACCOUNTPRODUCTCODE: '01' };
  assert.equal(await main(['kis'], env, f.io, { targetFor: () => fakeTarget() }), 0, f.text());
  assert.match(f.text(), /1분에 1회/);
  assert.doesNotMatch(f.text(), /하루 1회/);
  assert.match(f.text(), /새로 받지 않습니다/);
});

test('runTry: 계좌 목록만 돌려주고 첫 조회가 실패하면 "연결 성공"을 찍지 않는다(KIS·DB의 listAccounts는 네트워크를 안 탄다)', async () => {
  const f = fakeIo();
  const target: TryTarget = { ...fakeTarget(), getPortfolio: async () => { throw new Error('토큰 발급 실패'); } };
  await assert.rejects(runTry(target, { label: '한국투자증권', show: false, out: f.io.out }));
  assert.doesNotMatch(f.text(), /연결 성공/);
});
