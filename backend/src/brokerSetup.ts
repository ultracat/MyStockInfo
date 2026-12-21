import fs from 'node:fs';
import path from 'node:path';
import { configureBrokers, isBrokersConfigured } from '@ultracat/korea-broker-api';
import { BROKER_TOKEN_REVOCATION, platformBrokerCredentials } from './core/brokerConfig';
import { getDataDir } from './paths';
import { JsonStore } from './jsonStore';
import { SecretJsonStore } from './secretJsonStore';

/** 증권사 모듈에 앱의 자격증명·저장소를 꽂는다 — 이미 설정됐으면 아무것도 안 한다. 저장소는 부를 때마다 새로 만든다(getDataDir()를 늦게 부르게). */
export function ensureBrokersConfigured(): void {
  if (isBrokersConfigured()) return;
  configureBrokers({
    // 자격증명은 Platform을 거친다(데스크톱: credentials.ts 그대로). 자격증명·밀려남 정책은 모바일과 같은 값(core/brokerConfig.ts).
    credentials: platformBrokerCredentials,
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
    tokenRevocation: BROKER_TOKEN_REVOCATION,
  });
}
