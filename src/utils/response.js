/**
 * Send a standard success response envelope.
 */
export function sendSuccess(res, data, statusCode = 200) {
  return res.status(statusCode).json({ ok: true, data });
}

/**
 * Send a standard error response envelope.
 */
export function sendError(res, code, message, statusCode = 400) {
  return res.status(statusCode).json({
    ok: false,
    error: { code, message },
  });
}
