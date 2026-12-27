import { api } from './api';
import { CSV_ONLY_BROKER_IDS } from './brokers';
import { unionKnownAccounts } from './calc/knownAccounts';

/** 이 컴퓨터 기록에 나온 계좌 전부(매매내역·보유종목·배당·별칭·세금 유형) — 설정의 계좌 목록과 "매매내역 추가" 폼이 함께 쓴다.
 *  하나라도 못 읽으면 던진다: 빠진 목록으로 "없는 계좌"라고 판단하면 같은 계좌가 둘로 갈라진다. */
export async function loadLocalAccounts() {
  const [labels, taxTypes, dividends, stored] = await Promise.all([
    api.listAccountLabels(),
    api.listAccountTaxTypes(),
    api.listDividends(),
    Promise.all(CSV_ONLY_BROKER_IDS.flatMap((broker) => [api.listHoldingsStore({ broker }), api.listTradesStore({ broker })])),
  ]);
  return { labels, taxTypes, accounts: unionKnownAccounts({ accounts: [...stored.flat(), ...labels, ...taxTypes], dividends }) };
}
