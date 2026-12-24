import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoSession, DEMO_FLAG_KEY, ONBOARDING_SEEN_KEY, type FlagStorage } from '../src/demo/demoSession';
import { shouldShowOnboarding, type OnboardingInput } from '../src/view/onboarding';

// 예시 모드 표시·"안내를 봤다" 표시와 첫 실행 안내를 띄우는 조건.

function memory(): FlagStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
}

const broken: FlagStorage = {
  getItem: () => {
    throw new Error('storage blocked');
  },
  setItem: () => {
    throw new Error('storage blocked');
  },
  removeItem: () => {
    throw new Error('storage blocked');
  },
};

test('예시 시작 — 안내를 본 것으로 적고 표시를 켠 뒤 다시 불러온다. 끝내면 표시만 지우고 다시 불러온다(안내 표시는 남는다)', () => {
  const session = memory();
  const local = memory();
  let reloads = 0;
  const demo = createDemoSession({ session: () => session, local: () => local, reload: () => void reloads++ });

  assert.equal(demo.isDemo(), false);
  assert.equal(demo.onboardingSeen(), false);

  assert.equal(demo.enter(), true);
  assert.equal(reloads, 1);
  assert.equal(demo.isDemo(), true);
  assert.equal(demo.onboardingSeen(), true);

  demo.exit();
  assert.equal(reloads, 2);
  assert.equal(demo.isDemo(), false);
  // 예시가 끝난 뒤 남는 것은 "안내를 봤다" 하나뿐
  assert.deepEqual([...session.items.keys()], []);
  assert.deepEqual([...local.items.entries()], [[ONBOARDING_SEEN_KEY, '1']]);
});

test('[시작하기]는 안내 표시만 적는다(예시 표시·다시 불러오기 없음)', () => {
  const session = memory();
  const local = memory();
  let reloads = 0;
  const demo = createDemoSession({ session: () => session, local: () => local, reload: () => void reloads++ });
  demo.markOnboardingSeen();
  assert.equal(demo.onboardingSeen(), true);
  assert.equal(demo.isDemo(), false);
  assert.equal(reloads, 0);
  assert.equal(session.items.has(DEMO_FLAG_KEY), false);
});

test('저장소 접근이 막혀 있으면 예시는 켜지지 않고(다시 불러오지 않음) 안내는 "안 봤다"로 본다 — 던지지 않는다', () => {
  let reloads = 0;
  const demo = createDemoSession({ session: () => broken, local: () => broken, reload: () => void reloads++ });
  assert.equal(demo.isDemo(), false);
  assert.equal(demo.onboardingSeen(), false);
  assert.doesNotThrow(() => demo.markOnboardingSeen());
  assert.equal(demo.enter(), false);
  assert.equal(reloads, 0);
  assert.doesNotThrow(() => demo.clear());
});

test('clear()는 표시만 지운다(다시 불러오지 않음)', () => {
  const session = memory();
  let reloads = 0;
  const demo = createDemoSession({ session: () => session, local: memory, reload: () => void reloads++ });
  demo.enter();
  demo.clear();
  assert.equal(demo.isDemo(), false);
  assert.equal(reloads, 1); // enter의 한 번뿐
});

test('예시 표시를 못 켜면 "안내를 봤다"도 적지 않는다 — 다음 실행에 안내가 다시 나온다', () => {
  const local = memory();
  let reloads = 0;
  const demo = createDemoSession({ session: () => broken, local: () => local, reload: () => void reloads++ });
  assert.equal(demo.enter(), false);
  assert.equal(demo.onboardingSeen(), false);
  assert.deepEqual([...local.items.keys()], []);
  assert.equal(reloads, 0);
});

const FRESH: OnboardingInput = { statusKnown: true, configured: 0, shownBrokers: 0, records: 0, sheetConnected: false, seen: false, demo: false };

test('첫 실행 안내 — 키·가져온 데이터·연결한 시트가 없고 본 적이 없을 때만', () => {
  assert.equal(shouldShowOnboarding(FRESH), true);
  assert.equal(shouldShowOnboarding({ ...FRESH, configured: 1 }), false);
  assert.equal(shouldShowOnboarding({ ...FRESH, shownBrokers: 1 }), false);
  assert.equal(shouldShowOnboarding({ ...FRESH, records: 3 }), false);
  assert.equal(shouldShowOnboarding({ ...FRESH, sheetConnected: true }), false);
  assert.equal(shouldShowOnboarding({ ...FRESH, seen: true }), false);
  assert.equal(shouldShowOnboarding({ ...FRESH, demo: true }), false);
});

test('키 상태를 못 읽었으면(모름) 안내를 띄우지 않는다 — 키가 있는 사용자에게 첫 실행 안내가 뜨면 안 된다', () => {
  assert.equal(shouldShowOnboarding({ ...FRESH, statusKnown: false }), false);
});
