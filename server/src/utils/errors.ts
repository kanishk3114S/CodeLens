/** An error with a status and a stable code the client can branch on; its message is safe to show. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, string>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: Record<string, string>) =>
  new AppError(400, 'validation_error', message, details);
export const unauthorized = (message = 'Your session has expired. Please log in again.') =>
  new AppError(401, 'unauthorized', message);
export const notFound = (message = 'Not found.') => new AppError(404, 'not_found', message);
