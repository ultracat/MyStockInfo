import fs from 'node:fs';
import path from 'node:path';
import { configureBrokers, isBrokersConfigured } from '@ultracat/korea-broker-api';
import { platform } from './core/platform';
import { getDataDir } from './paths';
import { JsonStore } from './jsonStore';
import { SecretJsonStore } from './secretJsonStore';

/** 증권사 모듈에 앱의 자격증명·저장소를 꽂는다 — 이미 설정됐으면 아무것도 안 한다. 저장소는 부를 때마다 새로 만든다(getDataDir()를 늦게 부르게). */
export function ensureBrokersConfigured(): void {
  if (isBrokersConfigured()) return;
  configureBrokers({
    // 자격증명은 Platform을 거친다(데스크톱: credentials.ts 그대로) — 부를 때마다 platform()을 본다(설정 순서와 무관하게).
    credentials: { get: (broker) => platform().credentials.get(broker), has: (broker) => platform().credentials.has(broker) },
    secretStore<T extends object>(fileName: string) {
      return {
        read: () => new SecretJsonStore<T>(fileName, getDataDir()).read(),
        write: (value: T) => new SecretJsonStore<T>(fileName, getDataDir()).write(value),
        remove: () => fs.rmSync(path.join(getDataDir(), fileName), { force: true }),
      };
    },
    cacheStore<T>(fileName: string, initial: T) {
      const store = () => new JsonStore<T>(fileName, getDataDir(), initial, { onCorrupt: 'reset' });
      return { read: () => store().read(), write: (value: T) => store().write(value) };
    },
    // 토스는 재발급하면 이전 토큰이 바로 죽는다 — 만료 전 401은 "다른 기기(폰 등)가 같은 키로 새로 발급"으로 보고 다시 발급하지 않는다
    // (서로 밀어내는 핑퐁 방지). 라우트가 409 BROKER_TOKEN_REVOKED로 알리고, 사용자가 다시 연결하면 푼다(core/routes/brokers.ts POST /accounts/:broker/reconnect).
    tokenRevocation: { toss: 'throw' },
  });
}
