import { RelayClientBase } from "./client";
import { sessions } from "./sessions";
import { suppressions } from "./suppressions";

// Server-side client: the rk_ key never reaches a browser, so sessions and suppressions live only here.
export class Relay extends RelayClientBase {
  readonly sessions = sessions(this.request.bind(this));
  readonly suppressions = suppressions(this.request.bind(this));

  constructor(opts: { apiKey: string; baseUrl?: string; fetch?: typeof fetch }) {
    super({ token: opts.apiKey, baseUrl: opts.baseUrl, fetch: opts.fetch });
  }
}
