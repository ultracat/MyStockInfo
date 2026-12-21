import { Router } from 'express';
import { PlannerValidationError, updatePlanner } from '../db/planner';

// 계획·목표 값(월 배당 목표, ISA·연금 설정과 한도, 목표 비중, 알림 설정·관심종목 목표가) — db/planner.ts.
export const plannerRouter = Router();

// GET /는 코어(core/routes/stores.ts)로 옮겼다 — server.ts가 이 라우터보다 먼저 꽂는다.

plannerRouter.put('/', (req, res) => {
  try {
    res.json(updatePlanner((req.body ?? {}) as Record<string, unknown>));
  } catch (err) {
    if (err instanceof PlannerValidationError) return res.status(400).json({ error: err.message });
    throw err;
  }
});
