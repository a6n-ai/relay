---
title: Connect WhatsApp
description: Connect your own WhatsApp number to Relay through your Meta app, step by step.
---

**Done in the console.** You need to be an owner or admin of the workspace.

Your WhatsApp account stays yours. It belongs to your business at Meta, and Meta bills your business for messages. Relay never sees your card.

Today you connect through your own Meta app. Signing in through Relay's Meta app opens after Meta approves it.

## Before you start

- **A Facebook login** that manages your business at Meta.
- **A phone number** that can receive an SMS or a call. If the number is used in WhatsApp now, Meta asks you to delete that WhatsApp account first. This can remove its chats, so a new number is safer.
- **A payment method** for Meta.
- **An app in Relay.** Each number belongs to one app.

## 1. Create a Meta app

1. Open [Meta for Developers](https://developers.facebook.com/apps) and click **Create App**.
2. Enter a name and your email.
3. Choose **Connect with customers through WhatsApp**.
4. Choose your business portfolio, or create one. Then create the app.
5. Click **Start using the API**. Under **API Setup**, choose your WhatsApp Business account or create one.

Keep the WhatsApp account ID from **API Setup**. Meta may call it "Messaging account ID".

If you already have a Meta app that uses WhatsApp, use that one.

## 2. Add your number

1. Open [WhatsApp Manager](https://business.facebook.com/latest/whatsapp_manager) and go to **Account tools**, then **Phone numbers**.
2. Add your number and the name customers will see.
3. Enter the code Meta sends you by SMS or call.

Meta may show the number as pending. That is normal. Relay finishes the registration when you connect.

If the number has two-step verification from another tool, turn it off first. Open the number in WhatsApp Manager, then **Two-step verification**. Relay cannot register the number while an unknown PIN is set.

## 3. Add a payment method

Add it in [Meta's Billing Hub](https://business.facebook.com/latest/billing_hub/payment_methods/). Without one, Meta does not deliver messages that cost money. After you connect, the account page in Relay links there too, under **Payment**.

## 4. Create an access token

The token on Meta's **API Setup** page ends within a day. Make one for a system user instead.

1. Open [Business settings](https://business.facebook.com/latest/settings) and go to **System users**.
2. Click **Add** and create a system user.
3. Click **Assign assets**. Give it full control of your Meta app and of your WhatsApp account.
4. Click **Generate token** and choose your Meta app.
5. Choose when the token ends. If Meta offers a token that never ends, choose that. Otherwise you replace it in Relay before it ends.
6. Turn on `whatsapp_business_management` and `whatsapp_business_messaging`.
7. Copy the token. Treat it like a password.

## 5. Connect it in Relay

1. Open **Settings**, then **WhatsApp accounts**, and click **Connect account**.
2. Choose the Relay app the numbers belong to.
3. Choose **Your own Meta app** and fill in:

   | Field | Where to find it |
   | --- | --- |
   | WhatsApp account ID | Your Meta app, under WhatsApp, **API Setup** |
   | App ID | Your Meta app, under **App settings**, **Basic** |
   | App secret | The same page |
   | Access token | The one you just made |

4. Click **Connect account**.

Relay checks everything with Meta before it saves. The app secret and token are stored encrypted. If Meta refuses one of your numbers, Relay names it and adds the others.

## 6. Receive messages

Relay shows a **Callback URL** and a **Verify token** after you connect.

1. In your Meta app, open **WhatsApp**, then **Configuration**.
2. Paste both values and click **Verify and save**.
3. Subscribe to `messages`, `message_template_status_update`, `message_template_components_update` and `template_category_update`.
4. Switch your Meta app to **Live**. Meta holds back some messages while an app is in development. It asks for an app icon, a category and a link to your terms first.

The account page in Relay then shows **Confirmed by Meta**.

## 7. Test it

1. Send a WhatsApp message to your number from your own phone.
2. Open **WhatsApp** in Relay. The message appears by itself.
3. Reply to it. The reply shows as sent, then delivered.

## Share a number with your team

Owners and admins can use every number. To let others use one, open it under **Numbers** and share it with a member or team.

## Know Meta's rules

- **You can reply freely for 24 hours** after a customer's last message. After that, only a template works.
- **Meta approves each template.** Create them in Relay under **Templates**, **WhatsApp templates**. Send marketing templates with a campaign: see [WhatsApp campaigns](/docs/whatsapp/campaigns/).
- **New businesses can write first to 250 people in 24 hours.** Verifying your business at Meta raises this to 2,000. Meta raises it further as you send good messages. Replies within the 24 hours do not count.
- **Meta charges for each delivered message.** The price depends on the kind of message and the customer's country. Replies are free for the first 1,000 a month on each number, and charged after that. See [Meta's prices](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing).

## Connect more accounts

Click **Connect account** again. You can connect as many WhatsApp accounts as you need, from one Meta business or several. One WhatsApp account can be in only one Relay workspace.

If you add a number at Meta later, open the account in Relay and click **Replace token**. Relay then adds the new number too.

## If something goes wrong

| Relay says | What to do |
| --- | --- |
| Meta did not accept this app ID and app secret | Copy both again from **App settings**, **Basic**. |
| This access token has ended, or it belongs to another Meta app | Make a new token, and choose the same Meta app. |
| This access token needs two permissions | Make a new token with both permissions from step 4. |
| Meta did not let Relay open this WhatsApp account | Check the account ID. Give the system user full control of the WhatsApp account. |
| This WhatsApp account has no phone number yet | Finish step 2. |
| A number was not added | Check that the number is verified and that two-step verification is off. Then connect again. |
| That WhatsApp account or Meta app is already connected in another workspace | Use it from that workspace. To move it, [contact support](/docs/help/support/). |

If the account page keeps showing **Waiting for Meta**, repeat step 6. If it is confirmed but messages do not arrive, check that your Meta app is **Live** and subscribed to `messages`.

## Disconnect

Open the account and click **Disconnect account**. Its numbers stop sending. Conversations stay, and you can connect it again.

To send from your code, see the [WhatsApp API](/docs/api/whatsapp/).
