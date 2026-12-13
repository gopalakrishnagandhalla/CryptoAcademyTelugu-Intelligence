# Paid access setup (subscribers only live signals)

The code is ready and switched **off** (`scripts/config.json` → `"access": {"paywall": false}`). While it is off, the site works exactly as before: live setups are free for everyone.

When you switch it on:
- Live setups (coin, direction, entry, stop, targets) are visible only to signed-in subscribers.
- Everyone still sees how many setups are live and on which timeframe.
- Open trades in the public track record are **sealed** (encrypted). Each one gets a public SHA-256 fingerprint when it is published. When the trade closes, it is revealed in full and the Track record page checks it against the fingerprint (✓).
- Closed results, wins and losses, stay public. This is the transparency subscribers pay for.

You need to do steps 1–5 yourself: they need your accounts and secret keys, which must never be pasted into chat or into code.

## 1. Create the Supabase project (free plan is fine for testing)

1. Sign up at supabase.com and create a project. A region close to India (Mumbai / Singapore) is best.
2. Open **SQL Editor**, paste the whole of `supabase/schema.sql` and press **Run**.
3. Open **Authentication → URL Configuration**:
   - **Site URL:** `https://gopalakrishnagandhalla.github.io/CryptoAcademyTelugu-Intelligence/`
   - **Redirect URLs:** add `https://gopalakrishnagandhalla.github.io/CryptoAcademyTelugu-Intelligence/account.html`
4. Open **Authentication → Providers → Email**:
   - Keep Email on.
   - Turn off "Confirm email" if you want first sign-in in one step (the magic link already proves the address).
5. The free plan's built-in e-mail sender is limited to a few e-mails per hour. Before launch, add your own SMTP sender in **Authentication → SMTP Settings** (for example Brevo, Resend or Amazon SES).
6. Open **Project Settings → API** and note three values. Do not share them in chat:
   - **Project URL**
   - **anon public** key: safe to be public; the site uses it.
   - **service_role** key: secret; only the scanner may have it.

## 2. Make the seal key

Run this once on your computer and keep the output secret:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## 3. Add GitHub secrets

In the repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:

| Name | Value |
|---|---|
| `SIGNAL_SEAL_KEY` | the output of step 2 |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_ANON_KEY` | anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key |

## 4. Switch the paywall on

Edit `scripts/config.json` and change `"paywall": false` to `"paywall": true`, then commit.

From the next scan (about 5 minutes):
- the public files are sealed;
- the subscriber copy goes to Supabase;
- the Account page shows the sign-in form.

The scan log says `paywall: N setups and M open trades sent to subscribers`, or explains why it could not.

## 5. Give someone access

1. The person opens the **Account** page and signs in once with their e-mail.
2. In Supabase **SQL Editor**, run:

```sql
select public.grant_subscription('their@email.com', 30);   -- 30 days; run again to extend
select public.cancel_subscription('their@email.com');      -- stop access now
select u.email, s.status, s.current_period_end from public.subscriptions s join auth.users u on u.id = s.user_id;
```

Access ends by itself when `current_period_end` passes, even if you forget to cancel.

## Important

- **Never remove `SIGNAL_SEAL_KEY` while the paywall is on or while sealed trades exist.** Without it the scanner cannot open the sealed trades. It stops on purpose rather than publish or lose them.
- **To switch the paywall off later:** set `"paywall": false` and keep the key for at least one more scan. That scan opens everything and writes the files in the open again.
- **Payments are not connected yet.** Razorpay and Cashfree refuse crypto businesses (see the research report). Until a payment route is approved in writing, collect payment by an approved method and grant access with step 5. A webhook can automate this later.
- **What this protects and what it does not:**
  - It stops casual copying from the website and the public data files.
  - The browser no longer runs its own scan when the paywall is on.
  - The engine code (`assets/engine.js`) is still public in this repository, so a technical person could run it themselves.
  - Full protection means moving the scanner to a private repository or a private server. That is a later step.
