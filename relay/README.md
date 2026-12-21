# Bank feeds: the relay

> **Enable Banking reaches no UK banks.** Its list covers EU and Nordic
> countries only, so a UK current account or a UK American Express card cannot
> be linked through this relay. The app keeps Bank feeds out of Settings for
> that reason; see the main README.

The app can read your current account balance and your American Express
balance straight from the banks, through open banking, instead of you typing
them in. This folder holds the small piece that makes that possible: a
Cloudflare Worker (`worker.js`) that sits between the app and
[Enable Banking](https://enablebanking.com), the open banking service the
balances come from.

## Why there is a relay at all

Two things stop the app from talking to Enable Banking itself:

- **Enable Banking won't answer a web page.** Its API sends no CORS headers, so
  a browser refuses to hand its answers to the app.
- **Every request is signed with a private key.** That key is what lets the
  service know the request is yours. It cannot sit inside a web page on a phone.

So the Worker holds the key, signs each request, and passes back only what the
app needs: the list of banks, the address to approve a link at, the accounts you
approved, their balances, and the payments out of them lately (the date, the
amount and who it went to, nothing more). It stores nothing about you, except the details
of a link you have just approved, for half an hour, while the app collects them.
Your bank login never goes near it: you approve the link on your bank's own site
or app.

Both services are free at this size. Enable Banking lets you link your own
accounts to your own application without a contract ("restricted production").
Cloudflare's free plan covers 100,000 Worker requests a day, and the app makes
a handful.

## Setting it up, once

Roughly twenty minutes. You need a computer for the Enable Banking part, because
it downloads a key file. The screens of both services change their wording now
and then, so a button may be named slightly differently.

### 1. Make the Worker (Cloudflare)

1. Sign up at [dash.cloudflare.com](https://dash.cloudflare.com) (free).
2. Go to **Workers & Pages → Create → Create Worker**. Name it `decs-bank` and
   press **Deploy**.
3. Press **Edit code**, delete what is there, paste in the whole of
   [`worker.js`](worker.js), and press **Deploy** again.
4. Note the Worker's address, shown at the top: something like
   `https://decs-bank.yourname.workers.dev`. Everything below calls this
   *the Worker's address*.

### 2. Give it somewhere to hold a link (Cloudflare KV)

1. Go to **Storage & Databases → KV → Create**, and name it `decs-bank-links`.
2. Open the Worker again: **Settings → Bindings → Add → KV namespace**.
   Set **Variable name** to `LINKS` and pick `decs-bank-links`. Save.

### 3. Register your application (Enable Banking)

1. Sign up at [enablebanking.com](https://enablebanking.com) and open the
   **Control Panel**.
2. Go to **API applications → Add a new application**, and fill it in:
   - **Environment:** Production.
   - **Application name:** anything, for example *Dec's Tracker*. Your bank
     shows this name when you approve the link.
   - **Allowed redirect URLs:** the Worker's address with `/callback` on the
     end, for example `https://decs-bank.yourname.workers.dev/callback`.
     It has to match exactly.
   - **Description, email, privacy and terms addresses:** they are required.
     Your own email, and the app's own address for the two links, are fine for
     an application only you use.
   - **Key:** let it generate the key in the browser. It downloads a file named
     after the application ID, ending in `.pem`. Keep it safe: it is the key to
     your balances.
3. The new application starts inactive. Activate it for your own accounts with
   **Link accounts** (on the application, in the Control Panel): choose your
   bank, approve it there, then do the same again for **American Express**.
   This tells Enable Banking which accounts your application may read; the app
   still asks your bank to approve each link itself in step 6.
4. Copy the **application ID** (a long id like `1b2c3d4e-…`). It is also the
   name of the `.pem` file.

### 4. Give the Worker the key (Cloudflare)

Open the Worker: **Settings → Variables and Secrets → Add**.

| Name | Type | Value |
|---|---|---|
| `EB_APP_ID` | Text | the application ID |
| `EB_PRIVATE_KEY` | Secret | the whole `.pem` file: open it in a text editor and paste all of it, `-----BEGIN` to `-----END-----` |
| `APP_URL` | Text | optional: the app's address, such as `https://yourname.github.io`. Once set, only the app can use the Worker. |

Press **Deploy** if it asks.

### 4b. Turn on the morning timer (Cloudflare)

Only needed for the 8am notification. Open the Worker: **Settings → Triggers →
Cron Triggers → Add**, and add two: `0 7 * * *` and `0 8 * * *`. They run at 7am
and 8am UTC; the Worker sends at whichever of them is 8am in London, so it
stays at 8am when the clocks change.

### 5. Check it

Open the Worker's address in a browser. It checks each of the above and says
what is still missing: the key, the KV binding, whether Enable Banking accepts
the key, whether the application is active, and whether the redirect address is
on its list. When every line is ticked, it is ready.

### 6. Connect the app

On the phone, open the app and go to **Settings (the gear) → Bank feeds**.

1. Paste the Worker's address into the box; it is kept as soon as you leave
   the box. **Check** asks the Worker the same questions as step 5.
2. **Connect your bank**: pick your bank from the list, press **Connect**, then
   **Go to …**. Approve it on your bank's site or app.
3. Come back to the app. It collects the link by itself within a few seconds.
   On an iPhone the bank opens in Safari, not in the app on your home screen:
   once you have approved it, just switch back to the app.
4. Do the same with **American Express → Connect**.
5. Optional: **Morning summary → Turn on** for a notification at 8am each day
   with what is safe to spend and the bills leaving that day and the next. One
   arrives straight away to show it works. On an iPhone it only works in the
   app added to the Home Screen (Share → Add to Home Screen), opened from there.

If you have more than one account at the bank, the app picks the current
account; **Change account or disconnect** under Bank feeds picks another.

## What happens from then on

- **Each time you open the app** (or come back to it), it reads both balances,
  at most once every 15 minutes. Banks limit how often an app may read when you
  are not using it, so nothing runs in the background.
- **The bank balance** replaces the one you used to type, and the cash flow
  starts from it, as it does when you type it. Where the bank counts your
  overdraft as part of what's available, the app takes the overdraft back off.
- **The Amex balance** replaces the card figure. Press **Pay now** and the card
  goes to £0 as before; the app keeps it at £0 until American Express shows the
  payment (at most five days), rather than putting the old balance back. The
  payment stays off your bank balance the same way, until the bank shows it
  leaving.
- **Bills tick themselves off.** Once an hour the app also reads the payments
  out of your account. A bill still to come whose payment has already left is
  ticked off in **Still to leave**, so it is not taken off twice; untick it if
  the app picked the wrong payment and it leaves that one alone. The rest of the
  payments, from the bank and the card, show under **Where it went**.
- **The morning summary** (if it is on): whenever the figures change, the app
  hands the Worker what is safe to spend, the balance it came from, pay day and
  the bills to come, by name, date and amount. At 8am the Worker reads the bank
  once (banks allow four reads a day with you away), moves the figure on by
  however much the balance has moved, and sends the notification through your
  phone's push service, encrypted so only your phone can read it. That plan sits
  in the Worker's KV store, in your Cloudflare account; turning the summary off
  deletes it.
- **Undo** still works on a balance that arrived from the bank, and a figure you
  type yourself is used until the next reading.
- **A link lasts as long as the bank allows**, usually 90 or 180 days. Home says
  so a week before one ends, and **Connect again** renews it in a minute.
- **Disconnect** under Bank feeds ends the link at Enable Banking too. Your bank's
  app can also end it at any time, under its connected apps.

## If something goes wrong

Under the bank's name the app shows what went wrong, in the Worker's words, and
keeps the last figure it had. The usual causes:

- **No signal, or the Worker's address is wrong.** Open the address in a browser.
- **The key is turned down.** `EB_PRIVATE_KEY` is not the whole `.pem` file, or
  `EB_APP_ID` is not the ID that file belongs to. The Worker's own page (step 5)
  says which.
- **Your bank isn't on the list, or refuses the link.** The application is not
  active yet, or that bank was not linked in step 3.3.
- **The bank says the redirect address is not allowed.** The address in step 3.2
  does not match the Worker's address exactly, with `/callback` on the end.
- **The relay answers another address.** `APP_URL` is set to a different site
  from the one the app is served from.

## Deploying from a computer instead

If you would rather not paste into the dashboard, `wrangler.toml` here is set up
for `npx wrangler deploy`. Create the KV namespace with
`npx wrangler kv namespace create LINKS`, put its id in `wrangler.toml`, then
`npx wrangler secret put EB_APP_ID` and
`npx wrangler secret put EB_PRIVATE_KEY < your-app-id.pem`.

The tests for the Worker are in [`test/relay.test.js`](../test/relay.test.js).
They run it in Node against a stand-in for Enable Banking, with a real key, so
`npm test` checks the signing as well as the routes.
