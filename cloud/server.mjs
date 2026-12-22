import http from 'node:http';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import pg from 'pg';

const { Pool } = pg;
const PORT = Number(process.env.PORT || 4320);
const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim();
// Keep credit sales closed until AFES inference, metering, and refunds are implemented.
const WALLET_USAGE_IMPLEMENTED = false;
const PADDLE_ENV = process.env.PADDLE_ENV === 'live' ? 'live' : 'sandbox';
const PADDLE_API_BASE = PADDLE_ENV === 'live' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com';
const ALLOWED_ORIGINS = new Set(String(process.env.ALLOWED_ORIGINS || '')
  .split(',').map(value => value.trim()).filter(Boolean));
const oauthClient = new OAuth2Client();
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : false,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 8_000,
});

function json(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

function setCors(req, res) {
  const origin = String(req.headers.origin || '');
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
    res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
    res.setHeader('access-control-allow-headers', 'Authorization,Content-Type');
    res.setHeader('access-control-max-age', '600');
  }
  return !origin || ALLOWED_ORIGINS.has(origin);
}

async function readRawBody(req, maxBytes = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('Request body is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const raw = await readRawBody(req);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }); }
}

function sha256(value) { return createHash('sha256').update(value).digest('hex'); }
function requireValue(value, message) { if (!value) throw Object.assign(new Error(message), { status: 503 }); return value; }

function priceCreditMap() {
  try {
    const value = JSON.parse(process.env.PADDLE_PRICE_CREDITS_JSON || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([priceId, credits]) =>
      /^pri_[a-z0-9]+$/i.test(priceId) && /^\d+$/.test(String(credits)) && BigInt(credits) > 0n));
  } catch { return {}; }
}

async function requireUser(req) {
  const match = /^Bearer\s+([A-Za-z0-9_-]{32,120})$/i.exec(String(req.headers.authorization || ''));
  if (!match) throw Object.assign(new Error('Sign in to your AFES account first.'), { status: 401 });
  const result = await pool.query(
    `SELECT u.id, u.email, u.display_name, u.picture_url
       FROM afes_sessions s JOIN afes_users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
    [sha256(match[1])],
  );
  if (!result.rows[0]) throw Object.assign(new Error('AFES session expired. Sign in again.'), { status: 401 });
  return { ...result.rows[0], token: match[1] };
}

async function verifyGoogleCredential(credential) {
  requireValue(GOOGLE_CLIENT_ID, 'Google sign in is not configured on the AFES server.');
  if (!credential || credential.length > 20_000) throw Object.assign(new Error('Google credential is invalid.'), { status: 400 });
  const ticket = await oauthClient.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
  const claims = ticket.getPayload();
  if (!claims?.sub || !claims.email || claims.email_verified !== true || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) {
    throw Object.assign(new Error('Google could not verify this account.'), { status: 401 });
  }
  return {
    sub: claims.sub,
    email: String(claims.email).slice(0, 320),
    name: String(claims.name || claims.email).slice(0, 120),
    picture: String(claims.picture || '').slice(0, 2000),
  };
}

async function signInGoogle(body) {
  const profile = await verifyGoogleCredential(String(body.credential || ''));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const account = await client.query(
      `INSERT INTO afes_users(id,google_sub,email,display_name,picture_url)
       VALUES($1,$2,$3,$4,$5)
       ON CONFLICT(google_sub) DO UPDATE SET
         email=EXCLUDED.email, display_name=EXCLUDED.display_name,
         picture_url=EXCLUDED.picture_url, updated_at=now()
       RETURNING id,email,display_name,picture_url`,
      [randomUUID(), profile.sub, profile.email, profile.name, profile.picture],
    );
    const user = account.rows[0];
    await client.query('INSERT INTO afes_wallets(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING', [user.id]);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await client.query(
      'INSERT INTO afes_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,$4)',
      [randomUUID(), user.id, sha256(token), expiresAt],
    );
    await client.query('COMMIT');
    return { user, accessToken: token, expiresAt: expiresAt.toISOString() };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

function verifyPaddleSignature(rawBody, header, secret) {
  requireValue(secret, 'Paddle webhook verification is not configured.');
  const parts = new Map();
  for (const section of String(header || '').split(';')) {
    const index = section.indexOf('=');
    if (index > 0) parts.set(section.slice(0, index).trim(), section.slice(index + 1).trim());
  }
  const timestamp = parts.get('ts');
  const signatures = String(header || '').split(';').map(section => section.trim())
    .filter(section => section.startsWith('h1=')).map(section => section.slice(3));
  if (!timestamp || !/^\d+$/.test(timestamp) || !signatures.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}:${rawBody.toString('utf8')}`).digest();
  return signatures.some(value => {
    if (!/^[a-f0-9]{64}$/i.test(value)) return false;
    const supplied = Buffer.from(value, 'hex');
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  });
}

function publicCreditPacks() {
  const creditMap = priceCreditMap();
  try {
    const packs = JSON.parse(process.env.PADDLE_CREDIT_PACKS_JSON || '[]');
    if (!Array.isArray(packs)) return [];
    return packs.flatMap(pack => {
      const priceId = String(pack?.priceId || '');
      const credits = String(pack?.credits || '');
      const name = String(pack?.name || '').trim().slice(0, 60);
      if (!Object.hasOwn(creditMap, priceId) || String(creditMap[priceId]) !== credits || !name) return [];
      return [{ priceId, name, credits }];
    });
  } catch { return []; }
}

function walletPurchasesEnabled() {
  return WALLET_USAGE_IMPLEMENTED
    && process.env.AFES_WALLET_PURCHASES_ENABLED === 'true'
    && process.env.AFES_INFERENCE_ENABLED === 'true'
    && Boolean(process.env.PADDLE_API_KEY && process.env.PADDLE_WEBHOOK_SECRET);
}

async function paddleRequest(endpoint, body) {
  const apiKey = requireValue(process.env.PADDLE_API_KEY, 'Paddle checkout is not configured on the AFES server.');
  const response = await fetch(`${PADDLE_API_BASE}${endpoint}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('Paddle API request failed:', response.status, result?.error?.code || 'provider_error');
    throw Object.assign(new Error('Paddle could not create checkout. Check the Paddle configuration.'), { status: 502 });
  }
  return result.data;
}

async function createCheckout(user, body) {
  if (!walletPurchasesEnabled()) {
    throw Object.assign(new Error('AFES Credits belum tersedia. Pembelian dibuka setelah layanan AI dan harga pemakaian siap.'), { status: 503 });
  }
  const priceId = String(body.priceId || '');
  const creditMap = priceCreditMap();
  if (!Object.hasOwn(creditMap, priceId)) throw Object.assign(new Error('That AFES plan is not available.'), { status: 400 });
  const transaction = await paddleRequest('/transactions', {
    items: [{ price_id: priceId, quantity: 1 }],
    collection_mode: 'automatic',
    custom_data: { afes_user_id: user.id },
  });
  if (!transaction?.checkout?.url || !transaction?.id) {
    throw Object.assign(new Error('Paddle did not return a checkout link. Check the default payment link in Paddle.'), { status: 502 });
  }
  return { checkoutUrl: transaction.checkout.url, transactionId: transaction.id };
}

async function recordPaddleEvent(event) {
  const type = String(event?.event_type || '');
  const data = event?.data || {};
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const insertedEvent = await client.query(
      'INSERT INTO afes_paddle_events(event_id,event_type) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING event_id',
      [String(event.event_id || ''), type],
    );
    if (!insertedEvent.rowCount) { await client.query('COMMIT'); return; }

    if (type === 'transaction.completed') {
      const transactionId = String(data.id || '');
      const items = Array.isArray(data.items) ? data.items : [];
      let userId = String(data.custom_data?.afes_user_id || '');
      const subscriptionId = data.subscription_id ? String(data.subscription_id) : null;
      if (!userId && subscriptionId) {
        const owner = await client.query('SELECT user_id FROM afes_subscriptions WHERE paddle_subscription_id=$1', [subscriptionId]);
        userId = owner.rows[0]?.user_id || '';
      }
      if (!transactionId || !userId) throw new Error('Paddle transaction is missing its AFES account reference.');
      const creditMap = priceCreditMap();
      let creditTotal = 0n;
      for (const item of items) {
        const priceId = String(item.price_id || item.price?.id || '');
        const unitCredits = creditMap[priceId];
        const quantity = Number(item.quantity || 1);
        if (!unitCredits || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) {
          throw new Error('Paddle transaction includes a price that is not mapped for AFES credits.');
        }
        creditTotal += BigInt(unitCredits) * BigInt(quantity);
      }
      if (creditTotal <= 0n) throw new Error('Paddle transaction has no AFES credit allowance.');

      const account = await client.query('SELECT user_id FROM afes_users WHERE id=$1 FOR UPDATE', [userId]);
      if (!account.rowCount) throw new Error('Paddle transaction references an unknown AFES user.');
      await client.query(
        `INSERT INTO afes_paddle_transactions(paddle_transaction_id,user_id,paddle_subscription_id,credits_granted,status,currency_code,total_amount)
         VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(paddle_transaction_id) DO NOTHING`,
        [transactionId, userId, subscriptionId, creditTotal.toString(), String(data.status || 'completed'), data.currency_code || null, data.details?.totals?.total || null],
      );
      const ledger = await client.query(
        `INSERT INTO afes_wallet_ledger(user_id,idempotency_key,entry_type,delta_credits,balance_after,description,metadata)
         SELECT $1,$2,$3,$4,credit_units+$4,$5,$6::jsonb FROM afes_wallets WHERE user_id=$1
         ON CONFLICT(user_id,idempotency_key) DO NOTHING RETURNING id`,
        [userId, `paddle:${transactionId}`, subscriptionId ? 'subscription_grant' : 'purchase', creditTotal.toString(), 'AFES credits from completed Paddle transaction', JSON.stringify({ transactionId, subscriptionId, currency: data.currency_code || null })],
      );
      if (ledger.rowCount) {
        await client.query('UPDATE afes_wallets SET credit_units=credit_units+$2,updated_at=now() WHERE user_id=$1', [userId, creditTotal.toString()]);
      }
      if (subscriptionId) {
        const priceIds = items.map(item => String(item.price_id || item.price?.id || '')).filter(Boolean);
        await client.query(
          `INSERT INTO afes_subscriptions(paddle_subscription_id,user_id,status,price_ids)
           VALUES($1,$2,'active',$3::jsonb)
           ON CONFLICT(paddle_subscription_id) DO UPDATE SET status='active',price_ids=EXCLUDED.price_ids,updated_at=now()`,
          [subscriptionId, userId, JSON.stringify(priceIds)],
        );
      }
    } else if (type.startsWith('subscription.')) {
      const subscriptionId = String(data.id || '');
      const userId = String(data.custom_data?.afes_user_id || '');
      if (subscriptionId && userId) {
        const priceIds = Array.isArray(data.items) ? data.items.map(item => String(item.price?.id || item.price_id || '')).filter(Boolean) : [];
        await client.query(
          `INSERT INTO afes_subscriptions(paddle_subscription_id,user_id,status,price_ids,current_period_start,current_period_end)
           VALUES($1,$2,$3,$4::jsonb,$5,$6)
           ON CONFLICT(paddle_subscription_id) DO UPDATE SET status=EXCLUDED.status,price_ids=EXCLUDED.price_ids,
           current_period_start=EXCLUDED.current_period_start,current_period_end=EXCLUDED.current_period_end,updated_at=now()`,
          [subscriptionId, userId, String(data.status || type.slice('subscription.'.length)), JSON.stringify(priceIds), data.current_billing_period?.starts_at || null, data.current_billing_period?.ends_at || null],
        );
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

async function route(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/health') {
    const database = await pool.query('SELECT 1 AS ok');
    return json(res, 200, {
      ok: database.rows[0]?.ok === 1,
      googleConfigured: Boolean(GOOGLE_CLIENT_ID),
      paddleConfigured: Boolean(process.env.PADDLE_API_KEY && process.env.PADDLE_WEBHOOK_SECRET),
      inferenceEnabled: process.env.AFES_INFERENCE_ENABLED === 'true',
    });
  }
  if (req.method === 'POST' && url.pathname === '/v1/auth/google') {
    return json(res, 200, await signInGoogle(await readJson(req)));
  }
  if (req.method === 'GET' && url.pathname === '/v1/me') {
    const user = await requireUser(req);
    return json(res, 200, { user: { id: user.id, email: user.email, name: user.display_name, picture: user.picture_url } });
  }
  if (req.method === 'GET' && url.pathname === '/v1/billing/config') {
    return json(res, 200, {
      purchasesEnabled: walletPurchasesEnabled(),
      packs: publicCreditPacks(),
    });
  }
  if (req.method === 'POST' && url.pathname === '/v1/auth/logout') {
    const user = await requireUser(req);
    await pool.query('UPDATE afes_sessions SET revoked_at=now() WHERE token_hash=$1 AND user_id=$2', [sha256(user.token), user.id]);
    return json(res, 200, { signedOut: true });
  }
  if (req.method === 'GET' && url.pathname === '/v1/wallet') {
    const user = await requireUser(req);
    const [wallet, ledger] = await Promise.all([
      pool.query('SELECT credit_units FROM afes_wallets WHERE user_id=$1', [user.id]),
      pool.query('SELECT id,entry_type,delta_credits,balance_after,description,created_at FROM afes_wallet_ledger WHERE user_id=$1 ORDER BY id DESC LIMIT 50', [user.id]),
    ]);
    return json(res, 200, { creditUnits: String(wallet.rows[0]?.credit_units || 0), entries: ledger.rows });
  }
  if (req.method === 'POST' && url.pathname === '/v1/billing/checkout') {
    const user = await requireUser(req);
    return json(res, 201, await createCheckout(user, await readJson(req)));
  }
  if (req.method === 'POST' && url.pathname === '/v1/webhooks/paddle') {
    const raw = await readRawBody(req, 2_000_000);
    if (!verifyPaddleSignature(raw, req.headers['paddle-signature'], process.env.PADDLE_WEBHOOK_SECRET)) {
      throw Object.assign(new Error('Invalid Paddle webhook signature.'), { status: 401 });
    }
    let event;
    try { event = JSON.parse(raw.toString('utf8')); }
    catch { throw Object.assign(new Error('Invalid Paddle webhook body.'), { status: 400 }); }
    await recordPaddleEvent(event);
    return json(res, 200, { received: true });
  }
  return json(res, 404, { error: 'Cloud API route not found.' });
}

const server = http.createServer(async (req, res) => {
  const originAllowed = setCors(req, res);
  if (!originAllowed) return json(res, 403, { error: 'Origin is not allowed.' });
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  try {
    const url = new URL(req.url, 'http://localhost');
    await route(req, res, url);
  } catch (error) {
    const status = Number(error?.status || 500);
    if (status >= 500) console.error('AFES Cloud request failed:', error?.message || 'unknown error');
    json(res, status, { error: status >= 500 ? 'AFES Cloud could not complete this request.' : error.message });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`AFES Cloud listening on port ${PORT}`);
  if (!GOOGLE_CLIENT_ID) console.warn('GOOGLE_CLIENT_ID is not configured.');
});

async function shutdown() {
  server.close(async () => { await pool.end(); process.exit(0); });
  setTimeout(() => process.exit(1), 5_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
