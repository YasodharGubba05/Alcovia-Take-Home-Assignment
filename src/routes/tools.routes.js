import { Router } from 'express';
import { requestEnvelopeSchema } from '../schemas/request.schemas.js';
import { authenticateCaller } from '../services/authorization.service.js';
import { ensureInitialized } from '../services/data.service.js';
import { getToolDefinitions, TOOL_REGISTRY } from '../tools/index.js';
import { AppError, ERROR_CODES } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

const router = Router();

function formatZodIssues(error) {
  return error.issues
    .map((issue) => {
      const field = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      return `${field}${issue.message}`;
    })
    .join('; ');
}

router.get('/', async (_req, res) => {
  await ensureInitialized();
  return sendSuccess(res, { tools: getToolDefinitions() });
});

router.post('/:tool_name', async (req, res) => {
  await ensureInitialized();

  const { tool_name: toolName } = req.params;
  const tool = TOOL_REGISTRY.get(toolName);
  if (!tool) {
    throw new AppError(ERROR_CODES.NOT_FOUND, `Unknown tool "${toolName}".`);
  }

  const envelopeResult = requestEnvelopeSchema.safeParse(req.body);
  if (!envelopeResult.success) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      `Invalid request envelope: ${formatZodIssues(envelopeResult.error)}`
    );
  }

  const { caller_id: callerId, role, args } = envelopeResult.data;

  // Verify caller identity & role before validating or executing tool-specific logic
  const caller = authenticateCaller(callerId, role);

  const argsResult = tool.schema.safeParse(args);
  if (!argsResult.success) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      `Invalid arguments for "${toolName}": ${formatZodIssues(argsResult.error)}`
    );
  }

  const data = await tool.handler({ caller, args: argsResult.data });
  return sendSuccess(res, data);
});

export default router;
