// An error that carries an HTTP status, thrown by services and turned into a
// JSON response by the error-handling middleware.
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
