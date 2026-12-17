# TaskFlow — task earning platform starter

A dark-themed React/Vite frontend for Netlify, Supabase Auth + Postgres, Safaricom Daraja M-Pesa STK Push membership payments, task review, wallet ledger, and admin-reviewed M-Pesa withdrawal requests.

## Important before launch

This is a deployable starter, not a live money service until you configure Supabase, Safaricom Daraja credentials, task terms, and an administrator. The membership fee in this version is fixed at KES 200. Do not accept live member payments until Daraja production access, callback delivery, refund/support procedures, task supply, payout funding, and applicable Kenyan legal/tax/privacy requirements are tested and in place.

## 1. Create Supabase project

1. Create a project at https://supabase.com.
2. Open SQL Editor and run `supabase/schema.sql`.
3. In Authentication → URL Configuration, set the Site URL to your current app origin and add the callback URLs to Redirect URLs. For local development using Netlify Dev, allow `http://localhost:8888/**`; for production, allow `https://YOUR_SITE.netlify.app/**`. Configure email confirmation/SMTP settings. TaskFlow sends signup confirmation to `${window.location.origin}/auth/callback` and displays a dedicated email-verified success screen.
4. In Project Settings → API, copy the Project URL and anon/public key.
5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in a local `.env` file (copy `.env.example`).

## 2. Create the first administrator

1. Register your own account through the site.
2. In Supabase SQL Editor, run the following using your own account email:

```sql
update public.profiles
set role = 'admin'
where id = (select id from auth.users where email = 'YOUR_ADMIN_EMAIL');
```

Never expose the service-role key in frontend code. Do not make public signup assign admin roles.

## 3. Configure Netlify

1. Push this folder to a private/public Git repository you control.
2. Import the repository into Netlify.
3. Build command: `npm run build`; publish directory: `dist` (already in `netlify.toml`).
4. Add environment variables in Netlify → Site configuration → Environment variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_URL` (same project URL)
   - `SUPABASE_SERVICE_ROLE_KEY` (server-side secret; never prefix with VITE_)
5. Deploy. Redeploy after changing environment variables.

For local development, install Node.js 20+, run `npm install`, copy `.env.example` to `.env`, fill the public Supabase values and the server-only values needed for functions, then run `npx netlify-cli dev`. This serves the app at `http://localhost:8888` and proxies the Netlify Functions. Running `npm run dev` alone starts Vite only; Netlify Functions will not be available.

## 4. M-Pesa STK Push membership workflow

The membership screen requests a fixed KES 200 STK Push. The member enters their Kenyan mobile number; the server starts the Safaricom Daraja request, and the member approves it on their phone. The callback function records success or failure. On a verified successful callback for exactly KES 200, the profile membership is activated. Failed/cancelled attempts remain visible and the member can retry.

Before this works, create/enable a Safaricom Daraja app and configure these server-only Netlify environment variables: `DARAJA_ENV` (`sandbox` for testing, `production` for live payments), `DARAJA_CONSUMER_KEY`, `DARAJA_CONSUMER_SECRET`, `DARAJA_SHORTCODE`, `DARAJA_PASSKEY`, and `MPESA_CALLBACK_URL`. The callback must be a publicly reachable HTTPS URL: `https://YOUR_SITE/.netlify/functions/mpesa-callback`. Configure the same variables in local `.env` when using `npx netlify-cli dev`. Never ask a member for their M-Pesa PIN or OTP. Test in Daraja sandbox before enabling production payments.

Run `supabase/payment-stk-migration.sql` in Supabase SQL Editor once to add the STK request/result fields and the `failed` payment status.

## 5. Previous manual M-Pesa workflow (not used by the new membership screen)

This earlier manual payment workflow is retained only for legacy records and is no longer used by the membership screen. New membership attempts use Daraja STK Push and are activated only after a successful callback.

Withdrawal approval reserves/deducts the wallet amount and records a ledger entry; it does **not** send M-Pesa money. An administrator must pay the member through the official M-Pesa channel, then mark the request `paid` in Supabase after confirming the payout. Do not describe an `approved` request as already paid.

## 6. Security / production checklist

- RLS is enabled on all application tables. Wallet balances and ledger entries have no client insert/update policies.
- Admin review runs in Netlify Functions with a server-only service-role key and checks the caller's database role. The database review RPC checks the admin identity again and applies wallet changes transactionally.
- Configure Supabase Auth email confirmation, strong passwords, rate limits, CAPTCHA/abuse protection and custom SMTP before public launch.
- Add a proper task content/proof workflow, dispute handling, admin user management, payout reconciliation and audit log before scaling.
- Configure membership fee, minimum withdrawal, task rewards, fraud checks and payment/payout rules. Current demo tasks are examples only and must be replaced with genuine funded work.
- Add a privacy policy, terms, refund/cancellation rules, contact details and secure backups. Never request M-Pesa PINs or OTPs.

## Current scope

Working after configuration: signup/login, email verification callback page, KES 200 STK Push initiation and callback-based membership activation, member lock until activation, task list/submission, admin approval/rejection, wallet credit on approved task, withdrawal request and wallet debit on admin approval. Withdrawals are still paid manually by an administrator; the starter does not automatically send withdrawal payouts or provide a full admin user-management interface yet.

## 7. Transactional email with Brevo

The project now sends event-driven transactional messages through Brevo from Netlify Functions. The Brevo API key is server-side only and must never be placed in a `VITE_` variable or frontend code.

Add these values in Netlify → Site configuration → Environment variables (and in a local Netlify Dev environment if testing functions locally):

- `BREVO_API_KEY` — Brevo API v3 key.
- `BREVO_SENDER_EMAIL` — an email address/domain verified in Brevo as a sender.
- `BREVO_SENDER_NAME` — normally `TaskFlow`.
- `ADMIN_NOTIFICATION_EMAIL` — address that receives operational alerts.
- `APP_URL` — full deployed site URL, for example `https://your-site.netlify.app`.

The API-powered notifications currently cover:

- Successful sign-in security alert and password-changed confirmation.
- Membership payment submitted, approved/activated, or rejected.
- Task submitted, approved/earnings credited, or rejected.
- Withdrawal requested, approved, rejected, and marked paid after the actual M-Pesa transfer is confirmed.
- Admin alerts for payment, task and withdrawal submissions and completed reviews/payouts.

The user-facing event endpoint verifies the caller's Supabase access token and obtains the recipient address from the authenticated Supabase user. Users cannot supply an arbitrary recipient email. Admin decision emails are sent only from the protected Netlify admin-review function after the database review RPC succeeds.

### Supabase Auth emails (verification and password reset)

Supabase sends account verification and password-reset emails itself. To deliver those through Brevo, configure Supabase Dashboard → Authentication → SMTP Settings with Brevo's **SMTP relay credentials**. These are different from the Brevo API key:

- SMTP host: `smtp-relay.brevo.com`
- Port: `587` (STARTTLS)
- SMTP login: the SMTP login shown in Brevo
- SMTP password: the SMTP key shown in Brevo (not the API key)
- Sender email: the same verified sender address configured above

Then in Supabase Dashboard → Authentication → URL Configuration, set the Site URL to your deployed `APP_URL` and add that URL to the allowed redirect URLs. Customize the Confirm signup and Reset password email templates with your TaskFlow branding. The signup confirmation email is the registration verification email; after confirmation, the user can sign in. The app also supports the password recovery callback and sends a password-changed confirmation after the user successfully saves a new password.

### Password policy

The signup form shows live strength feedback and blocks submission until all five checks pass: at least 8 characters, uppercase, lowercase, number, and special character. Also set Supabase Dashboard → Authentication → Password Policy to require at least 8 characters and lower/upper case, digits and symbols (where available). The browser check improves usability; Supabase remains the authority for authentication.

### Email testing

Before production, use a verified test recipient and test each event. Check Brevo → Transactional → Logs for delivery, bounces and blocks. A missing Brevo API key does not stop the underlying payment/task/withdrawal database action; the Netlify function logs the notification failure. Do not put real API or SMTP secrets in `.env.example`, Git, browser code, or screenshots.

## 8. Withdrawal completion workflow

Admin review now has a separate **Confirm M-Pesa paid** action for a withdrawal already approved. Use it only after sending the transfer and verifying the M-Pesa confirmation. It changes the request to `paid` and sends the payout-completed email. Approval alone is not proof that money was transferred. Run the appended `admin_mark_withdrawal_paid` SQL function migration in Supabase SQL Editor after updating the project.
