# Relay

Sends email for other products and gives operators a console for workspaces, apps, campaigns, segments, templates, automations, messages and team.

Consuming products talk to Relay with API keys or a Cloudflare service binding. They do not share Relay operator logins.

## Run locally

Needs Node 22 and pnpm 11. Relay is one Cloudflare Worker (TanStack Start) with D1, a Durable Object per workspace, Queues, Workflows and R2; `vite dev` runs all of them locally.

```bash
pnpm install
cp apps/relay/.dev.vars.example apps/relay/.dev.vars   # works as is; local values only
pnpm --filter relay db:migrate:local
pnpm dev                                               # http://localhost:5173
```

Create the first admin, workspace and app (safe to run again). The reply holds the app's API key, shown only the first time:

```bash
curl -X POST http://localhost:5173/api/internal/seed \
  -H 'Authorization: Bearer local-dev-only-seed-secret' \
  -H 'content-type: application/json' \
  -d '{"ownerEmails":["admin@example.com"],"workspace":{"name":"Local","slug":"local"},"app":{"name":"Local app","slug":"local-app"},"domain":{"domain":"example.com","sesRegion":"ap-south-1"}}'
```

Sign in at <http://localhost:5173/sign-in> with `admin@example.com` and ask for an email code. No email is sent; read the code at <http://localhost:5173/api/dev/otp?email=admin@example.com>.

### What needs AWS keys

Set `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` in `.dev.vars` for anything that talks to Amazon SES: adding, verifying or removing a sending domain, and sending mail (API, campaigns, automations). These reach the real AWS account. Sign-in, workspaces, apps, segments, templates and suppressions work without them. The seeded `example.com` domain stays unverified, so nothing can be sent from it.

Checks: `pnpm typecheck` and `pnpm test`.

## Webhooks

Add a webhook per app, in the console or with `POST /api/v1/webhooks` (`url`, `events`). Events:

| Event | When | `data` |
| --- | --- | --- |
| `mailbox.received` | A letter arrives in an inbox | the message |
| `message.bounced` | Amazon SES reports a bounce, once per message | `messageId`, `from`, `to`, `subject`, `idempotencyKey`, `campaignId`, `bounceType`, `recipients`, `occurredAt` |
| `message.complained` | A recipient marks the message as spam, once per message | the same fields; `bounceType` is null |
| `whatsapp.received` | A customer writes to the app's WhatsApp number | `number`, `messageId`, `conversationId`, `customer`, `type`, `text`, `message` (Meta's own object), `occurredAt` |
| `whatsapp.status` | A WhatsApp message is `sent`, `delivered`, `read`, `failed` or `unknown`, once per status | `number`, `messageId`, `conversationId`, `customer`, `idempotencyKey`, `status`, `error`, `occurredAt` |

Each request body is `{"id","type","createdAt","data"}` and is signed with the webhook's secret. Personal mailboxes send no events. Webhooks can arrive out of order, so compare `occurredAt`.

## Holds and blocks

Marketing sends stop for a workspace when recent bounces pass 4% or spam reports pass 0.08% (200 messages and two reports minimum), for campaigns and API sends alike. Owners and admins get an email at 2% or 0.05%, and again when the hold starts; they ask for a review on Overview. The API answers with `bounce_rate_high` or `complaint_rate_high`. Transactional and tracked mail keeps flowing.

In a workspace with several apps, an API key can lift only blocks its own app created. Older blocks, blocks added by the team and blocks created by two apps get `403`; lift them in the console.

## Deploy

Push to `main` runs [`deploy-relay.yml`](.github/workflows/deploy-relay.yml): typecheck, test, build, D1 migrations, then `wrangler deploy` of the Worker `relay` at `https://relay.a6n.ai`. Set the repo variable `RELAY_DEPLOY` to `0` to pause deploys.

Operator jobs (seed, sweep) run through the `relay-ops` Workflow:

```bash
npx wrangler workflows trigger relay-ops '{"op":"sweep"}'
```

## Packages

| Package | Role |
| --- | --- |
| `apps/relay` | The Relay Worker: console, public API, send pipeline |
| `apps/relay-docs` | Public docs, served at `/docs` |
| `@relay/engine` | Shared email engine that TiffinGrab and Realm still import |
| `@relay/email` | Email adapters (SES or SMTP) |

`@foundry/*` packages are pulled from Git as TypeScript source.

Do not commit `.dev.vars`, `.env*` or `.cursor/`.

## License

Relay is dual-licensed:

- [Server Side Public License v1](LICENSE) (SSPL-1.0).
- A commercial license, available on demand for anyone who cannot accept the SSPL. Email hrithikraj1997@gmail.com.

`@foundry/*` stays [Apache 2.0](https://github.com/a6n-ai/foundry). Those files are not relicensed.
