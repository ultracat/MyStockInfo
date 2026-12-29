import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import RevokedBanner from '@frontend/components/RevokedBanner';
import { reconnectRevoked } from '@frontend/brokerReconnect';
import { revokedBrokers } from '@frontend/brokerSession';
import { toggleHideAmounts, useHideAmounts } from '@frontend/hideAmounts';
import { PageActivity } from '@frontend/pageActivity';
import { DemoBanner } from './demo/DemoBanner';
import { DemoSettings } from './demo/DemoSettings';
import { isDemoRun } from './demo/demoSession';
import { Dividends } from './pages/Dividends';
import { HoldingsTab } from './pages/HoldingsTab';
import { Overview } from './pages/Overview';
import { Settings } from './pages/Settings';
import { sheetsSync } from './sheets/useSheetsSync';
import { StoreRecoveryNotice } from './StoreRecoveryNotice';
import { appLock } from './useAppLock';
import { minimizeApp, useBackButton } from './useBackButton';
import {
  backAction,
  centerScrollDelta,
  isTextEntry,
  keyboardInset,
  keyboardOpen,
  scrollKey,
  TAB_LABELS,
  TAB_ORDER,
  type HoldingsSegment,
  type MobileTab,
} from './view/shell';

// 앱 셸 — 위에 "다른 기기에서 사용 중" 배너(데스크톱 RevokedBanner 그대로), 가운데 화면, 아래 탭 4개(매매내역·관심종목은 보유 탭 안의 칸 — pages/HoldingsTab.tsx). 라우터 없이 상태로 전환한다.
// 데스크톱 App.tsx처럼 한 번 연 화면은 지우지 않고 숨겨 두고(PageActivity로 보이는 화면만 활성 — 숨은 화면은 폴링을 멈추고
// 다시 보일 때 useResumeRefresh가 갱신), 스크롤 위치는 화면마다 적어 두었다가 돌아오면 되돌린다.
//
// 앱이 다시 앞으로 오면(Capacitor `resume` → 앱 잠금 `onResumed`) 데스크톱 창 focus와 같은 일을 한다: 밀려난 증권사가 있으면 reconnectRevoked() —
// 성공하면 brokerSession의 reconnected 신호로 보이는 화면이 다시 받고, 숨은 화면은 markDataChanged로 다음에 보일 때 받는다.
// 보이는 화면의 간격 갱신은 WebView의 visibilitychange → PageActivity → useResumeRefresh가 따로 한다(여기서 할 일 없음).

/** 시작·재개 자동 읽기. */
function autoSyncSheets(): void {
  void sheetsSync().syncAuto(); // 시트 ID가 있고 5분이 지났을 때만, 권한 창 없이(sheets/sheetsSync.ts)
}

/** 화면은 다른 탭으로 옮길 수 있다(예: 키가 없을 때 보유 화면의 "설정으로" 버튼). 쓰지 않는 화면은 props를 받지 않아도 된다. */
type PageProps = { goTo: (tab: MobileTab) => void };

const PAGES: Record<Exclude<MobileTab, 'settings' | 'holdings'>, (props: PageProps) => ReactNode> = {
  overview: Overview,
  dividends: Dividends,
};

function TabSlot({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div style={active ? undefined : { display: 'none' }}>
      <PageActivity active={active}>{children}</PageActivity>
    </div>
  );
}

export function Shell({ initialTab }: { initialTab: MobileTab }) {
  const [tab, setTab] = useState<MobileTab>(initialTab);
  const [visited, setVisited] = useState<MobileTab[]>([initialTab]);
  // 보유 탭에서 보는 칸 — 탭을 옮겼다 돌아와도 그대로다.
  const [segment, setSegment] = useState<HoldingsSegment>('holdings');
  const [settingsFormOpen, setSettingsFormOpen] = useState(false);
  const [closeFormSignal, setCloseFormSignal] = useState(0);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const scrollByTab = useRef<Record<string, number>>({});

  // 최신 상태를 탭 전환·뒤로 가기 리스너가 읽게(리스너는 한 번만 등록한다).
  const stateRef = useRef({ tab, segment, settingsFormOpen });
  stateRef.current = { tab, segment, settingsFormOpen };

  const saveScroll = useCallback(() => {
    const { tab: t, segment: s } = stateRef.current;
    scrollByTab.current[scrollKey(t, s)] = contentRef.current?.scrollTop ?? 0;
  }, []);

  const showSegment = useCallback(
    (next: HoldingsSegment) => {
      if (stateRef.current.segment === next) return;
      saveScroll();
      setSegment(next);
    },
    [saveScroll],
  );

  const goTo = useCallback((next: MobileTab) => {
    if (stateRef.current.tab === next) return;
    saveScroll();
    setVisited((v) => (v.includes(next) ? v : [...v, next]));
    setTab(next);
  }, [saveScroll]);

  /** 화면 안 버튼(대시보드의 상위 종목 등)으로 옮길 때 — 보유 탭은 늘 보유종목 칸으로 연다. */
  const goToFromPage = useCallback(
    (next: MobileTab) => {
      goTo(next);
      if (next === 'holdings') setSegment('holdings');
    },
    [goTo],
  );

  const viewKey = scrollKey(tab, segment);
  useEffect(() => {
    contentRef.current?.scrollTo(0, scrollByTab.current[viewKey] ?? 0);
  }, [viewKey]);

  useBackButton(() => {
    const { tab: current, segment: currentSegment, settingsFormOpen: formOpen } = stateRef.current;
    switch (backAction(current, formOpen, currentSegment)) {
      case 'closeForm':
        setCloseFormSignal((n) => n + 1);
        break;
      case 'toHoldingsList':
        showSegment('holdings');
        break;
      case 'toOverview':
        goTo('overview');
        break;
      case 'minimize':
        minimizeApp();
        break;
    }
  });

  // 다른 기기에 밀려난 증권사 다시 연결 — 배너 버튼과 이 경로뿐(저절로 주기적으로 부르면 다른 기기와 서로 밀어낸다). 데스크톱 App.tsx focus와 같다.
  // Capacitor `resume`을 직접 듣지 않고 앱 잠금을 거친다(appLock.ts onResumed) — 잠긴 채 돌아왔으면 부르지 않는다(잠긴 동안 증권사 호출 없음).
  useEffect(
    () =>
      appLock().onResumed(() => {
        if (revokedBrokers().length > 0) void reconnectRevoked();
        autoSyncSheets();
      }),
    [],
  );

  // 앱 시작 때 시트 한 번(권한 창 없이) — 재개는 위 resume 리스너.
  useEffect(autoSyncSheets, []);

  // 금액 가리기(위 막대의 눈 아이콘) — 포맷터가 가린다(@frontend/format). 화면을 다시 만들지 않고 다시 그리기만 한다(다시 만들면 증권사를
  // 다시 조회한다 — 토스는 토큰이 하나이고 호출 한도가 있다). 셸이 다시 그리면 탭도 다시 그려지고, view 모델 글자를 useMemo에 넣어 둔 화면은
  // useMemo 대신 useAmountMemo를 쓴다(frontend/test/hideAmounts.test.ts가 검사).
  const hidingAmounts = useHideAmounts();
  const toggleAmounts = useCallback(() => {
    toggleHideAmounts();
  }, []);

  const resized = useKeyboardOpen();
  const editing = useIosTextEntry(contentRef);
  const kbOpen = resized || editing;

  return (
    <div className={`m-shell${kbOpen ? ' keyboard-open' : ''}`}>
      <DemoBanner />
      <header className="m-topbar">
        <span className="m-topbar-title">MyStock</span>
        <button
          type="button"
          className={`m-eye${hidingAmounts ? ' active' : ''}`}
          onClick={toggleAmounts}
          aria-pressed={hidingAmounts}
          aria-label="금액 가리기"
        >
          <EyeIcon off={hidingAmounts} />
          <span>{hidingAmounts ? '가리는 중' : '금액 가리기'}</span>
        </button>
      </header>
      <div className="m-content" ref={contentRef}>
        <RevokedBanner />
        <StoreRecoveryNotice />
        {visited.map((id) => (
          <TabSlot key={id} active={id === tab}>
            {id === 'settings' && isDemoRun() ? (
              <DemoSettings />
            ) : id === 'settings' ? (
              <Settings onFormOpenChange={setSettingsFormOpen} closeFormSignal={closeFormSignal} />
            ) : id === 'holdings' ? (
              <HoldingsTab goTo={goToFromPage} segment={segment} onSegment={showSegment} />
            ) : (
              <TabPage id={id} goTo={goToFromPage} />
            )}
          </TabSlot>
        ))}
      </div>
      <nav className="m-tabbar" aria-label="화면">
        {TAB_ORDER.map((id) => (
          <button
            key={id}
            type="button"
            className={`m-tab${id === tab ? ' active' : ''}`}
            aria-current={id === tab ? 'page' : undefined}
            onClick={() => goTo(id)}
          >
            {TAB_LABELS[id]}
          </button>
        ))}
      </nav>
    </div>
  );
}

/** 금액 가리기 토글 — 보이는 중이면 눈, 가리는 중이면 빗금 친 눈(데스크톱 App.tsx와 같은 그림). */
function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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

function TabPage({ id, goTo }: { id: keyof typeof PAGES } & PageProps) {
  const Page = PAGES[id];
  return <Page goTo={goTo} />;
}

/** 소프트 키보드가 열렸는지(창 높이로 판단, `view/shell.ts` keyboardOpen). 폭이 바뀌면(화면 회전) 기준 높이를 다시 잡는다. */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let width = window.innerWidth;
    let baseline = window.innerHeight;
    const onResize = () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        baseline = window.innerHeight;
      } else {
        baseline = Math.max(baseline, window.innerHeight);
      }
      const next = keyboardOpen(window.innerHeight, baseline);
      setOpen(next);
      // 키보드가 열리면 지금 입력칸을 가운데로 — 브라우저는 입력칸만 겨우 보이게 두어 바로 아래 저장 버튼이 키보드에 가렸다(2026-12-22 실기기).
      const el = document.activeElement;
      if (next && el instanceof HTMLElement && el.matches('input, textarea, select')) el.scrollIntoView({ block: 'center' });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return open;
}

/**
 * iOS: 글자를 입력하는 동안 참(하단 탭을 숨긴다). WKWebView는 키보드가 떠도 창이 줄지 않으므로(위 훅은 반응하지 않는다)
 * 가려진 만큼 화면 영역에 아래 여백을 주고 입력칸을 보이는 영역 가운데로 옮긴다. Android에서는 아무것도 하지 않는다.
 */
function useIosTextEntry(contentRef: { current: HTMLDivElement | null }): boolean {
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const content = contentRef.current;
    const viewport = window.visualViewport;
    if (Capacitor.getPlatform() !== 'ios' || !content || !viewport) return;
    let timer: number | undefined;
    let active = false;
    const field = (): HTMLElement | null => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement) return isTextEntry(el.tagName, el.type, el.disabled || el.readOnly) ? el : null;
      if (el instanceof HTMLTextAreaElement) return isTextEntry(el.tagName, '', el.disabled || el.readOnly) ? el : null;
      return null;
    };
    const update = () => {
      const el = field();
      active = el !== null;
      setEditing(active);
      const inset = el ? keyboardInset(document.documentElement.clientHeight, viewport.height) : 0;
      content.style.paddingBottom = inset > 0 ? `calc(${inset}px + 1.5rem)` : '';
      if (!el) return;
      // 탭 숨김이 배치에 반영된 뒤에 옮긴다.
      requestAnimationFrame(() => {
        const box = content.getBoundingClientRect();
        const bottom = Math.min(box.bottom, viewport.offsetTop + viewport.height);
        content.scrollTop += centerScrollDelta(el.getBoundingClientRect(), { top: Math.max(box.top, viewport.offsetTop), bottom });
      });
    };
    // 칸에서 칸으로 옮길 때 깜박이지 않게, 그리고 버튼을 누르는 중에 배치가 바뀌지 않게 조금 뒤에 본다.
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, 100);
    };
    // WebKit은 포커스된 입력칸이 지워질 때(폼 닫힘) focusout을 보내지 않는다.
    const observer = new MutationObserver(() => {
      if (active && !field()) later();
    });
    observer.observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    document.addEventListener('focusin', later);
    document.addEventListener('focusout', later);
    viewport.addEventListener('resize', later);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener('focusin', later);
      document.removeEventListener('focusout', later);
      viewport.removeEventListener('resize', later);
      content.style.paddingBottom = '';
    };
  }, [contentRef]);
  return editing;
}
