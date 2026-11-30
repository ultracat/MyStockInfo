import { KNOWN_BROKERS } from './knownBrokers';
import { getKbLinkedAccountId, isKbConfigured } from '../brokers/src/kb/kbClient';
import { isTossConfigured } from '../brokers/src/toss/tossClient';
import { isKisConfigured } from '../brokers/src/kis/kisClient';
import { isNhConfigured } from '../brokers/src/nh/nhClient';
import { isKiwoomConfigured } from '../brokers/src/kiwoom/kiwoomClient';
import { isLsConfigured } from '../brokers/src/ls/lsClient';
import { isDbConfigured } from '../brokers/src/db/dbClient';
import type { BrokerId } from './brokerIds';

/** holdings.json/trades.json의 행은 두 종류다 — (1) 실시간 조회(write-through)와
 *  KB 동기화가 브로커 API로부터 다시 채우는 **미러**, (2) CSV/Sheets 가져오기와
 *  수동 입력만이 유일한 원본인 **수동 행**. 예전엔 가져오기가 둘을 구분 없이
 *  덮어써서, 같은 체결이 import UUID와 브로커 id로 두 번 저장되거나(2026-10-19
 *  중복 사고) Sheets 가져오기가 API 계좌 행까지 지웠다.
 *
 *  규칙: true인 (broker, accountId)는 **실시간 조회·동기화만 쓴다** — CSV/Sheets
 *  가져오기는 그 행을 건너뛰고(skipped), Sheets 전체 교체도 기존 행을 그대로 둔다.
 *  내보내기(CSV/Sheets)는 이 구분 없이 전부 내보낸다.
 *  - 토스/KIS(`hasApiIntegration`): 계좌 전부
 *  - KB: 자격증명에 등록된 연동 계좌 하나만(나머지 KB 계좌 — IRP/연금저축 등 — 는
 *    API로 못 읽어서 수동 행이다, routes/kb.ts 참고) */
export type SyncOwnership = (broker: BrokerId, accountId: string) => boolean;

/** 위 규칙의 판정 함수를 만든다 — KB 연동 계좌 id는 키체인에 암호화된 자격증명 안에 있어 읽기가 비동기라, 한 번 읽어 두고
 *  행마다 부르는 판정은 동기로 한다(가져오기는 수천 행을 거른다). 가져오기 한 번마다 새로 만든다(설정이 바뀌었을 수 있다). */
export async function loadSyncOwnership(): Promise<SyncOwnership> {
  const kbLinked = isKbConfigured() ? await getKbLinkedAccountId() : null;
  return (broker, accountId) => {
    if (KNOWN_BROKERS.some((b) => b.id === broker && b.hasApiIntegration)) return true;
    if (broker === 'kb') return kbLinked !== null && kbLinked === accountId;
    return false;
  };
}

/** 배당 기록의 소유권 — 토스증권·한국투자증권은 API 키가 있으면 **모든 계좌의 배당이 API 동기화 소유**다
 *  (2026-11-09 사용자 결정: "항상 API 우선으로 로컬을 덮어쓴다"). 동기화가 그 계좌 기록을 통째로 교체하므로
 *  CSV·Sheets 가져오기와 화면 직접 입력은 그 행을 쓰지 않는다. KB는 배당 API로 가져올 수 있는 계좌가 없어
 *  (연동 계좌 하나뿐, IRP·연금저축 불가) 보유종목·매매내역과 달리 배당은 수동 소유다. */
export function isDividendSyncOwned(row: { broker: BrokerId; currency?: string | null }): boolean {
  if (row.broker === 'toss') return isTossConfigured();
  // 한국투자증권 API(CTRGA011R)는 **국내(원화) 배당만** 준다 — 미국 주식 배당(USD)은 계좌 기준 API가 없어
  // 사용자가 직접 적는다. 그래서 KIS는 원화 기록만 동기화 소유이고, 달러 기록은 수동 소유다(동기화가 안 지운다).
  if (row.broker === 'kis') return isKisConfigured() && row.currency !== 'USD';
  // NH투자증권은 국내(종합거래내역)·해외(해외 일별거래내역) 배당을 모두 계좌 기준으로 준다 — 원화·달러 모두 동기화 소유.
  if (row.broker === 'nh') return isNhConfigured();
  // 키움증권도 위탁종합거래내역 입금에서 원화·달러 배당을 모두 받는다(실키 미검증).
  if (row.broker === 'kiwoom') return isKiwoomConfigured();
  // LS증권은 계좌 거래내역에서 원화 배당만 확인돼 원화 기록만(KIS와 같음), DB증권은 해외 거래내역까지 받아 원화·달러 모두(실키 미검증).
  if (row.broker === 'ls') return isLsConfigured() && row.currency !== 'USD';
  if (row.broker === 'db') return isDbConfigured();
  return false;
}
