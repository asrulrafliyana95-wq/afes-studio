# AFES Cloud starter

This service is the online account and billing layer for a public AFES STUDIO release. The Windows app must never contain the Google client secret, Paddle API key, Paddle webhook secret, database password, or an AFES-owned AI gateway key.

## What is implemented

- Google ID-token verification on the server with Google's Node auth library.
- AFES account creation and revocable 30-day sessions.
- PostgreSQL wallet and immutable credit-ledger schema.
- Paddle sandbox/live checkout creation for configured credit-pack or subscription prices.
- Verified, idempotent `transaction.completed` webhook grants. The wallet is credited only after Paddle reports a completed payment.
- Subscription status records from Paddle subscription webhooks.

## What must be configured before public launch

1. Provision PostgreSQL and apply `schema.sql`.
2. Register a production Google OAuth Web client. Configure the public AFES domain and the Windows app's loopback origin. Google login must use the production AFES client ID and the cloud server must verify the token.
3. Create and verify a Paddle seller account, products/prices, approved default checkout link, and webhook destination. Set the sandbox keys first, then apply for live selling. Paddle's merchant-of-record status and onboarding approval are required for worldwide sales.
4. Obtain model-provider commercial/API access that permits serving AFES end users. The standard OpenRouter terms prohibit reselling model access; its Enterprise agreement has explicit end-customer language. Do not set `AFES_INFERENCE_ENABLED=true` until the selected provider has approved this business use and AFES has working usage pricing/limits.
5. Deploy behind HTTPS on a public domain and set `ALLOWED_ORIGINS`, `DATABASE_URL`, `GOOGLE_CLIENT_ID`, and Paddle secrets in the host's secret manager.
6. Configure the Windows build with the public cloud API URL and public Google Client ID. These are public identifiers; the server-side secrets above are not.

## Run the cloud service

Use Node.js 22 or newer. Copy `.env.example` to `.env` in a private deployment workspace, fill in the values, then install the cloud-only dependencies and run `npm start`. Do not ship the `.env` file in the Windows download.

Apply the schema with `psql "$DATABASE_URL" -f schema.sql`. `PADDLE_PRICE_CREDITS_JSON` maps each approved Paddle price ID to AFES credit units, for example `{"pri_example":1000}`. A price may represent a one-time pack or a subscription renewal grant. Credit units are internal units for AFES service; they are not money and cannot be transferred or redeemed for cash.

## Provider-billed API keys

The current Windows app can call a user's provider with an API key they supply. Provider usage is billed by that provider and does not use the AFES wallet. A Google login alone cannot see or spend a user's Google Cloud credits, OpenAI API credits, or another provider's developer balance. Users must connect a provider-approved API credential and that provider account must permit the app's use case.

The AFES wallet path is not enabled by this starter because it needs a provider contract, a vetted model price table, usage reservations, and refund/chargeback handling. Those are required before AFES can safely sell credits for AI calls. Keep `AFES_WALLET_PURCHASES_ENABLED=false` and `AFES_INFERENCE_ENABLED=false` until that work is complete. This build also has a server-side code gate that keeps purchases closed until metered AFES inference and refund handling are implemented; environment switches alone cannot open checkout.

For the desktop build, edit `public/cloud-config.js` with the public HTTPS API base and public Google Web Client ID. Public credit pack names are served by `/v1/billing/config` from `PADDLE_CREDIT_PACKS_JSON`; each entry must match its price ID and grant configured in `PADDLE_PRICE_CREDITS_JSON`. Never put database passwords, Paddle secrets, provider keys, or an AFES inference key in the desktop file.
