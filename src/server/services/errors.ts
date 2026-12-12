/** An error whose message is safe and friendly to show to the user. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

/** A UserError the UI can resolve with a follow-up choice (e.g. "Move player from <team>?"). */
export class ConflictError extends UserError {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

export function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new UserError(message);
}
