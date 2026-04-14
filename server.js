/**
 * IQ Test — Stripe Payment Backend
 * ─────────────────────────────────
 * Stack: Node.js + Express + Stripe
 *
 * Setup:
 *   npm install express stripe cors dotenv
 *   node server.js
 *
 * Environment variables (.env):
 *   STRIPE_SECRET_KEY=sk_live_...
 *   STRIPE_WEBHOOK_SECRET=whsec_...
 *   PORT=3001
 */

require('dotenv').config();
const express = require('express');
const stripe  = require('stripe')(process.env.STRIPE_SECRET_KEY);
const cors    = require('cors');

const app  = express();
const PORT = process.env.PORT || 3001;

/* ── Middleware ── */
app.use(cors({ origin: process.env.FRONTEND_URL || '*' }));

// Raw body needed for Stripe webhook verification
app.use('/webhook', express.raw({ type: 'application/json' }));
app.use(express.json());

// Serve the frontend HTML in production
app.use(express.static('public')); // put index.html in /public

/* ══════════════════════════════════════════════
   POST /api/create-payment-intent
   Called by the frontend before Stripe.js confirm
   ══════════════════════════════════════════════ */
app.post('/api/create-payment-intent', async (req, res) => {
  const { email } = req.body;

  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email required.' });
  }

  try {
    // Find or create Stripe customer (for receipts & dedup)
    let customer;
    const existing = await stripe.customers.list({ email, limit: 1 });
    if (existing.data.length > 0) {
      customer = existing.data[0];
    } else {
      customer = await stripe.customers.create({ email });
    }

    // Create a $1.00 PaymentIntent
    const paymentIntent = await stripe.paymentIntents.create({
      amount:   199,          // $1.99 in cents
      currency: 'usd',
      customer: customer.id,
      receipt_email: email,
      description: 'IQ Test — Score Reveal',
      metadata: { product: 'iq_test_reveal', version: '1.0' },
      automatic_payment_methods: { enabled: true }, // covers cards, wallets, etc.
    });

    res.json({ clientSecret: paymentIntent.client_secret });
  } catch (err) {
    console.error('Stripe error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/* ══════════════════════════════════════════════
   POST /webhook
   Handles Stripe events (fulfillment, analytics)
   ══════════════════════════════════════════════ */
app.post('/webhook', (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error('Webhook signature failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  switch (event.type) {
    case 'payment_intent.succeeded': {
      const pi = event.data.object;
      console.log(`✅ Payment succeeded: ${pi.id} | ${pi.receipt_email}`);
      // TODO: log to database, send confirmation email, etc.
      break;
    }
    case 'payment_intent.payment_failed': {
      const pi = event.data.object;
      console.log(`❌ Payment failed: ${pi.id} — ${pi.last_payment_error?.message}`);
      break;
    }
    default:
      console.log(`Unhandled event: ${event.type}`);
  }

  res.json({ received: true });
});

/* ── Health check ── */
app.get('/health', (req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));

app.listen(PORT, () => {
  console.log(`\n🚀 IQ Test server running on http://localhost:${PORT}`);
  console.log(`   Stripe mode: ${process.env.STRIPE_SECRET_KEY?.startsWith('sk_live') ? '🟢 LIVE' : '🟡 TEST'}\n`);
});
