import { useEffect, useState, type ReactNode } from 'react';
import { PageActivity } from '@frontend/pageActivity';
import { SEGMENT_LABELS, SEGMENT_ORDER, type HoldingsSegment, type MobileTab } from '../view/shell';
import { Holdings } from './Holdings';
import { Trades } from './Trades';
import { Watchlist } from './Watchlist';

// 보유 탭 — 위의 칸으로 보유종목·매매내역·관심종목을 바꾼다(하단 탭을 여섯으로 늘리면 작은 폰에서 좁다). 고른 칸은 셸이 갖는다(뒤로 가기·스크롤 위치).
// 탭처럼 한 번 연 칸은 지우지 않고 숨긴다 — 숨은 칸은 PageActivity가 꺼져 자동 새로고침·끌어서 새로고침을 하지 않는다(바깥 탭의 값과 곱해진다).

type PageProps = { goTo: (tab: MobileTab) => void };

const PAGES: Record<HoldingsSegment, (props: PageProps) => ReactNode> = { holdings: Holdings, trades: Trades, watchlist: Watchlist };

export function HoldingsTab({ goTo, segment, onSegment }: PageProps & { segment: HoldingsSegment; onSegment: (next: HoldingsSegment) => void }) {
  const [visited, setVisited] = useState<HoldingsSegment[]>([segment]);
  useEffect(() => setVisited((v) => (v.includes(segment) ? v : [...v, segment])), [segment]);
  return (
    <>
      <div className="m-segments" role="group" aria-label="보유 탭 화면">
        {SEGMENT_ORDER.map((id) => (
          <button key={id} type="button" className={`m-segment${id === segment ? ' active' : ''}`} aria-pressed={id === segment} onClick={() => onSegment(id)}>
            {SEGMENT_LABELS[id]}
          </button>
        ))}
      </div>
      {visited.map((id) => {
        const Page = PAGES[id];
        return (
          <div key={id} style={id === segment ? undefined : { display: 'none' }}>
            <PageActivity active={id === segment}>
              <Page goTo={goTo} />
            </PageActivity>
          </div>
        );
      })}
    </>
  );
}
