---
title: Segments
description: Create segments of contacts, add and import people, and export a segment.
---

**API and console.** A segment holds the contacts a campaign sends to. It belongs to one app and records where consent came from. See the [segments endpoints](/docs/api/segments/).

## Create a segment in the console

1. Open **Audience**, then **Segments**, and click **New segment**.
2. Choose the app if you have more than one.
3. Name the segment, for example `Newsletter subscribers`.
4. Pick the **Consent** source and add an optional note. See [Consent](/docs/audiences/consent/).
5. Click **Create segment**.

You cannot move a segment to another app. Create a new segment there.

## Add contacts

On the segment page:

- **Add contact** takes an email, and optionally a first and last name.
- **Import CSV** takes a `.csv` file up to 2 MB. The `email` column is required. Other columns: `first_name`, `last_name`, `name` and `consent_at`. Relay shows counts when it finishes: added, already on segment, suppressed, invalid and duplicates.
- **Export CSV** downloads the segment.

Through the API, `POST /api/v1/segments/{id}/members` adds one contact and `POST /api/v1/segments/{id}/import` adds up to 1,000 rows. See [contacts](/docs/audiences/contacts/).

## Edit and delete

**Edit segment** changes the name, consent source and note. **Delete** removes the segment. Its contacts leave it, and campaigns that use it no longer send to it. Mail already sent is unaffected.
