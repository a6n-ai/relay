---
title: Contacts
description: See everyone in your workspace once, and add, import and remove the people on a list.
---

**API and console.** A contact is one person in your workspace, with an email address, a phone number or both. They can be in many lists.

Contacts are shared by every app in the workspace. An import or API call fills in a missing name but never replaces one. When your staff edit a name, it changes in every list.

## Add a contact

Console: open the list and click **Add contact**.

API:

```sh
curl -X POST https://relay.a6n.ai/api/v1/lists/LIST_ID/members \
  -H "Authorization: Bearer rk_test_..." \
  -H "Content-Type: application/json" \
  -d '{ "email": "ada@northwind.test", "firstName": "Ada", "lastName": "Lovelace" }'
```

Email is lowercased and must be valid, up to 254 characters. Names take up to 80 characters. `consentAt` is optional. It is a Unix time in milliseconds and cannot be in the future.

## Import many

`POST /api/v1/lists/{id}/import` takes `{ "rows": [...] }` with up to 1,000 contacts. Each row has the same fields as above.

## What the console shows

**Audience**, then **Contacts** shows everyone once. Search by name, email or phone, and filter by list, email status, section or tag. Open a contact to see their lists, unsubscribes and topic choices, or to edit their details. A saved email address can't be changed. These pages are in the console only.

On a list's own page:

The contact table lists Email, Name, Source (Manual or Import), Added and Status. A contact can show **Opted out** for a brand domain after an unsubscribe.

Row actions: **Edit contact** changes the name. **Remove contact** takes the person off this list. Mail to them is not affected.

## Endpoints

- [Lists and members](/docs/api/lists/)
