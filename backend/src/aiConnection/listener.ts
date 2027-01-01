import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import type { Socket } from 'node:net';
import { handleMcpMessage } from './protocol';

// AI 연결의 HTTP 문 — 앱 API(server.ts)와 다른 서버·다른 포트·다른 토큰이다. 검사 순서가 곧 규칙이다:
// Host → Origin → 경로·메서드 → 토큰 → 요청 수 → 형식·크기. CORS 헤더는 어떤 경우에도 주지 않는다.

export const MCP_PATH = '/mcp';
/** 다리(claudeDesktop.ts)가 토큰을 보내기 전에 상대가 MyStock인지 묻는 곳. */
export const PROOF_PATH = '/proof';
export const NONCE_HEADER = 'x-mystock-nonce';
/** 토큰을 아는 쪽만 만들 수 있는 답. 포트를 함께 넣어, 다른 포트의 진짜 MyStock에 물어 온 답은 맞지 않는다. */
export const proofOf = (token: string, port: number, nonce: string) => createHmac('sha256', token).update(`mystock-proof|${port}|${nonce}`).digest('hex');
/** 아직 토큰을 보이지 않은 연결의 상한 — 넘으면 가장 오래된 것부터 끊는다(새 연결을 막지 않아, 반쯤 연 연결로 사용자를 쫓아낼 수 없다). */
export const MAX_PENDING_SOCKETS = 64;
export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_REQUESTS_PER_MINUTE = 120;
/** 틀린 토큰은 이만큼 뒤부터 429 — 맞는 토큰은 영향을 받지 않는다(다른 프로그램이 사용자의 연결을 막지 못하게). */
export const MAX_BAD_TOKENS_PER_MINUTE = 20;

const sha256 = (s: string) => createHash('sha256').update(s).digest();
/** 길이가 달라도 같은 시간이 걸리게 해시끼리 비교한다. */
const sameToken = (header: string | undefined, token: string) => timingSafeEqual(sha256(header ?? ''), sha256(`Bearer ${token}`));

function perMinute(max: number): () => boolean {
  let start = 0;
  let count = 0;
  return () => {
    const now = Date.now();
    if (now - start >= 60_000 || now < start) {
      start = now;
      count = 0;
    }
    return ++count <= max;
  };
}

function readBody(req: http.IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        req.pause();
        resolve(null);
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export interface ListenerOptions {
  port: number;
  token: string;
  /** 토큰이 맞은 요청이 왔다. `read`면 도구가 데이터를 돌려줬다. */
  onAccess(read: boolean): void;
}

export function createAiListener({ port, token, onAccess }: ListenerOptions): http.Server {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const allowRequest = perMinute(MAX_REQUESTS_PER_MINUTE);
  const allowBadToken = perMinute(MAX_BAD_TOKENS_PER_MINUTE);

  const pending = new Set<Socket>();

  const server = http.createServer({ maxHeaderSize: 8 * 1024, headersTimeout: 5_000, connectionsCheckingInterval: 1_000, requestTimeout: 10_000, keepAliveTimeout: 5_000 }, (req, res) => {
    const send = (status: number, body?: unknown, headers: http.OutgoingHttpHeaders = {}) => {
      if (res.destroyed) return;
      const text = body === undefined ? '' : JSON.stringify(body);
      // 본문을 다 읽지 않고 거절한 연결은 다시 쓰지 않는다
      const close = req.complete ? {} : { Connection: 'close' };
      res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(text ? { 'Content-Type': 'application/json' } : {}), 'Content-Length': Buffer.byteLength(text), ...close, ...headers });
      res.end(text);
    };
    const refuse = (status: number, message: string, headers?: http.OutgoingHttpHeaders) => send(status, { jsonrpc: '2.0', id: null, error: { code: -32600, message } }, headers);

    // DNS 리바인딩: 웹페이지가 자기 도메인을 127.0.0.1로 돌려도 Host는 그 도메인이다. 브라우저는 다른 곳으로 보내는 POST에 늘 Origin을 붙인다 —
    // 이 서버를 쓰는 AI 앱은 브라우저가 아니므로 Origin이 있으면 무엇이든(null 포함) 거절한다.
    if (!hosts.has((req.headers.host ?? '').toLowerCase())) return refuse(403, '허용하지 않는 Host입니다.');
    if (req.headers.origin !== undefined) return refuse(403, '브라우저에서는 연결할 수 없습니다.');
    if (req.url === PROOF_PATH) {
      const nonce = req.headers[NONCE_HEADER];
      if (req.method !== 'GET' || typeof nonce !== 'string' || !/^[0-9a-f]{64}$/.test(nonce)) return refuse(400, '올바르지 않은 요청입니다.');
      req.resume();
      return void req.on('end', () => send(200, { proof: proofOf(token, port, nonce) }));
    }
    if (req.url !== MCP_PATH) return refuse(404, '없는 주소입니다.');
    if (req.method !== 'POST') return refuse(405, 'POST만 받습니다.', { Allow: 'POST' });
    if (!sameToken(req.headers.authorization, token)) {
      return allowBadToken() ? refuse(401, '연결 토큰이 없거나 올바르지 않습니다.', { 'WWW-Authenticate': 'Bearer' }) : refuse(429, '잠시 뒤 다시 시도하세요.', { 'Retry-After': '60' });
    }
    pending.delete(req.socket);
    if (!allowRequest()) return refuse(429, '요청이 너무 많습니다. 잠시 뒤 다시 시도하세요.', { 'Retry-After': '60' });
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) return refuse(415, 'Content-Type은 application/json이어야 합니다.');
    if (Number(req.headers['content-length'] ?? 0) > MAX_BODY_BYTES) return refuse(413, '요청이 너무 큽니다.');

    void (async () => {
      try {
        const raw = await readBody(req);
        if (raw === null) return refuse(413, '요청이 너무 큽니다.');
        const reply = await handleMcpMessage(raw, req.headers);
        // 처리하는 사이에 끄거나 토큰을 바꿨으면 보내지 않는다(연결도 이미 끊겼다)
        if (!server.listening) return void res.destroy();
        onAccess(reply.read === true);
        send(reply.status, reply.body);
      } catch (err) {
        console.error(`[ai-connection] 요청 처리 실패: ${err instanceof Error ? err.name : '알 수 없음'}`);
        if (!res.headersSent) refuse(500, '요청을 처리하지 못했습니다.');
      }
    })();
  });
  server.on('connection', (socket) => {
    pending.add(socket);
    socket.once('close', () => pending.delete(socket));
    if (pending.size > MAX_PENDING_SOCKETS) pending.values().next().value?.destroy();
  });
  return server;
}
