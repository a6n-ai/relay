# Relay — agent guide

Sends email for other products and gives operators a console. Orientation: [`README.md`](README.md).

## Commands

```sh
pnpm dev
pnpm typecheck
pnpm test
pnpm --filter relay build
```

## Shared conventions

- Match the repo's language and patterns. Comment only the non-obvious why.
- Read a file before editing it. Search all callers before changing a function.
- Use `rg` and `fd`.
- Before commit: typecheck what changed; test changed logic only. CI runs the full suite.
- Never commit secrets or local AI config (`.cursor/`, MCP config).
- Push only these docs: `README.md`, `ARCHITECTURE.md`, `SECURITY.md`, `AGENTS.md`, `CLAUDE.md`. Write every other doc (specs, plans, design, notes) to `.agents/docs/`, which is gitignored.

## Learned User Preferences

- The console uses Astryx (owner 2026-12-29; it replaced the Vercel style in `.agents/docs/DESIGN.md`). Its theme is `apps/relay/src/themes/relay.ts`: neutral, with a blue accent and blue hover, the Allo font, and the public site's black on the side nav in dark mode. Change the look there, then run `pnpm theme:build` in `apps/relay`. Corners, control sizes, text sizes and the other colours are Astryx's own; no per-page or app-wide rule changes them. Status and channel pills use Astryx's named badge colours, so lists are not all black and grey. Conventions: the Astryx block in `apps/relay/AGENTS.md`.
- Buttons: one primary per view placed last, secondary otherwise, ghost tertiary, destructive only in the confirm dialog and the footer button of `DangerCard`, which opens it. Labels are a verb plus a noun.
- Do not push `.cursor/` MCP/AI config to GitHub.
- Use semantic design tokens (`bg-primary`, etc.), not raw color utilities, and no per-page colour or radius classes.
- Reuse first: build screens from `apps/relay/src/components/`, Astryx (`components/kit/` keeps the older prop names) and the semantic tokens; `@foundry/ui` only for what has not moved yet. A pattern used twice becomes a component; no one-off class strings on pages.
- Operator copy stays non-technical. Never SMTP, IMAP, outbox or Durable Object in the UI; routes and schema keep those names.

## Learned Workspace Facts

- Relay is one Cloudflare Worker named `relay` (`apps/relay`, TanStack Start) at `https://relay.a6n.ai`. Central D1 `relay-security` (Better Auth) and `relay-core` (workspaces, apps, domains, addresses); one SQLite Durable Object `ClientDO` per workspace holds its messages, segments, campaigns, templates and suppressions.
- Queues: `relay-send`, `relay-ses-events`, `relay-inbound-mail`, `relay-webhooks`, each with a DLQ. Workflows: `relay-campaign`, `relay-ops` (seed, sweep). R2 `relay-mail` holds raw mail and attachments.
- Platform role `admin` is the super admin (all workspaces). Workspace roles: owner, admin, member, billing.
- TiffinGrab reaches Relay through the service binding `RELAY` (`RelayRpc`); Relay reads TiffinGrab and Gharka audiences through `TIFFIN_AUDIENCE` and `GHARKA_AUDIENCE`.
- On memory-limited Macs, run only one Node-heavy command at a time with `NODE_OPTIONS=--max-old-space-size=4096`; never run a build next to `vite dev` or other heavy Node.

## Issues

Local markdown under `.scratch/<feature>/`.
