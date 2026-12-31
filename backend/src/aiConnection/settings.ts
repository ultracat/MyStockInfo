import { randomBytes } from 'node:crypto';
import { getDataDir } from '../paths';
import { JsonStore } from '../jsonStore';
import { SealedValueStore } from '../sealedValueStore';

// AI 연결(읽기 전용 MCP 서버)의 설정과 토큰 — 둘 다 **이 PC의 것**이라 백업에 넣지 않고 복원으로 덮어쓰지도 않는다(backup.ts PC_ONLY_FILES).
// 노트: backend/notes/AI-연결.md

export const AI_CONNECTION_FILE = 'ai-connection.json';
/** ⚠ `<이름>-token.json`으로 짓지 않는다 — backup.ts가 증권사 접속 토큰으로 보고 비밀번호 복원 뒤 지운다. */
export const AI_TOKEN_FILE = 'ai-connection-secret.json';

/** 클라이언트 설정에 적는 값이라 고정한다. 백엔드(4317~4336)와 겹치지 않고, OS가 임시로 나눠 주는 범위(Linux 32768~)보다 낮다. */
export const DEFAULT_AI_PORT = 24317;

export interface AiConnectionSettings {
  enabled: boolean;
  /** 금액 빼고 비중만 — 저장된 적이 없으면 켜짐. */
  weightsOnly: boolean;
  port: number;
  /** 도구를 부른 누적 횟수와, 토큰이 맞은 요청이 마지막으로 온 시각. */
  readCount: number;
  lastAccessAt: string | null;
  /** 비중 구간을 흐리는 비밀 씨앗(coarse.ts) — 켤 때 만들고, 토큰을 바꿔도 그대로 둔다(바뀌면 여러 번 읽어 평균을 낼 수 있다). */
  blurSeed: string;
}

/** 아직 저장한 씨앗이 없을 때 이 실행 동안 쓴다 — 도구는 파일에 쓰지 않는다. */
const temporarySeed = randomBytes(32).toString('hex');

const store = () => new JsonStore<Partial<AiConnectionSettings>>(AI_CONNECTION_FILE, getDataDir(), {}, { onCorrupt: 'reset' });

export function isAllowedPort(port: unknown): port is number {
  // 4317~4336은 앱 백엔드, 5173은 개발 화면
  return Number.isInteger(port) && (port as number) >= 1024 && (port as number) <= 65535 && !((port as number) >= 4317 && (port as number) <= 4336) && port !== 5173;
}

/** 이상한 값은 늘 안전한 쪽으로 — 켜짐은 정확히 true일 때만, 금액은 정확히 false일 때만 나간다. */
export function getAiSettings(): AiConnectionSettings {
  const s = store().read() ?? {};
  return {
    enabled: s.enabled === true,
    weightsOnly: s.weightsOnly !== false,
    port: isAllowedPort(s.port) ? s.port : DEFAULT_AI_PORT,
    readCount: Number.isInteger(s.readCount) && (s.readCount as number) >= 0 ? (s.readCount as number) : 0,
    lastAccessAt: typeof s.lastAccessAt === 'string' ? s.lastAccessAt : null,
    blurSeed: typeof s.blurSeed === 'string' && /^[0-9a-f]{64}$/.test(s.blurSeed) ? s.blurSeed : temporarySeed,
  };
}

export function saveAiSettings(patch: Partial<AiConnectionSettings>): void {
  store().write({ ...getAiSettings(), ...patch });
}

const TOKEN_RE = /^mystock-ai1-[A-Za-z0-9_-]{43}$/;
const tokenStore = new SealedValueStore<string>(AI_TOKEN_FILE, (raw) => (typeof raw === 'string' && TOKEN_RE.test(raw) ? raw : null));

/** 토큰은 앱의 API 토큰과 무관한 256비트 난수다. */
export async function createAiToken(): Promise<string> {
  const token = `mystock-ai1-${randomBytes(32).toString('base64url')}`;
  await tokenStore.write(token);
  return token;
}

export const readAiToken = (): Promise<string | null> => tokenStore.read();
