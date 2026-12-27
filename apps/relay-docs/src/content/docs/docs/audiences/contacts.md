---
title: Contacts
description: See everyone in your workspace once, and add, import and remove the people on a segment.
---

**API and console.** A contact is one person in your workspace, with an email address, a phone number or both. They can be in many segments.

Contacts are shared by every app in the workspace. An import or API call fills in a missing name but never replaces one. When your staff edit a name, it changes in every segment.

## Add a contact

Console: open the segment and click **Add contact**.

API:

```sh
curl -X POST https://relay.a6n.ai/api/v1/segments/SEGMENT_ID/members \
  -H "Authorization: Bearer rk_test_..." \
  -H "Content-Type: application/json" \
  -d '{ "email": "ada@northwind.test", "firstName": "Ada", "lastName": "Lovelace" }'
```

Send `email`, `phone` or both. Email is lowercased and must be valid, up to 254 characters. A phone needs `+` and the country code. Names take up to 80 characters.

Email and WhatsApp each need their own yes. `consentAt` is when the person agreed to email. If you send an email without it, Relay uses the current time. `whatsappConsentAt` is when they agreed to WhatsApp messages. Relay never assumes it. Both are Unix times in milliseconds and cannot be in the future.

Someone added by phone only gets no campaigns by email, even if Relay knows their address from another segment.

If the email and phone don't belong to the same contact, nothing is saved and the API returns `contact mismatch`.

## Import many

`POST /api/v1/segments/{id}/import` takes `{ "rows": [...] }` with up to 1,000 contacts. Each row has the same fields as above. `conflicts` counts the rows whose email and phone don't belong to the same contact.

In the console, a CSV needs an `email` or `phone` column. `first_name`, `last_name`, `name`, `consent_at` and `whatsapp_consent_at` are optional. Dates look like `2026-12-27`.

## What the console shows

**Audience**, then **Contacts** shows everyone once. Search by name, email or phone, and filter by segment, email status, section or tag. Open a contact to see their segments, unsubscribes and topic choices, or to edit their details. A saved email address can't be changed. These pages are in the console only.

On a segment's own page:

The contact table lists the email or phone, Name, WhatsApp, Added and Email status. A contact can show **Opted out** for a brand domain after an unsubscribe.

Click a row to open the contact, where you can edit it. **Remove contact** takes the person off this segment. Mail to them is not affected.

## Endpoints

- [Segments and members](/docs/api/segments/)
