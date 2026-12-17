import { Router } from 'express';
import { resetStore } from '../services/data.service.js';
import { sendSuccess } from '../utils/response.js';

const router = Router();

router.post('/', async (_req, res) => {
  await resetStore();
  return sendSuccess(res, { reset: true });
});

export default router;
