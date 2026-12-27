---
title: Campaigns
description: Write a campaign, choose its audience, schedule it, and pause or cancel it.
---

**API and console.** A campaign sends one email to many people. The console is the place to write it. The API creates, schedules and controls campaigns. See the [campaigns endpoints](/docs/api/campaigns/).

## Create a campaign in the console

1. Open **Campaigns** and click **New campaign**.
2. Choose the app, name the campaign and pick **Start from**: a blank campaign or a template.
3. Click **Create campaign**. The editor opens.

## Write it

Under **Content**, choose **Send from** (a verified sender), then fill the **Subject**, **HTML** and **Plain text**. Use [merge fields](/docs/sending/templates/). The preview beside the fields updates as you type. Click **Send test to me** to get a copy.

Under **Audience**, choose one:

- **Segments.** Tick the segments. Relay shows how many will receive it, and how many are suppressed or lapsed.
- **Customer source.** Relay asks your server for the people. Connect it in the app's **Settings** tab first. See [Audience hook](/docs/audiences/audience-hook/).

Click **Save campaign**.

## Before it can be sent

The editor lists what is missing. You cannot schedule until the list is empty:

- Choose a verified From address.
- Add a subject, the HTML body and the plain text body.
- Choose at least one segment, or connect an app audience.
- Add `{{unsubscribe_url}}` to the HTML and plain text.
- Add a postal address and `{{postal_address}}` to the body. You can save the postal address from the editor.
- `{{data.*}}` fields need the customer source, not a segment.

## Schedule it

Click **Send campaign**. Under **When to send**, choose **Now** or **Later**. For later, pick a time in your time zone; it must be in the future. Click **Send campaign** or **Schedule campaign**.

Over the API, `POST /api/v1/campaigns/{id}/schedule` takes `{ "at": <milliseconds> }`.

## Control a running campaign

A campaign page after scheduling shows a report. Its buttons depend on the status:

- **Unschedule campaign** while it is scheduled.
- **Pause campaign** while it is sending.
- **Resume campaign** while it is paused.
- **Cancel campaign** while scheduled, sending or paused. Queued mail is not sent. Mail already sent is unaffected.

A campaign can pause itself, for example when the workspace reaches its [quota](/docs/sending/limits/).

The API has `schedule`, `pause`, `resume` and `cancel` actions at `/api/v1/campaigns/{id}/{action}`.

## Delete a draft

On a draft, **Delete** removes it and its body. You cannot undo this.

See [Stats](/docs/campaigns/stats/) for the report.
