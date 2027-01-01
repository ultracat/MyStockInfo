import type { FlatHolding, ToKrw } from '../../calc/overview';
import type { HoldingGaps } from '../../calc/timeWeighted';
import type { AccountLabel, DividendRecord, StoredTrade } from '../../types';
import { ContributionCard } from './ContributionCard';
import { TwrCard, useTwrInputs } from './TwrCard';

/** 시간가중 수익률 + 수익 기여도 — 기간과 받은 자료(월말 종가·환율)를 같이 쓴다. */
export function ReturnCards(props: {
  holdings: FlatHolding[];
  holdingGaps: HoldingGaps;
  trades: StoredTrade[];
  dividends: DividendRecord[];
  accountLabels: AccountLabel[];
  toKrw: ToKrw;
}) {
  const twr = useTwrInputs(props);
  return (
    <>
      <div id="an-twr" className="section-anchor" />
      <TwrCard twr={twr} />
      <div id="an-contribution" className="section-anchor" />
      <ContributionCard twr={twr} />
    </>
  );
}
