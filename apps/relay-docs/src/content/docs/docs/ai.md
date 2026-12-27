---
title: AI apps
description: Connect Claude, ChatGPT, Cursor or any AI app that supports MCP, and let it set up Relay and send email for you.
---

Relay has an MCP server, so an AI app can set up your workspace, send email and read replies for you. MCP is the common way for AI apps to use other services.

## Connect

You need a Relay account. During the closed beta, [request access](https://relay.a6n.ai/request-access) first.

In Claude Code, run this command, then type `/mcp` and sign in:

```bash
claude mcp add --transport http relay https://relay.a6n.ai/mcp
```

In any other AI app that supports remote MCP servers, add this address as a connector:

```text
https://relay.a6n.ai/mcp
```

The app opens Relay in your browser. Sign in, check the name of the app and what it asks for, then select **Allow**.

## What the AI can do

The AI acts as you. It can never do more than your role in each workspace allows.

| Permission | What it covers |
| --- | --- |
| See | Workspaces, apps, domains, the message log, segments, campaigns and the mailboxes you can open |
| Change | Create and edit apps, domains, addresses, templates, segments, draft campaigns and webhooks |
| Send | Send email, reply to people, start campaigns and create API keys |

Some actions stay in the console: inviting people, changing roles, deleting a domain or a workspace, and emailing an address again after it was blocked.

For anything that deletes, emails a whole segment, sends your email events to a server or changes a running automation, the AI must state that you agreed. That depends on the AI app asking you, so check what it is about to do.

## Teach your AI to use Relay

The Relay skill explains the setup steps and the rules for good email. For Claude Code:

```bash
mkdir -p ~/.claude/skills/relay
curl -o ~/.claude/skills/relay/SKILL.md https://relay.a6n.ai/skills/relay/SKILL.md
```

For other AI apps, give them this link: `https://relay.a6n.ai/skills/relay/SKILL.md`.

## Ask for access through an AI

An AI can send an access request for you. A person at Relay still approves it.

```bash
curl -X POST https://relay.a6n.ai/api/v1/access-requests \
  -H "content-type: application/json" \
  -d '{"name":"Ada Park","email":"ada@example.com","company":"Northwind","country":"IN","useCase":"Order receipts for our shop"}'
```

`country` is `CA`, `US`, `IN` or `AE`. The answer is `202` when the request was received. It is the same whether or not that email asked before.

## Disconnect

Open **Settings**, then **AI apps**, and disconnect the app. It loses access at once.

API keys, webhooks and automations the AI made keep working after that. Remove the ones you no longer want in the console.
