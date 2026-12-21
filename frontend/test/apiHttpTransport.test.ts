import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/api';

// 데스크톱 기본 전송(HTTP) — URL·헤더·본문·204·오류 문구가 전송 이음매 전과 같은지. 파일이 따로라(node --test는 파일마다 프로세스)
// setTransport로 바뀌지 않은 기본 전송을 본다. ⚠ 연결 정보는 토큰 든 해시를 처음 읽을 때 기억되므로 테스트 순서에 기댄다.

interface Call {
  url: string;
  init: RequestInit;
}
const calls: Call[] = [];
let reply: () => Response = () => Response.json([]);

const g = globalThis as unknown as { window: { location: { hash: string } }; fetch: typeof fetch };
g.window = { location: { hash: '' } };
g.fetch = (async (url: string, init: RequestInit) => {
  calls.push({ url, init });
  return reply();
}) as typeof fetch;

beforeEach(() => {
  calls.length = 0;
  reply = () => Response.json([]);
});

test('해시에 토큰이 없으면 기본 포트 4317, 빈 Bearer — 기억하지 않는다', async () => {
  await api.listBrokers();
  assert.equal(calls[0].url, 'http://127.0.0.1:4317/api/accounts');
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer ');
});

test('GET: http://127.0.0.1:<포트>/api<경로>, Bearer 토큰, Content-Type JSON, 본문 없음', async () => {
  g.window.location.hash = '#token=FAKE-TOKEN&port=4321';
  await api.listBrokers();
  assert.equal(calls[0].url, 'http://127.0.0.1:4321/api/accounts');
  assert.equal(calls[0].init.method, 'GET');
  assert.deepEqual(calls[0].init.headers, { 'Content-Type': 'application/json', Authorization: 'Bearer FAKE-TOKEN' });
  assert.equal('body' in calls[0].init, false);
});

test('처음 읽은 연결 정보를 기억한다 — 해시가 바뀌어도 같은 포트·토큰', async () => {
  g.window.location.hash = '#section-2';
  await api.listBrokers();
  assert.equal(calls[0].url, 'http://127.0.0.1:4321/api/accounts');
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer FAKE-TOKEN');
});

test('POST 본문은 JSON 문자열로', async () => {
  reply = () => Response.json({ ok: true });
  await api.capturePortfolioSnapshot({ date: '2026-01-01' } as never);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.body, JSON.stringify({ date: '2026-01-01' }));
});

test('204면 undefined', async () => {
  reply = () => new Response(null, { status: 204 });
  assert.equal(await api.listBrokers(), undefined);
});

test('오류 본문의 error 문구를 쓰고, JSON이 아닌 오류 본문은 "요청 실패: <상태>"', async () => {
  reply = () => Response.json({ error: '키가 없습니다' }, { status: 400 });
  await assert.rejects(api.listBrokers(), { message: '키가 없습니다' });
  reply = () => new Response('<html>bad gateway</html>', { status: 502 });
  await assert.rejects(api.listBrokers(), { message: '요청 실패: 502' });
});
