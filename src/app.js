import express from 'express';
import resetRouter from './routes/reset.routes.js';
import toolsRouter from './routes/tools.routes.js';
import { AppError, ERROR_CODES } from './utils/errors.js';
import { sendError } from './utils/response.js';

export function createApp() {
  const app = express();

  app.use(express.json({ limit: '256kb' }));

  app.use('/tools', toolsRouter);
  app.use('/reset', resetRouter);

  app.use((_req, res) => {
    return sendError(res, ERROR_CODES.NOT_FOUND, 'Endpoint not found.', 404);
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return sendError(res, err.code, err.message, err.statusCode);
    }

    if (err instanceof SyntaxError && (err.type === 'entity.parse.failed' || 'body' in err)) {
      return sendError(
        res,
        ERROR_CODES.INVALID_REQUEST,
        'Malformed JSON in request body.',
        400
      );
    }

    console.error('Unhandled error:', err);
    return sendError(
      res,
      ERROR_CODES.INVALID_REQUEST,
      'An unexpected internal error occurred.',
      500
    );
  });

  return app;
}

const app = createApp();
export default app;
