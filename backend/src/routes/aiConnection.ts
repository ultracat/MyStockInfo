import { Router } from 'express';
import { aiConnectionStatus, regenerateAiToken, updateAiConnection } from '../aiConnection';
import { createClaudeDesktopBundle } from '../aiConnection/claudeDesktop';
import { isAllowedPort, readAiToken } from '../aiConnection/settings';
import { SecureStorageUnavailableError } from '../secureStorage';
import { asyncRoute } from './asyncRoute';

/**
 * 설정 화면의 "AI 연결" 카드 — 앱의 API(앱 토큰 필요)로만 켜고 끈다. AI가 붙는 문은 따로다(aiConnection/listener.ts).
 * 토큰은 `POST /token/reveal`만 돌려준다 — 상태 조회에는 없다. 데스크톱 전용(코어 라우트 아님).
 */
export const aiConnectionRouter = Router();

aiConnectionRouter.get('/', (_req, res) => {
  res.json(aiConnectionStatus());
});

aiConnectionRouter.put('/', asyncRoute(async (req, res) => {
  const { enabled, weightsOnly, port } = (req.body ?? {}) as Record<string, unknown>;
  if (enabled !== undefined && typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled는 true/false여야 합니다.' });
  if (weightsOnly !== undefined && typeof weightsOnly !== 'boolean') return res.status(400).json({ error: 'weightsOnly는 true/false여야 합니다.' });
  if (port !== undefined && !isAllowedPort(port)) return res.status(400).json({ error: '포트는 1024~65535 사이의 숫자여야 합니다. 4317~4336과 5173은 MyStock이 쓰므로 고를 수 없습니다.' });
  try {
    await updateAiConnection({ ...(enabled === undefined ? {} : { enabled }), ...(weightsOnly === undefined ? {} : { weightsOnly }), ...(port === undefined ? {} : { port }) });
  } catch (err) {
    if (err instanceof SecureStorageUnavailableError) return res.status(409).json({ error: err.message });
    throw err;
  }
  res.json(aiConnectionStatus());
}));

aiConnectionRouter.post('/token/reveal', asyncRoute(async (_req, res) => {
  const token = await readAiToken();
  if (!token) return res.status(404).json({ error: '저장된 연결 토큰이 없습니다. AI 연결을 켜거나 토큰을 다시 만드세요.' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ token });
}));

aiConnectionRouter.post('/token/regenerate', asyncRoute(async (_req, res) => {
  try {
    await regenerateAiToken();
  } catch (err) {
    if (err instanceof SecureStorageUnavailableError) return res.status(409).json({ error: err.message });
    throw err;
  }
  res.json(aiConnectionStatus());
}));

aiConnectionRouter.get('/claude-desktop', (_req, res) => {
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="mystock.mcpb"');
  res.send(createClaudeDesktopBundle());
});
