import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MAX_ZOOM, MIN_ZOOM, useZoom } from './useZoom';
import Overview from './pages/Overview';
import { PageActivity } from './pageActivity';
import { useSidebarTip } from './components/SidebarTip';
import { QuickSearch } from './components/QuickSearch';
import { PageErrorBoundary } from './components/PageErrorBoundary';
import { api } from './api';
import RevokedBanner from './components/RevokedBanner';
import { revokedBrokers } from './brokerSession';
import { reconnectRevoked } from './brokerReconnect';
import { isHideAmountsShortcut, toggleHideAmounts, useHideAmounts } from './hideAmounts';
import WelcomeGuide from './components/WelcomeGuide';

// 처음 뜨는 대시보드(Overview)만 바로 싣고 나머지 화면은 처음 열 때 불러온다(2026-11-26 — 한 덩어리 622KB라 빌드가 500KB 경고를
// 냈고, 시작할 때 안 쓰는 화면 코드까지 전부 읽었다). 화면 파일은 dist/assets의 별도 조각(같은 출처 'self'라 CSP와 무관, file://에서도 동작 확인).
const Dashboard = lazy(() => import('./pages/Dashboard'));
const StockReturns = lazy(() => import('./pages/StockReturns'));
const Dividends = lazy(() => import('./pages/Dividends'));
const Trades = lazy(() => import('./pages/Trades'));
const RealizedGains = lazy(() => import('./pages/RealizedGains'));
const Rebalance = lazy(() => import('./pages/Rebalance'));
const Report = lazy(() => import('./pages/Report'));
const Analysis = lazy(() => import('./pages/Analysis'));
const Watchlist = lazy(() => import('./pages/Watchlist'));
const StockLinks = lazy(() => import('./pages/StockLinks'));
const Settings = lazy(() => import('./pages/Settings'));
const About = lazy(() => import('./pages/About'));

// 페이지 id → 컴포넌트. 한 번 연 페이지는 지우지 않고 숨겨 둔다(아래 `visited`, pageActivity.tsx).
const PAGES = {
  overview: Overview,
  dashboard: Dashboard,
  stockReturns: StockReturns,
  dividends: Dividends,
  trades: Trades,
  realizedGains: RealizedGains,
  analysis: Analysis,
  rebalance: Rebalance,
  report: Report,
  watchlist: Watchlist,
  stockLinks: StockLinks,
  settings: Settings,
  about: About,
} as const;

type Page =
  | 'overview'
  | 'dashboard'
  | 'stockReturns'
  | 'dividends'
  | 'trades'
  | 'realizedGains'
  | 'analysis'
  | 'rebalance'
  | 'report'
  | 'watchlist'
  | 'stockLinks'
  | 'settings'
  | 'about';

// 사이드바가 접혔을 때 라벨 대신 보여줄 아이콘 — 외부 아이콘 라이브러리를 새로
// 추가하지 않으려고 최소한의 인라인 SVG로 직접 그린다(Feather 아이콘 스타일).
const ICON_PROPS = {
  viewBox: '0 0 24 24',
  width: 18,
  height: 18,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function SearchIcon() {
  return (
    <svg {...ICON_PROPS}>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  );
}

/** 금액 가리기 토글 — 보이는 중이면 눈, 가리는 중이면 빗금 친 눈. */
function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg {...ICON_PROPS}>
      {off ? (
        <>
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </>
      ) : (
        <>
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

function ActivityIcon() {
  return (
    <svg {...ICON_PROPS}>
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}

function PrinterIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M6 9V3h12v6" />
      <rect x="6" y="14" width="12" height="7" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
    </svg>
  );
}

function TargetIcon() {
  return (
    <svg {...ICON_PROPS}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </svg>
  );
}

function PieIcon() {
  return (
    <svg {...ICON_PROPS}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v9l7.5 4.5" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg {...ICON_PROPS}>
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
    </svg>
  );
}

function TrendingUpIcon() {
  return (
    <svg {...ICON_PROPS}>
      <polyline points="3 17 9 11 13 15 21 7" />
      <polyline points="15 7 21 7 21 13" />
    </svg>
  );
}

function PercentIcon() {
  return (
    <svg {...ICON_PROPS}>
      <line x1="19" y1="5" x2="5" y2="19" />
      <circle cx="6.5" cy="6.5" r="2.5" />
      <circle cx="17.5" cy="17.5" r="2.5" />
    </svg>
  );
}

function RepeatIcon() {
  return (
    <svg {...ICON_PROPS}>
      <polyline points="17 1 21 5 17 9" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <polyline points="7 23 3 19 7 15" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </svg>
  );
}

function SlidersIcon() {
  return (
    <svg {...ICON_PROPS}>
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  );
}

function StarIcon() {
  return (
    <svg {...ICON_PROPS}>
      <polygon points="12 2 15 8.5 22 9.5 17 14.5 18.5 21.5 12 18 5.5 21.5 7 14.5 2 9.5 9 8.5 12 2" />
    </svg>
  );
}

function FileTextIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg {...ICON_PROPS}>
      <circle cx="12" cy="12" r="9" />
      <line x1="12" y1="11" x2="12" y2="16" />
      <line x1="12" y1="7.5" x2="12" y2="7.51" />
    </svg>
  );
}

function ChevronIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg {...ICON_PROPS} width={16} height={16}>
      <polyline points={direction === 'left' ? '15 18 9 12 15 6' : '9 18 15 12 9 6'} />
    </svg>
  );
}

function ZoomInIcon() {
  return (
    <svg {...ICON_PROPS}>
      <line x1="5" y1="12" x2="19" y2="12" />
      <line x1="12" y1="5" x2="12" y2="19" />
    </svg>
  );
}

function ZoomOutIcon() {
  return (
    <svg {...ICON_PROPS}>
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

/**
 * 배율이 100%가 아닐 때만 뜨는 줌 표시기.
 *
 * 100%일 때 숨기는 것이 핵심이다 — 평소엔 화면을 차지하지 않고, 핀치로 배율이
 * 틀어졌을 때는 "지금 몇 %인지"와 "되돌리는 방법"이 항상 눈에 보인다. 단축키
 * (⌘0)만 두면 그걸 모르는 사람은 틀어진 배율에서 빠져나올 방법이 없다.
 *
 * 줌 배율 밖(.app-shell 직속)에 둔다 — 안에 두면 확대할수록 표시기도 같이
 * 커지고, 스크롤에 따라 화면 밖으로 밀려난다.
 */
function ZoomIndicator({
  zoom,
  onZoomIn,
  onZoomOut,
  onReset,
}: {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}) {
  if (zoom === 1) return null;

  return (
    <div className="zoom-indicator" role="group" aria-label="화면 배율">
      <button
        className="zoom-indicator-btn"
        onClick={onZoomOut}
        disabled={zoom <= MIN_ZOOM}
        title="축소 (⌘-)"
        aria-label="축소"
      >
        <ZoomOutIcon />
      </button>
      <span className="zoom-indicator-value" aria-live="polite">
        {Math.round(zoom * 100)}%
      </span>
      <button
        className="zoom-indicator-btn"
        onClick={onZoomIn}
        disabled={zoom >= MAX_ZOOM}
        title="확대 (⌘+)"
        aria-label="확대"
      >
        <ZoomInIcon />
      </button>
      <button className="zoom-indicator-reset" onClick={onReset} title="원래 크기로 (⌘0)">
        100%
      </button>
    </div>
  );
}

/**
 * 한 번 연 화면 하나 — memo라서 App의 상태(검색 창 열림, 줌 sizer 높이 등)가 바뀌어도 숨겨 둔 화면까지 다시 그리지 않는다
 * (2026-11-17 UI 점검: 카드를 펼칠 때마다 높이가 바뀌어 열어 둔 화면 전부가 다시 렌더됐다). 바뀌는 건 `active`뿐.
 */
const PageSlot = memo(function PageSlot({ id, active }: { id: Page; active: boolean; /** 금액 가리기 — 바뀌면 숨겨 둔 화면도 다시 그린다(값은 포맷터가 읽는다) */ hidingAmounts: boolean }) {
  const PageComponent = PAGES[id];
  return (
    <div style={active ? undefined : { display: 'none' }}>
      <PageActivity active={active}>
        <PageErrorBoundary page={id}>
          {/* 처음 열 때 화면 조각을 받는 동안 — 조각을 못 받으면(손상된 설치 등) 위 오류 경계가 "다시 불러오기"를 띄운다. */}
          <Suspense fallback={<p>불러오는 중...</p>}>
            <PageComponent />
          </Suspense>
        </PageErrorBoundary>
      </PageActivity>
    </div>
  );
});

const NAV_ITEMS: { id: Page; label: string; icon: () => React.ReactElement }[] = [
  { id: 'overview', label: '대시보드', icon: PieIcon },
  { id: 'dashboard', label: '보유 종목', icon: GridIcon },
  { id: 'stockReturns', label: '종목별 수익', icon: TrendingUpIcon },
  { id: 'dividends', label: '배당금', icon: PercentIcon },
  { id: 'trades', label: '매매내역', icon: RepeatIcon },
  { id: 'realizedGains', label: '실현손익', icon: FileTextIcon },
  { id: 'analysis', label: '분석', icon: ActivityIcon },
  { id: 'rebalance', label: '리밸런싱', icon: TargetIcon },
  { id: 'report', label: '보고서', icon: PrinterIcon },
  { id: 'watchlist', label: '관심종목', icon: StarIcon },
  { id: 'stockLinks', label: '종목 링크', icon: LinkIcon },
  { id: 'settings', label: '설정', icon: SlidersIcon },
  { id: 'about', label: '정보', icon: InfoIcon },
];

export default function App() {
  const [page, setPage] = useState<Page>('overview');
  const [collapsed, setCollapsed] = useState(false);
  const { zoom, zoomIn, zoomOut, resetZoom } = useZoom();

  // CSS `transform`은 **레이아웃 공간을 차지하지 않는다** — `scale(2)`를 걸어도
  // 부모가 보기엔 여전히 원래 크기라서 스크롤이 생기지 않고, 넘친 부분에 영원히
  // 닿을 수 없다. 그래서 `.zoom-sizer`가 "확대된 크기"를 대신 차지한다.
  //
  // 가로는 CSS calc만으로 되지만(뷰포트 폭에서 바로 나온다) 세로는 안 된다 —
  // 이 앱의 `.main`은 뷰포트 높이에 맞춰진 작업영역이 아니라 **내용만큼 늘어나는
  // 문서**라서, 확대 후 높이를 알려면 지금 내용이 몇 px인지 실제로 재야 한다.
  const mainRef = useRef<HTMLElement | null>(null);
  const [mainHeight, setMainHeight] = useState(0);

  useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    // offsetHeight는 `transform`에 영향받지 않는 **레이아웃 높이**라 배율로 나눌
    // 필요가 없다(getBoundingClientRect()는 반대로 배율이 곱해진 값을 준다).
    const measure = () => setMainHeight(el.offsetHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  // 한 번 연 페이지는 지우지 않고 숨겨 둔다 — 돌아오면 이전 데이터·필터가 그대로 바로 보이고, 페이지가 뒤에서 갱신한다
  // (pageActivity.tsx). 예전엔 메뉴를 옮길 때마다 페이지를 새로 만들어 매번 "불러오는 중"부터 다시 시작했다.
  const [visited, setVisited] = useState<Page[]>(['overview']);
  // 새 버전 알림(백엔드 updateCheck.ts) — 켜 두면 시작할 때 한 번, 그 뒤 6시간마다 확인해 사이드바 아래에 링크를 띄운다.
  // 정보 화면에서 끌 수 있다. 링크는 target=_blank라 시스템 브라우저로 열린다(electron main.ts의 setWindowOpenHandler).
  const [update, setUpdate] = useState<{ latest: string; url: string } | null>(null);
  useEffect(() => {
    const check = () =>
      api
        .getUpdateStatus()
        .then((s) => setUpdate(s.newer && s.latest && s.url ? { latest: s.latest, url: s.url } : null))
        .catch(() => {});
    void check();
    const t = setInterval(() => void check(), 6 * 60 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  // 스크롤은 `.zoom-viewport` 하나가 맡아서 페이지끼리 공유된다 — 떠날 때 위치를 적어 두고 돌아오면 되돌린다
  // (처음 여는 페이지는 맨 위). 숨긴 페이지가 빠지면서 높이가 바뀌므로 sizer 높이가 다시 재진 뒤(두 프레임 뒤)에 맞춘다.
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const scrollByPage = useRef<Partial<Record<Page, number>>>({});
  // 빠른 종목 검색(⌘K / Ctrl+K) — 어느 화면에서든. 입력칸에 글자를 치는 중이어도 연다(⌘·Ctrl 조합이라 겹치지 않음).
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  // 금액 가리기(⌘⇧H / Ctrl+Shift+H, 사이드바 눈 아이콘) — 포맷터가 가린다(format.ts). 화면을 다시 만들지 않고 **다시 그리기만** 한다
  // (다시 만들면 화면마다 증권사를 다시 조회한다 — 토스는 토큰이 하나이고 호출 한도가 있다). 받아 둔 데이터로 글자만 새로 만든다:
  // 여기서 다시 그리면 아래로 내려가고(PageSlot은 memo라 값을 prop으로 넘긴다), 글자를 넣어 두는 곳은 useMemo 대신 useAmountMemo를 쓴다(hideAmounts.ts, 테스트가 검사).
  const hidingAmounts = useHideAmounts();
  const toggleAmounts = useCallback(() => {
    toggleHideAmounts();
  }, []);
  // OS 알림은 백엔드(메인 프로세스)가 띄운다 — 시작할 때와 켜고 끌 때마다 상태를 알려, 가리는 동안 알림에서도 금액을 뺀다(alerts.ts).
  // 백엔드가 파일에 적어 두므로 창을 닫은 뒤(트레이 상주)에도 마지막 상태를 따른다. 로컬 설정 쓰기일 뿐 증권사 호출은 없다. 실패하면 이전 상태 그대로.
  useEffect(() => {
    api.updateDesktopSettings({ hideAmounts: hidingAmounts }).catch(() => {});
  }, [hidingAmounts]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isHideAmountsShortcut(e)) {
        e.preventDefault();
        toggleAmounts();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleAmounts]);

  // "다른 기기에서 사용 중"으로 끊긴 증권사가 있으면 창이 포커스를 받을 때 다시 연결한다(배너 버튼과 함께 두 경로뿐 —
  // 저절로 주기적으로 부르면 다른 기기와 서로 밀어낸다). 밀려난 동안의 1분 자동 새로고침은 백엔드가 증권사에 닿지 않고 바로 409를 준다.
  useEffect(() => {
    const onFocus = () => {
      if (revokedBrokers().length > 0) void reconnectRevoked();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  // 첫 실행 안내(components/WelcomeGuide.tsx) — 키도 기록도 없으면 빈 대시보드 대신 보여 준다. 보여 줄지는 백엔드가 정한다
  // (desktopSettings.ts — 닫았거나 키·기록이 한 번이라도 생기면 다시 안 뜬다). 떠 있는 동안 대시보드로 돌아올 때마다 다시 물어,
  // 설정에서 키를 넣고 오면 사라진다. 확인에 실패하면 띄우지 않는다(평소 화면 그대로).
  const [welcome, setWelcome] = useState(false);
  // 더 물을 필요가 없다(안 보여도 된다는 답을 받았거나 닫았다). 상태가 아니라 ref — 답이 왔다고 효과를 다시 돌릴 일이 없다.
  const welcomeDone = useRef(false);
  useEffect(() => {
    if (page !== 'overview' || welcomeDone.current) return;
    let stale = false;
    api
      .getWelcomeStatus()
      .then((s) => {
        if (!s.show) welcomeDone.current = true;
        if (!stale) setWelcome(s.show);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [page]);
  const dismissWelcome = useCallback(() => {
    welcomeDone.current = true;
    setWelcome(false);
    void api.dismissWelcome().catch(() => {});
  }, []);
  const showWelcome = welcome && page === 'overview';

  function goTo(next: Page) {
    if (next === page) return;
    scrollByPage.current[page] = viewportRef.current?.scrollTop ?? 0;
    setVisited((v) => (v.includes(next) ? v : [...v, next]));
    setPage(next);
  }
  useEffect(() => {
    const top = scrollByPage.current[page] ?? 0;
    viewportRef.current?.scrollTo(0, top);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => viewportRef.current?.scrollTo(0, top));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [page]);

  const sidebarTip = useSidebarTip(collapsed);

  return (
    <div className="app-shell" style={{ '--z': zoom } as React.CSSProperties}>
      <QuickSearch open={searchOpen} onClose={closeSearch} onNavigate={goTo} />
      {sidebarTip.tip}
      <nav className={`sidebar${collapsed ? ' collapsed' : ''}`} {...sidebarTip.navProps}>
        <div className="sidebar-header">
          {!collapsed && <h1>MyStock</h1>}
          <button
            className="sidebar-toggle"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? '메뉴 펼치기' : '메뉴 접기'}
            data-tip="메뉴 펼치기"
          >
            <ChevronIcon direction={collapsed ? 'right' : 'left'} />
          </button>
        </div>
        <button className="nav-item" onClick={() => setSearchOpen(true)} aria-label="종목 검색" data-tip="종목 검색 (⌘K)">
          <SearchIcon />
          {!collapsed && <span>종목 검색 <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>⌘K</span></span>}
        </button>
        <button
          className={`nav-item${hidingAmounts ? ' amounts-hidden' : ''}`}
          onClick={toggleAmounts}
          aria-pressed={hidingAmounts}
          aria-label="금액 가리기"
          data-tip={`금액 ${hidingAmounts ? '보이기' : '가리기'} (⌘⇧H)`}
        >
          <EyeIcon off={hidingAmounts} />
          {!collapsed && <span>{hidingAmounts ? '금액 가리는 중' : '금액 가리기'} <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>⌘⇧H</span></span>}
        </button>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`nav-item ${page === item.id ? 'active' : ''}`}
              onClick={() => goTo(item.id)}
              aria-label={item.label}
              aria-current={page === item.id ? 'page' : undefined}
              data-tip={item.label}
            >
              <Icon />
              {!collapsed && <span>{item.label}</span>}
            </button>
          );
        })}
        {update && (
          <a className="nav-item update-link" href={update.url} target="_blank" rel="noreferrer" aria-label={`새 버전 v${update.latest} 받기`} data-tip={`새 버전 v${update.latest} 받기`}>
            {collapsed ? '⬆' : `⬆ 새 버전 v${update.latest} 받기`}
          </a>
        )}
      </nav>
      {/* 래퍼 3겹: viewport(스크롤) → sizer(확대된 크기를 레이아웃에 알림) →
          main(뷰포트 크기로 배치된 뒤 scale). 상세는 frontend/notes/화면-줌.md의 "화면 줌" 절. */}
      <div className="zoom-viewport" ref={viewportRef}>
        <div
          className="zoom-sizer"
          style={{ height: mainHeight > 0 ? mainHeight * zoom : undefined }}
        >
          <main className="main" ref={mainRef}>
            <RevokedBanner />
            {showWelcome && (
              <WelcomeGuide onOpenSettings={() => goTo('settings')} onOpenHoldings={() => goTo('dashboard')} onDismiss={dismissWelcome} />
            )}
            {visited.map((id) => (
              <PageSlot key={id} id={id} active={id === page && !(showWelcome && id === 'overview')} hidingAmounts={hidingAmounts} />
            ))}
          </main>
        </div>
      </div>
      <ZoomIndicator zoom={zoom} onZoomIn={zoomIn} onZoomOut={zoomOut} onReset={resetZoom} />
    </div>
  );
}
