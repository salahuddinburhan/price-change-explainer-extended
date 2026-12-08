// A plain error with an HTTP status, usable outside h3 (tests, scripts) and turned into an h3
// error by the routes.
export class AppError extends Error {
  constructor(public statusCode: number, message: string, public data?: Record<string, unknown>) { super(message) }
}
