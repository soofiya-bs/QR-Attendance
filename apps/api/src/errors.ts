export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}
export const notFound = (what = 'Page') => new AppError(404, 'not_found', `${what} not found.`);
export const forbidden = () => new AppError(403, 'forbidden', 'You do not have permission to do this.');
