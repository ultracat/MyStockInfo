// 체험 도구 — 저장소를 받은 개발자가 `npm run try -- <증권사>`로, 자기 앱에 붙이기 전에 자기 증권사 키로 이 라이브러리를 먼저 시험해 본다.
// 저장소 안의 개발 도구다 — npm 패키지에는 들어가지 않는다(`files`는 dist뿐). 빌드 없이 tsx로 src를 바로 쓴다.
// 읽기 전용 호출만 한다(계좌 목록·잔고 요약). 계좌번호·금액·수량·종목은 기본으로 가린다(`--show`로 보임 — 화면 공유·스크린샷·이슈 첨부 대비).
// 토큰은 <홈>/tokens에 암호화 저장해 다시 실행해도 재발급하지 않는다(KIS 1분에 1회·NH 재발급마다 보안 알림). 토스는 라이브러리가
// 토큰을 저장하지 않아(계정당 1개라 실행마다 새로 받음) 실행할 때마다 같은 계정의 다른 연결이 끊긴다.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configureBrokers } from '../../src/config';
import { CREDENTIAL_FIELDS, type CredentialFieldSpec } from '../../src/credentialFields';
import { isBrokerApiError, BrokerCredentialsMissingError } from '../../src/errors';
import { fetchKbPortfolio, getKbLinkedAccountId } from '../../src/kb/kbClient';
import { getAdapter } from '../../src/registry';
import { createEncryptedFileStore } from '../../src/stores/encryptedFileStore';
import { createPlainFileStore } from '../../src/stores/plainFileStore';
import type { ApiBrokerId, BrokerAccount } from '../../src/types';
import { redactText } from '../../src/util/logRedact';

const BROKERS = Object.keys(CREDENTIAL_FIELDS) as ApiBrokerId[];
const LABELS: Record<ApiBrokerId, string> = {
  toss: '토스증권', kis: '한국투자증권', nh: 'NH투자증권', kiwoom: '키움증권', ls: 'LS증권', db: 'DB증권', kb: 'KB증권',
};
const RUN = 'npm run try --';

export const USAGE = [
  `사용법: ${RUN} <증권사> [--show] [--yes] [--dir <폴더>]`,
  `        ${RUN} forget [--dir <폴더>]`,
  '',
  `  <증권사>   ${BROKERS.join(' | ')}`,
  '  --show     계좌번호·금액·수량·종목을 가리지 않고 보여 준다(기본은 가림)',
  '  --yes      토스증권 확인 질문을 건너뛴다(터미널이 아닐 때 필요)',
  '  --dir      토큰을 저장할 폴더(기본 ~/.korea-broker-api, 환경변수 KBA_HOME)',
  '  forget     저장한 토큰·캐시·암호화 키를 지운다',
  '',
  '키는 환경변수 KBA_<증권사>_<필드>로 주거나(예: KBA_KIS_APPKEY), 터미널에서 실행하면 물어본다.',
  '자세한 안내: https://github.com/ultracat/korea-broker-api/blob/main/docs/try.md (English: docs/try.en.md)',
].join('\n');

export interface TryArgs {
  command: 'try' | 'forget' | 'help';
  broker?: ApiBrokerId;
  show: boolean;
  yes: boolean;
  dir?: string;
  error?: string;
}

export function parseTryArgs(argv: string[]): TryArgs {
  const args: TryArgs = { command: 'help', show: false, yes: false };
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--show') args.show = true;
    else if (a === '--yes' || a === '-y') args.yes = true;
    else if (a === '--help' || a === '-h') return { ...args, command: 'help' };
    else if (a === '--dir') {
      const v = argv[++i];
      if (!v) return { ...args, error: '--dir 뒤에 폴더를 주세요' };
      args.dir = v;
    } else rest.push(a);
  }
  const [broker, extra] = rest;
  if (!broker) return args;
  if (broker === 'forget') return extra ? { ...args, error: `모르는 인자입니다: ${extra}` } : { ...args, command: 'forget' };
  if (!(BROKERS as string[]).includes(broker)) return { ...args, error: `지원하지 않는 증권사입니다: ${broker} (${BROKERS.join(' | ')})` };
  if (extra) return { ...args, error: `모르는 인자입니다: ${extra}` };
  return { ...args, command: 'try', broker: broker as ApiBrokerId };
}

/** 환경변수 이름 — 실서버 점검(`npm run check:<증권사>`)과 같은 규칙. */
export function envName(broker: ApiBrokerId, key: string): string {
  return `KBA_${broker.toUpperCase()}_${key.toUpperCase()}`;
}

export function credentialsFromEnv(broker: ApiBrokerId, env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of CREDENTIAL_FIELDS[broker]) {
    const v = env[envName(broker, f.key)]?.trim();
    if (v) out[f.key] = v;
  }
  return out;
}

export function missingFields(broker: ApiBrokerId, creds: Record<string, string>): CredentialFieldSpec[] {
  return CREDENTIAL_FIELDS[broker].filter((f) => !creds[f.key]);
}

/** 끝 두 자리만 남기고 숫자를 가린다 — 구분자(-)는 그대로. */
export function maskAccount(s: string): string {
  const digits = s.replace(/\D/g, '').length;
  let seen = 0;
  return s.replace(/\d/g, (d) => (++seen > digits - 2 && digits > 2 ? d : '*'));
}

export function homeDir(env: Record<string, string | undefined>, home: string): string {
  return env.KBA_HOME?.trim() || path.join(home, '.korea-broker-api');
}

/** 토큰 암호화 키 — KBA_TOKEN_KEY가 있으면 그것, 없으면 <홈>/token.key(0600)를 만들어 두고 다시 쓴다. */
export function loadOrCreateKey(dir: string, env: Record<string, string | undefined>): string {
  const fromEnv = env.KBA_TOKEN_KEY?.trim();
  if (fromEnv) return fromEnv;
  const file = path.join(dir, 'token.key');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const key = randomBytes(32).toString('base64');
  fs.writeFileSync(file, key, { mode: 0o600 });
  return key;
}

export interface TryIo {
  out(line: string): void;
  err(line: string): void;
  isTTY: boolean;
  ask(question: string, opts: { hidden: boolean }): Promise<string>;
}

export interface TryPosition {
  symbol: string;
  name: string;
  quantity: number;
  marketValue: number;
  currency: string | null;
}

export interface TryTarget {
  listAccounts(): Promise<BrokerAccount[]>;
  getPortfolio(accountId: string): Promise<{ positions: TryPosition[]; totalMarketValueKrw?: number | null; cashBalanceKrw?: number | null }>;
}

const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;

export async function runTry(target: TryTarget, opts: { label: string; show: boolean; out: (line: string) => void }): Promise<void> {
  const { out, show } = opts;
  const hide = (s: string) => (show ? s : '•••');
  const accounts = await target.listAccounts();
  if (accounts.length === 0) {
    out(`✔ ${opts.label} 연결 성공 — 하지만 조회되는 계좌가 없습니다(이 키에 연결된 계좌를 확인하세요)`);
    return;
  }
  // 계좌 목록만으로는 연결을 확인했다고 할 수 없다(KIS·DB는 자격증명의 계좌를 그대로 돌려준다) — 잔고까지 받은 뒤에 성공을 찍는다.
  const portfolios: Awaited<ReturnType<TryTarget['getPortfolio']>>[] = [];
  for (const a of accounts) portfolios.push(await target.getPortfolio(a.id));
  out(`✔ ${opts.label} 연결 성공 — 계좌 ${accounts.length}개`);
  for (const [i, a] of accounts.entries()) {
    const no = a.accountNumber ? (show ? a.accountNumber : maskAccount(a.accountNumber)) : a.id;
    out(`  [${i + 1}] ${no}${a.accountType ? ` (${a.accountType})` : ''}${a.paper ? ' · 모의투자' : ''}`);
    const p = portfolios[i];
    const parts = [`보유 종목 ${p.positions.length}개`];
    if (p.totalMarketValueKrw != null) parts.push(`평가금액 ${hide(won(p.totalMarketValueKrw))}`);
    if (p.cashBalanceKrw != null) parts.push(`예수금 ${hide(won(p.cashBalanceKrw))}`);
    out(`      ${parts.join(' · ')}`);
    if (!show) continue;
    for (const pos of p.positions.slice(0, 5)) {
      const value = pos.currency && pos.currency !== 'KRW' ? `${pos.marketValue.toLocaleString('en-US')} ${pos.currency}` : won(pos.marketValue);
      out(`      - ${pos.symbol} ${pos.name}  수량 ${hide(pos.quantity.toLocaleString('ko-KR'))} · 평가 ${hide(value)}`);
    }
    if (p.positions.length > 5) out(`      … 외 ${p.positions.length - 5}개`);
  }
  if (!show) out('  (계좌번호·금액·종목은 가렸습니다 — 보려면 --show)');
}

function defaultTarget(broker: ApiBrokerId): TryTarget {
  if (broker === 'kb') {
    // KB증권은 앱키가 계좌 하나에 고정 — 계좌 목록 API가 없어 그 계좌 하나로 본다.
    return {
      listAccounts: async () => {
        const id = await getKbLinkedAccountId();
        return [{ id: id ?? 'kb', accountNumber: id ?? undefined }];
      },
      getPortfolio: async () => ({ positions: await fetchKbPortfolio() }),
    };
  }
  const adapter = getAdapter(broker);
  return { listAccounts: () => adapter.listAccounts(), getPortfolio: (id) => adapter.getPortfolio(id) };
}

const NOTICES: Partial<Record<ApiBrokerId, string>> = {
  kis: '한국투자증권은 접근 토큰 발급이 1분에 1회로 제한됩니다 — 받은 토큰(약 24시간 유효)은 저장해 두고 다시 씁니다.',
  nh: 'NH투자증권은 토큰을 새로 받을 때마다 계좌주에게 보안 알림이 갑니다 — 받은 토큰은 저장해 두고 다시 씁니다.',
  kiwoom: '키움증권 연동은 아직 실제 키로 확인되지 않았습니다 — 결과를 이슈로 알려 주시면 큰 도움이 됩니다.',
  ls: 'LS증권 연동은 아직 실제 키로 확인되지 않았습니다 — 결과를 이슈로 알려 주시면 큰 도움이 됩니다.',
  db: 'DB증권 연동은 아직 실제 키로 확인되지 않았습니다 — 결과를 이슈로 알려 주시면 큰 도움이 됩니다.',
};

export async function main(
  argv: string[],
  env: Record<string, string | undefined>,
  io: TryIo,
  deps: { home?: string; targetFor?: (broker: ApiBrokerId) => TryTarget } = {},
): Promise<number> {
  const args = parseTryArgs(argv);
  if (args.error) {
    io.err(`✖ ${args.error}\n`);
    io.err(USAGE);
    return 1;
  }
  if (args.command === 'help') {
    io.out(USAGE);
    return 0;
  }
  const dir = args.dir ?? homeDir(env, deps.home ?? os.homedir());

  if (args.command === 'forget') {
    for (const name of ['tokens', 'cache', 'token.key']) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    io.out(`✔ 저장한 토큰·캐시·암호화 키를 지웠습니다(${dir})`);
    return 0;
  }

  const broker = args.broker!;
  const label = LABELS[broker];
  const creds = credentialsFromEnv(broker, env);
  const missing = missingFields(broker, creds);
  if (missing.length && !io.isTTY) {
    io.err(`✖ ${label} 키가 없습니다 — 환경변수로 주거나 터미널에서 실행하면 물어봅니다:`);
    for (const f of missing) io.err(`  export ${envName(broker, f.key)}=...   # ${f.label}`);
    return 1;
  }
  for (const f of missing) {
    const v = (await io.ask(`${label} ${f.label}${f.placeholder ? ` (예: ${f.placeholder})` : ''}: `, { hidden: f.secret })).trim();
    if (!v) {
      io.err(`✖ ${f.label}이(가) 비어 있습니다`);
      return 1;
    }
    creds[f.key] = v;
  }

  if (broker === 'toss' && !args.yes) {
    const warn = '토스증권은 계정당 토큰이 1개입니다 — 진행하면(실행할 때마다) 이 계정의 다른 연결(다른 프로그램)이 끊깁니다.';
    if (!io.isTTY) {
      io.err(`✖ ${warn} 괜찮으면 --yes를 붙여 다시 실행하세요.`);
      return 1;
    }
    const answer = await io.ask(`${warn} 계속할까요? (y/N) `, { hidden: false });
    if (!/^y(es)?$/i.test(answer.trim())) {
      io.out('그만둡니다.');
      return 1;
    }
  }
  if (NOTICES[broker]) io.out(`ℹ ${NOTICES[broker]}`);

  configureBrokers({
    credentials: { get: async (b) => (b === broker ? creds : null), has: (b) => b === broker },
    secretStore: createEncryptedFileStore({ dir: path.join(dir, 'tokens'), key: loadOrCreateKey(dir, env) }),
    cacheStore: createPlainFileStore({ dir: path.join(dir, 'cache') }).cacheStore,
  });

  try {
    await runTry((deps.targetFor ?? defaultTarget)(broker), { label, show: args.show, out: (l) => io.out(l) });
  } catch (err) {
    if (isBrokerApiError(err)) {
      io.err(`✖ ${label} API 오류 (HTTP ${err.status}): ${redactText(err.message)}`);
      if (err.body) io.err(`  응답: ${redactText(err.body).slice(0, 500)}`);
    } else if (err instanceof BrokerCredentialsMissingError) {
      io.err(`✖ ${err.message}`);
    } else {
      io.err(`✖ ${redactText(err instanceof Error ? err.message : String(err))}`);
    }
    io.err('  키·계좌 정보가 맞는지, 증권사 개발자 센터에서 이 키의 API 사용 신청이 끝났는지 확인하세요.');
    return 1;
  }
  io.out('');
  if (broker === 'toss') io.out('토스증권 토큰은 저장하지 않습니다 — 실행할 때마다 새로 받으므로 그때마다 같은 계정의 다른 연결이 끊깁니다.');
  else io.out(`토큰은 ${path.join(dir, 'tokens')}에 암호화해 두었습니다 — 다시 실행해도 새로 받지 않습니다. 지우려면: ${RUN} forget`);
  io.out('앱에 붙이는 법: https://github.com/ultracat/korea-broker-api/blob/main/docs/usage.md (English: docs/usage.en.md)');
  return 0;
}
