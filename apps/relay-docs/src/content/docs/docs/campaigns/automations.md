---
title: Automations
description: Send a template automatically when someone joins a segment.
---

**Done in the console.** An automation sends a template to each person who joins a segment. Automations have no HTTP API.

## Create one

1. Open **Campaigns**, then **Automations**.
2. Click **New automation**.
3. Name it, for example `Welcome email after sign-up`.
4. Choose the **List**, the **Template** and the sender address.
5. Choose the **Delay**: **Right away**, **1 hour**, **24 hours** or **Custom**. Custom takes 0 to 720 hours.
6. Click **Create automation**.

You need a segment and a template first. The page tells you when you have none.

## Manage automations

The list shows each automation's segment, template, delay, how many messages are waiting and how many were sent. Use the switch to turn one on or off.

**Edit** changes the name, template, sender and delay. You cannot change the segment. Create a new automation for another segment.

**Delete** drops waiting messages. Mail already sent is unaffected.

Automations need permission to send campaigns.

See [Templates](/docs/sending/templates/) and [Segments](/docs/audiences/segments/).
