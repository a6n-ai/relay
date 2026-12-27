---
title: Worker binding
description: Call Relay from another Cloudflare Worker through a service binding, with every RelayRpc method.
---

If your app runs on Cloudflare Workers, call Relay through a service binding instead of HTTP. The binding runs the same checks as the HTTP API: the API key, the rate limit and the app scope.

## Set up the binding

Add a service binding to your Worker's `wrangler.jsonc`:

```jsonc
{
  "services": [{ "binding": "RELAY", "service": "relay", "entrypoint": "RelayRpc" }]
}
```

Then call a method. Every method takes the API key as its first argument:

```ts
const sent = await env.RELAY.send("rk_test_example", {
  stream: "transactional",
  from: "orders@northwind.test",
  to: "ada@northwind.test",
  subject: "Your order is confirmed",
  html: "<p>Thanks for your order.</p>",
  text: "Thanks for your order.",
});
console.log(sent.messageId, sent.status);
```

## How it differs from HTTP

- Methods return the value itself. There is no `{ "data": ... }` wrapper, and there are no status codes.
- `listTemplates`, `listCampaigns` and `listMembers` return `{ rows, nextCursor }`. Pass `nextCursor` back as the `cursor` argument. `listSegments` returns an array of every segment, with no cursor.
- A failure throws an `Error`. For an error the API describes, its message is the same fixed message as the HTTP error, such as `not found` or `segment in use`. See [Errors](/docs/help/errors/).
- A bad key throws `unauthorized`. A key over its limit throws `rate limited`.
- A method that validates its input with a schema throws the validation error for a bad shape, not `invalid input`. The suppression and message lookup methods throw `invalid input`.
- The input is validated with the same schemas as the HTTP request body, so the fields are the ones on the [API reference](/docs/api/) pages.

## Messages

| Method | What it does |
| --- | --- |
| `send(apiKey, input)` | Same as [Send a message](/docs/api/messages/). Returns `{ messageId, status, duplicate }`. |
| `sendTemplate(apiKey, input)` | Same as [Send a template](/docs/api/templates/). Returns `{ messageId, status, duplicate }`. |
| `sendWhatsApp(apiKey, input)` | Same as sending a WhatsApp message over HTTP. `from` must be a number of your app. |
| `getMessage(apiKey, id)` | Returns the message, or `null` when it does not exist for your app. |
| `messagesByKeys(apiKey, keys)` | Looks up messages by idempotency key. `keys` is 1 to 100 strings. Returns one entry per match with `key`, `messageId`, `status`, `sentAt`, `deliveredAt`, `bouncedAt`, `complainedAt`, `opens`, `clicks` and `error`. |

## Templates

| Method | What it does |
| --- | --- |
| `listTemplates(apiKey, cursor?)` | List templates, 50 per page. |
| `getTemplate(apiKey, id)` | Get one template. |
| `createTemplate(apiKey, input)` | Create a template. |
| `updateTemplate(apiKey, id, patch)` | Change the fields in `patch`. |
| `deleteTemplate(apiKey, id)` | Delete a template. |
| `templateOverrides(apiKey)` | Returns `event`, `locale`, `subject`, `intro` and `enabled` for each template of your app. |

## Segments and members

| Method | What it does |
| --- | --- |
| `listSegments(apiKey)` | List every segment of your app. |
| `getSegment(apiKey, id)` | Get one segment with its member counts. |
| `createSegment(apiKey, input)` | Create a segment. |
| `updateSegment(apiKey, id, patch)` | Change the fields in `patch`. |
| `deleteSegment(apiKey, id)` | Delete a segment. |
| `listMembers(apiKey, segmentId, cursor?, q?)` | List members, 50 per page. `q` finds them by email, phone or name. |
| `addMember(apiKey, segmentId, input)` | Add one member. Returns `"added"` or `"existing"`. |
| `removeMember(apiKey, segmentId, memberId)` | Remove one member. |
| `importMembers(apiKey, segmentId, rows)` | Add up to 1,000 members. `rows` is the array itself, not `{ rows }`. Returns `{ added, existing, suppressed, conflicts }`. |
| `replaceMembers(apiKey, segmentId, rows)` | Make the segment hold exactly these people, up to 10,000. Everyone else is removed from the segment. Returns the import counts plus `removed`. Use it for a group your app keeps. |

## Campaigns

| Method | What it does |
| --- | --- |
| `listCampaigns(apiKey, cursor?, filter?)` | List campaigns, 50 per page, without bodies. `filter` is `{ q?, status? }`: a name search and one status. |
| `getCampaign(apiKey, id)` | Get one campaign. |
| `createCampaign(apiKey, input)` | Create a draft. |
| `updateCampaign(apiKey, id, patch)` | Edit a draft. |
| `deleteCampaign(apiKey, id)` | Delete a draft. |
| `scheduleCampaign(apiKey, id, at)` | Schedule a draft. `at` is epoch milliseconds. Returns `{ runSeq }`. |
| `pauseCampaign(apiKey, id)` | Pause a sending campaign. |
| `resumeCampaign(apiKey, id)` | Resume a paused campaign. Returns `{ runSeq }`. |
| `cancelCampaign(apiKey, id)` | Cancel a campaign. Returns `{ dropped }`. |
| `campaignStats(apiKey, id)` | Returns the delivery counters. |

## Audience hook

| Method | What it does |
| --- | --- |
| `setAudienceHook(apiKey, input)` | Same as [Set the audience hook](/docs/api/audience-hook/). Returns `{ secret }`. |
| `getAudienceHook(apiKey)` | Returns the hook, or `null` when there is none. |
| `deleteAudienceHook(apiKey)` | Remove the hook. |

## Suppressions

These three methods have no HTTP endpoint.

| Method | What it does |
| --- | --- |
| `isSuppressed(apiKey, email, stream, from?)` | Returns `true` when Relay will not send to the address on that stream. `stream` is `transactional`, `tracked` or `marketing`. Pass `from` to include that brand's opt-outs. |
| `suppressionStatus(apiKey, emails, from?)` | Checks 1 to 100 addresses. Returns `email`, `stream`, `reason` and `brandOptOut`. An address has one row per reason, ordered `complaint`, `bounce`, `unsubscribe`, `manual`. With `from`, an address that only opted out of that brand returns one `marketing` `unsubscribe` row. |
| `suppress(apiKey, input)` | Suppresses an address. `input` is `{ email, reason, stream }`, with `reason` of `unsubscribe` or `manual` and `stream` of `"marketing"` or `null`. Returns `{ created }`. |
