// 앱이 다루는 증권사 id — 증권사 모듈(`brokers/`)이 아는 API 증권사(`ApiBrokerId`)에, CSV로만 관리하는 증권사(삼성·미래에셋)를 더한 것.
// 증권사 모듈은 이 파일을 모른다(경계: backend/brokers/tsconfig.json).
import type { ApiBrokerId } from '../brokers/src/types';

export type BrokerId = ApiBrokerId | 'samsung' | 'mirae';
