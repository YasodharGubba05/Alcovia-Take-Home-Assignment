export const ERROR_CODES = Object.freeze({
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  INVALID_REQUEST: 'invalid_request',
  NEEDS_CLARIFICATION: 'needs_clarification',
});

const STATUS_BY_CODE = {
  [ERROR_CODES.FORBIDDEN]: 403,
  [ERROR_CODES.NOT_FOUND]: 404,
  [ERROR_CODES.INVALID_REQUEST]: 400,
  [ERROR_CODES.NEEDS_CLARIFICATION]: 400,
};

export class AppError extends Error {
  /**
   * @param {string} code - One of ERROR_CODES
   * @param {string} message - Human/model-readable error description
   * @param {number} [statusCode] - Optional HTTP status override
   */
  constructor(code, message, statusCode) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode ?? STATUS_BY_CODE[code] ?? 400;
  }
}
