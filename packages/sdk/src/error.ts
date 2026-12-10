export class RelayError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "RelayError";
    this.status = status;
    if (code !== undefined) this.code = code;
  }
}
