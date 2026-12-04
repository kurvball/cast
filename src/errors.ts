export class CastError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CastError';
    this.code = code;
  }
}
