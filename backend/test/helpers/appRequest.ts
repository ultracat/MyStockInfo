import type { AddressInfo } from 'node:net';
import { createApp } from '../../src/server';

export const TOKEN = 'test-token';

export interface Reply {
  status: number;
  /** 본문이 비어 있으면 null(204 등). */
  body: unknown;
}

/** 요청마다 앱을 새로 띄워(127.0.0.1, 임의 포트) 응답 상태와 JSON 본문을 돌려준다. */
export async function request(method: string, path: string, body?: unknown): Promise<Reply> {
  const server = createApp({ apiToken: TOKEN }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { Authorization: `Bearer ${TOKEN}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  } finally {
    server.close();
  }
}
