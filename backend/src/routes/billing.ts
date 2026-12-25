import { Router, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../services/db';
import { authenticateToken, AuthRequest } from '../middleware/auth';

const router = Router();
const PAID_PLANS = ['STUDENT', 'STUDENT_PRO', 'ORGANISATION', 'GLOBAL_GROWTH', 'GROWTH', 'ENTERPRISE', 'PRO'];

const DODO_API_KEY = process.env.DODO_PAYMENTS_API_KEY?.trim() || '';
const DODO_WEBHOOK_SECRET = process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim() || '';
const DODO_ENVIRONMENT =
  process.env.DODO_ENVIRONMENT?.trim() ||
  (DODO_API_KEY.startsWith('dodo_live_') ? 'live_mode' : 'test_mode');
const DODO_API_BASE =
  DODO_ENVIRONMENT === 'live_mode'
    ? 'https://live.dodopayments.com'
    : 'https://test.dodopayments.com';

const DODO_PRODUCT_IDS: Record<string, string> = {
  STUDENT: process.env.DODO_PRODUCT_STUDENT?.trim() || '',
  STUDENT_PRO: process.env.DODO_PRODUCT_STUDENT_PRO?.trim() || '',
  ORGANISATION: process.env.DODO_PRODUCT_ORGANISATION?.trim() || '',
  GLOBAL_GROWTH: process.env.DODO_PRODUCT_GLOBAL_GROWTH?.trim() || '',
  GROWTH: process.env.DODO_PRODUCT_GLOBAL_GROWTH?.trim() || '',
  ENTERPRISE: process.env.DODO_PRODUCT_ENTERPRISE?.trim() || '',
};

function resolveFrontendUrl(req: AuthRequest): string {
  const envUrl = process.env.FRONTEND_URL?.trim();
  if (envUrl) return envUrl.replace(/\/$/, '');
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.startsWith('http')) return origin.replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

function isOwnerUser(user?: AuthRequest['user']): boolean {
  if (!user) return false;
  const founderEmail = (process.env.FOUNDER_EMAIL || 'mayankacharya0701@gmail.com').trim().toLowerCase();
  return (
    user.role === 'SUPER_ADMIN' ||
    String(user.email || '').trim().toLowerCase() === founderEmail
  );
}

// 0. Get Payment Gateway & UPI Configuration
router.get('/payment-config', async (_req, res: Response) => {
  return res.json({
    upiId: process.env.UPI_ID || process.env.OWNER_UPI_ID || '30062006@cnrb',
    upiName: process.env.UPI_NAME || process.env.OWNER_UPI_NAME || 'MAYANK KUMAR ACHARYA',
    razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
    razorpayEnabled: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    dodoEnabled: Boolean(DODO_API_KEY),
    dodoEnvironment: DODO_ENVIRONMENT,
    dodoConfiguredPlans: Object.keys(DODO_PRODUCT_IDS).filter((k) => Boolean(DODO_PRODUCT_IDS[k])),
    isProduction: process.env.NODE_ENV === 'production',
  });
});

const PLAN_CATALOG: Record<string, { label: string; usdCents: number; inrPaise: number; noraMinutes: number; desc: string }> = {
  STUDENT:       { label: 'TalentAI Student Pass (Monthly)',    usdCents: 500,   inrPaise: 19900,  noraMinutes: 30,   desc: '4,000+ LeetCode DSA, 1v1 Arena, 5 Nora AI Mock Interviews/mo, Multi-language UI' },
  STUDENT_PRO:   { label: 'TalentAI Student Pro (Monthly)',     usdCents: 1200,  inrPaise: 49900,  noraMinutes: 180,  desc: 'Unlimited Nora AI Mock Coach, Resume Behavioral Drills, Multilingual Interview Prep' },
  ORGANISATION:  { label: 'TalentAI Starter Org (Monthly)',     usdCents: 2900,  inrPaise: 199900, noraMinutes: 60,   desc: 'Full Hiring Suite, AI Video Proctoring, 60 Nora AI Voice Mins/mo, 2 Languages' },
  GLOBAL_GROWTH: { label: 'TalentAI Global Growth (Monthly)',   usdCents: 7900,  inrPaise: 599900, noraMinutes: 300,  desc: '300 Nora AI Voice Mins/mo, 10+ Languages, Cross-Language Recruiter Reports, Nora Copilot' },
  GROWTH:        { label: 'TalentAI Global Growth (Monthly)',   usdCents: 7900,  inrPaise: 599900, noraMinutes: 300,  desc: '300 Nora AI Voice Mins/mo, 10+ Languages, Cross-Language Recruiter Reports, Nora Copilot' },
  ENTERPRISE:    { label: 'TalentAI Enterprise Agency (Monthly)',usdCents: 24900, inrPaise: 1999900,noraMinutes: 1500, desc: '1,500+ Nora AI Mins/mo, Neural HD Voices, RTL Languages, Custom Branding' },
};

async function syncCompanyNoraQuota(companyId: string | null | undefined, plan: string) {
  if (!companyId) return;
  const meta = PLAN_CATALOG[plan];
  if (!meta) return;
  await prisma.company.update({
    where: { id: companyId },
    data: { noraMinutesLimit: meta.noraMinutes },
  }).catch(() => {});
}

// 3a. Create International Dodo Payments Checkout Session ($0/mo Merchant of Record)
router.post('/create-dodo-session', authenticateToken, async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId;
  const userEmail = req.user?.email || 'customer@talentai.com';
  const userName = req.user?.email?.split('@')[0] || 'TalentAI Customer';
  const { plan } = req.body;

  if (!PLAN_CATALOG[plan]) {
    return res.status(400).json({ error: 'Invalid plan selected' });
  }

  const planMeta = PLAN_CATALOG[plan];
  const priceInCents = planMeta.usdCents;
  const planName = planMeta.label;
  const productId = DODO_PRODUCT_IDS[plan];

  try {
    if (DODO_API_KEY) {
      if (!productId) {
        return res.status(503).json({
          error: `Dodo Product ID is missing for ${plan}. Set DODO_PRODUCT_${plan} in backend environment variables.`,
        });
      }

      const frontendUrl = resolveFrontendUrl(req);
      const dodoRes = await fetch(`${DODO_API_BASE}/checkouts`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${DODO_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          product_cart: [{ product_id: productId, quantity: 1 }],
          customer: {
            email: userEmail,
            name: userName,
          },
          metadata: {
            companyId: companyId || 'student-workspace',
            plan,
            userId: req.user?.id || '',
          },
          return_url: `${frontendUrl}/?tab=billing&dodo_return=true&plan=${plan}`,
        }),
      });

      const dodoData: any = await dodoRes.json();
      if (!dodoRes.ok || !dodoData.checkout_url) {
        throw new Error(dodoData.message || dodoData.error || 'Dodo Payments checkout creation failed');
      }

      return res.json({
        success: true,
        url: dodoData.checkout_url,
        sessionId: dodoData.session_id,
        isLive: true,
      });
    }

    if (process.env.NODE_ENV === 'production') {
      return res.status(503).json({
        error: 'International checkout requires DODO_PAYMENTS_API_KEY to be configured on the server.',
      });
    }

    // Local sandbox fallback only when DODO_PAYMENTS_API_KEY is unset in development
    const sessionId = `cks_sandbox_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    return res.json({
      success: true,
      sessionId,
      amount: priceInCents,
      currency: 'usd',
      plan,
      planName,
      isLive: false,
    });
  } catch (error: any) {
    console.error('Dodo session creation error:', error);
    return res.status(500).json({ error: error.message || 'Failed to initialize Dodo Payments session' });
  }
});

// 3b. Confirm Dodo Payment (Verifies payment/subscription/checkout session server-side via Dodo REST API)
router.post('/confirm-dodo-payment', authenticateToken, async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId;
  const userId = req.user?.id;
  const { plan, sessionId, paymentId, subscriptionId } = req.body;

  if (!plan || !PLAN_CATALOG[plan]) {
    return res.status(400).json({ error: 'Valid plan is required' });
  }

  const refId = String(subscriptionId || paymentId || sessionId || '').trim();
  if (!refId) {
    return res.status(400).json({ error: 'Dodo sessionId, paymentId, or subscriptionId is required' });
  }

  try {
    // Idempotency guard (also handles cases where webhook activated before redirect returned)
    const possibleIds = [refId, paymentId, subscriptionId, sessionId].filter(Boolean) as string[];
    const existing = await prisma.subscription.findFirst({
      where: { stripeSubscriptionId: { in: possibleIds }, status: 'ACTIVE' },
    });
    if (existing) {
      return res.json({
        success: true,
        alreadyActivated: true,
        message: `Your ${PLAN_CATALOG[existing.plan]?.label || existing.plan} is ACTIVE.`,
        subscription: existing,
      });
    }

    let verifiedPlan = plan;
    let verifiedCustomerId = userId ? `cus_dodo_${userId.slice(0, 8)}` : `cus_dodo_${Date.now()}`;
    let paymentMode = 'DODO_SANDBOX';

    if (DODO_API_KEY) {
      let verifiedObj: any = null;
      if (paymentId) {
        const r = await fetch(`${DODO_API_BASE}/payments/${encodeURIComponent(String(paymentId))}`, {
          headers: { 'Authorization': `Bearer ${DODO_API_KEY}` },
        });
        verifiedObj = await r.json();
        if (!r.ok || verifiedObj.status !== 'succeeded') {
          return res.status(402).json({ error: 'Dodo payment has not succeeded yet.' });
        }
      } else if (subscriptionId) {
        const r = await fetch(`${DODO_API_BASE}/subscriptions/${encodeURIComponent(String(subscriptionId))}`, {
          headers: { 'Authorization': `Bearer ${DODO_API_KEY}` },
        });
        verifiedObj = await r.json();
        if (!r.ok || verifiedObj.status !== 'active') {
          return res.status(402).json({ error: 'Dodo subscription is not active yet.' });
        }
      } else {
        const r = await fetch(`${DODO_API_BASE}/checkouts/${encodeURIComponent(String(sessionId))}`, {
          headers: { 'Authorization': `Bearer ${DODO_API_KEY}` },
        });
        const cs: any = await r.json();
        if (!r.ok || cs.payment_status !== 'succeeded') {
          return res.status(402).json({ error: 'Dodo checkout session has not been paid yet.' });
        }
        verifiedObj = cs;
        if (cs.payment_id) {
          const pr = await fetch(`${DODO_API_BASE}/payments/${encodeURIComponent(String(cs.payment_id))}`, {
            headers: { 'Authorization': `Bearer ${DODO_API_KEY}` },
          });
          if (pr.ok) verifiedObj = await pr.json();
        }
      }

      if (verifiedObj?.metadata?.userId && userId && verifiedObj.metadata.userId !== userId) {
        return res.status(403).json({ error: 'Checkout does not belong to the authenticated user.' });
      }
      if (verifiedObj?.metadata?.plan && PLAN_CATALOG[verifiedObj.metadata.plan]) {
        verifiedPlan = verifiedObj.metadata.plan;
      }
      if (verifiedObj?.customer?.customer_id) {
        verifiedCustomerId = verifiedObj.customer.customer_id;
      }
      paymentMode = 'LIVE_DODO';
    } else if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({ error: 'Live Dodo Payments verification is required in production.' });
    } else if (!refId.startsWith('cks_sandbox_')) {
      return res.status(400).json({ error: 'Invalid Dodo sandbox session identifier.' });
    }

    const sub = await prisma.subscription.create({
      data: {
        companyId: companyId || 'student-workspace',
        userId: userId || null,
        plan: verifiedPlan,
        stripeSubscriptionId: refId,
        stripeCustomerId: verifiedCustomerId,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: 'DODO_PAYMENT_VERIFIED',
          details: `Activated ${verifiedPlan} via ${paymentMode} (Ref: ${refId})`,
        },
      });
    }

    if (req.user?.role !== 'STUDENT') {
      await syncCompanyNoraQuota(companyId, verifiedPlan);
    }

    return res.json({
      success: true,
      message: `Payment verified via Dodo Payments! Your ${PLAN_CATALOG[verifiedPlan]?.label || verifiedPlan} is now ACTIVE.`,
      subscription: sub,
    });
  } catch (error: any) {
    console.error('Confirm Dodo payment error:', error);
    return res.status(500).json({ error: error.message || 'Failed to verify Dodo payment' });
  }
});

// 3c. Dodo Payments Standard Webhooks Receiver (subscription.active / payment.succeeded / renewals)
router.post('/dodo-webhook', async (req: AuthRequest, res: Response) => {
  if (!DODO_WEBHOOK_SECRET) {
    return res.status(503).json({ error: 'DODO_PAYMENTS_WEBHOOK_KEY is not configured.' });
  }

  const webhookId = req.headers['webhook-id'] as string | undefined;
  const webhookTimestamp = req.headers['webhook-timestamp'] as string | undefined;
  const webhookSignature = req.headers['webhook-signature'] as string | undefined;

  if (!webhookId || !webhookTimestamp || !webhookSignature) {
    return res.status(401).json({ error: 'Missing Standard Webhooks verification headers' });
  }

  const tsNum = Number(webhookTimestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return res.status(401).json({ error: 'Webhook timestamp outside 5-minute tolerance window' });
  }

  const rawBody = (req as any).rawBody
    ? (req as any).rawBody.toString('utf8')
    : JSON.stringify(req.body);
  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const cleanSecret = DODO_WEBHOOK_SECRET.startsWith('whsec_')
    ? DODO_WEBHOOK_SECRET.slice(6)
    : DODO_WEBHOOK_SECRET;
  const keyBytes = Buffer.from(cleanSecret, 'base64');
  const expectedSig = crypto.createHmac('sha256', keyBytes).update(signedContent).digest('base64');
  const expBuf = Buffer.from(expectedSig);

  const signatures = webhookSignature.split(/\s+/).map((entry) => {
    const [, sig] = entry.split(',');
    return sig || '';
  });
  const isValid = signatures.some((sig) => {
    const sigBuf = Buffer.from(sig);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  });

  if (!isValid) {
    return res.status(401).json({ error: 'Invalid Dodo webhook signature' });
  }

  try {
    const event = typeof req.body === 'object' && req.body ? req.body : JSON.parse(rawBody);
    const eventType: string = event?.type || '';
    const data: any = event?.data || {};

    if (eventType === 'subscription.active' || eventType === 'subscription.renewed' || eventType === 'payment.succeeded') {
      const refId = String(data.subscription_id || data.payment_id || webhookId);
      const plan = PLAN_CATALOG[data?.metadata?.plan] ? data.metadata.plan : 'GLOBAL_GROWTH';
      const userId = data?.metadata?.userId || null;
      const companyId = data?.metadata?.companyId || 'student-workspace';
      const customerId = data?.customer?.customer_id || `cus_dodo_${Date.now()}`;

      const existing = await prisma.subscription.findFirst({
        where: { stripeSubscriptionId: refId, status: 'ACTIVE' },
      });

      if (!existing) {
        await prisma.subscription.create({
          data: {
            companyId,
            userId,
            plan,
            stripeSubscriptionId: refId,
            stripeCustomerId: customerId,
            status: 'ACTIVE',
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          },
        });
        if (companyId && companyId !== 'student-workspace') {
          await syncCompanyNoraQuota(companyId, plan);
        }
      }
    }

    return res.status(200).json({ received: true });
  } catch (err: any) {
    console.error('Dodo webhook processing error:', err);
    return res.status(500).json({ error: 'Webhook processing error' });
  }
});

// 1. Create Razorpay Order
router.post('/create-razorpay-order', authenticateToken, async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId;
  const { plan } = req.body;

  if (!PLAN_CATALOG[plan]) {
    return res.status(400).json({ error: 'Invalid plan selected' });
  }

  try {
    const amount = PLAN_CATALOG[plan].inrPaise;
    const receipt = `rcpt_${Date.now()}_${companyId ? companyId.slice(0, 5) : 'student'}`;

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    // Real Razorpay Order if keys are provided
    if (keyId && keySecret) {
      try {
        const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${basicAuth}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount,
            currency: 'INR',
            receipt,
          }),
        });

        const rzpData: any = await rzpResponse.json();
        if (rzpData.id) {
          return res.json({
            success: true,
            orderId: rzpData.id,
            amount,
            currency: 'INR',
            keyId,
            plan,
            receipt,
            isLive: true,
          });
        }
      } catch (rzpErr) {
        console.error('Razorpay API error, falling back:', rzpErr);
      }
    }

    // Direct UPI & local simulation fallback
    const mockOrderId = `order_${Math.random().toString(36).substring(2, 15)}`;
    return res.json({
      success: true,
      orderId: mockOrderId,
      amount,
      currency: 'INR',
      keyId: keyId || 'rzp_test_mockKey123',
      plan,
      receipt,
      isLive: false,
      upiId: process.env.OWNER_UPI_ID || 'talentai.payments@okaxis',
      upiName: process.env.OWNER_UPI_NAME || 'TalentAI Education',
    });
  } catch (error) {
    console.error('Razorpay order error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// 1b. Direct UPI Payment Submission (Enforces valid 12-char UTR + duplicate prevention + manual review queue)
router.post('/submit-upi-payment', authenticateToken, async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId;
  const userId = req.user?.id;
  const { plan, utrNumber, senderUpi } = req.body;

  if (!plan || !PLAN_CATALOG[plan]) {
    return res.status(400).json({ error: 'Valid plan is required' });
  }

  const cleanUtr = String(utrNumber || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{10,22}$/.test(cleanUtr)) {
    return res.status(400).json({
      error: 'Please enter a valid 10–22 character alphanumeric UPI UTR / Transaction Reference ID.',
    });
  }

  try {
    const utrKey = `upi_${cleanUtr}`;
    const duplicate = await prisma.subscription.findFirst({
      where: { stripeSubscriptionId: utrKey },
    });
    if (duplicate) {
      return res.status(409).json({
        error: 'This UTR / Transaction reference has already been submitted.',
      });
    }

    // Manual UTR transfers require founder/bank confirmation (never auto-unlocked in production)
    const status = 'PENDING_VERIFICATION';
    const sub = await prisma.subscription.create({
      data: {
        companyId: companyId || 'student-workspace',
        userId: userId || null,
        plan,
        stripeSubscriptionId: utrKey,
        stripeCustomerId: senderUpi ? `upi_${String(senderUpi).trim()}` : `upi_user_${Date.now()}`,
        status,
        expiresAt: null,
      },
    });

    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: 'UPI_PAYMENT_PENDING_VERIFICATION',
          details: `Submitted ${plan} manual UPI payment (UTR: ${cleanUtr}) awaiting bank verification`,
        },
      });
    }

    return res.json({
      success: true,
      pendingVerification: true,
      message: `UTR ${cleanUtr} received! Your ${PLAN_CATALOG[plan].label} upgrade is queued for bank verification (usually verified within minutes—or use Razorpay UPI for instant automated activation).`,
      subscription: sub,
    });
  } catch (error) {
    console.error('UPI submit error:', error);
    return res.status(500).json({ error: 'Failed to process UPI payment' });
  }
});

// 1c. Founder/Owner endpoints to inspect and approve/reject manual UPI UTR claims & all payment records
router.get('/admin/upi-requests', authenticateToken, async (req: AuthRequest, res: Response) => {
  if (!isOwnerUser(req.user)) {
    return res.status(403).json({ error: 'Founder / Super Admin access required' });
  }
  try {
    const subs = await prisma.subscription.findMany({
      where: {
        OR: [
          { stripeSubscriptionId: { not: null } },
          { userId: { not: null } },
          { status: { in: ['PENDING_VERIFICATION', 'REJECTED'] } },
        ],
      },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        company: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const requests = subs.map((s) => {
      const meta = PLAN_CATALOG[s.plan];
      const rawRef = String(s.stripeSubscriptionId || '');
      const rawCust = String(s.stripeCustomerId || '');
      const paymentMethod = rawRef.startsWith('upi_')
        ? 'UPI QR'
        : rawRef.startsWith('pay_')
        ? 'Razorpay'
        : rawRef.startsWith('cks_') || rawRef.startsWith('sub_')
        ? 'Dodo Payments'
        : 'Manual / Direct';
      const utrNumber = rawRef.startsWith('upi_') ? rawRef.slice(4) : (rawRef || s.id.slice(-8));
      const payerUpi = rawCust.startsWith('upi_') && !rawCust.startsWith('upi_user_')
        ? rawCust.slice(4)
        : (rawCust && !rawCust.startsWith('upi_user_') ? rawCust : '—');
      const amountInr = Math.round((meta?.inrPaise || 0) / 100);
      return {
        id: s.id,
        status: s.status,
        plan: s.plan,
        planLabel: meta?.label || s.plan,
        amountInr,
        utrNumber,
        payerUpi,
        paymentMethod,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        user: s.user,
        company: s.company,
      };
    });

    const counts = {
      pendingCount: requests.filter((r) => r.status === 'PENDING_VERIFICATION').length,
      approvedCount: requests.filter((r) => r.status === 'ACTIVE').length,
      rejectedCount: requests.filter((r) => r.status === 'REJECTED').length,
      totalCount: requests.length,
      approvedRevenueInr: requests
        .filter((r) => r.status === 'ACTIVE')
        .reduce((sum, r) => sum + (r.amountInr || 0), 0),
    };

    return res.json({ requests, counts });
  } catch (error) {
    console.error('Admin UPI requests error:', error);
    return res.status(500).json({ error: 'Failed to load payment requests' });
  }
});

router.get('/pending-upi', authenticateToken, async (req: AuthRequest, res: Response) => {
  if (!isOwnerUser(req.user)) {
    return res.status(403).json({ error: 'Founder / Super Admin access required' });
  }
  try {
    const pending = await prisma.subscription.findMany({
      where: { status: 'PENDING_VERIFICATION' },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        company: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ pending });
  } catch (error) {
    console.error('List pending UPI error:', error);
    return res.status(500).json({ error: 'Failed to load pending UPI requests' });
  }
});

router.post('/approve-upi/:id', authenticateToken, async (req: AuthRequest, res: Response) => {
  if (!isOwnerUser(req.user)) {
    return res.status(403).json({ error: 'Founder / Super Admin access required' });
  }
  const { id } = req.params;
  const { approve = true } = req.body;

  try {
    const existing = await prisma.subscription.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Subscription claim not found' });

    const updated = await prisma.subscription.update({
      where: { id },
      data: approve
        ? { status: 'ACTIVE', expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) }
        : { status: 'REJECTED' },
    });

    if (approve && existing.userId) {
      const ownerTarget = await prisma.user.findUnique({ where: { id: existing.userId } });
      if (ownerTarget && ownerTarget.role !== 'STUDENT') {
        await syncCompanyNoraQuota(existing.companyId, existing.plan);
      }
    }

    if (req.user?.id) {
      await prisma.auditLog.create({
        data: {
          userId: req.user.id,
          action: approve ? 'UPI_PAYMENT_APPROVED' : 'UPI_PAYMENT_REJECTED',
          details: `${approve ? 'Approved' : 'Rejected'} ${existing.plan} subscription (${existing.stripeSubscriptionId || existing.id})`,
        },
      }).catch(() => {});
    }

    return res.json({
      success: true,
      subscription: updated,
      message: approve ? `Approved ${existing.plan} subscription for 30 days.` : 'Rejected UPI payment claim.',
    });
  } catch (error) {
    console.error('Approve UPI error:', error);
    return res.status(500).json({ error: 'Failed to update UPI claim' });
  }
});

// 2. Verify Razorpay Payment Signature (HMAC-SHA256)
router.post('/verify-razorpay-payment', authenticateToken, async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId;
  const userId = req.user?.id;
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, plan } = req.body;

  if (!plan || !PLAN_CATALOG[plan] || !razorpay_payment_id) {
    return res.status(400).json({ error: 'Valid plan and razorpay_payment_id are required' });
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    return res.status(403).json({ error: 'Razorpay live verification is not configured on this server.' });
  }
  if (!razorpay_order_id || !razorpay_signature) {
    return res.status(400).json({ error: 'razorpay_order_id and razorpay_signature are required' });
  }
  const expectedSig = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');
  const sigBuf = Buffer.from(String(razorpay_signature));
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return res.status(400).json({ error: 'Invalid Razorpay payment signature.' });
  }

  try {
    const existing = await prisma.subscription.findFirst({
      where: { stripeSubscriptionId: razorpay_payment_id, status: 'ACTIVE' },
    });
    if (existing) {
      return res.json({ success: true, alreadyActivated: true, subscription: existing });
    }

    const updatedSub = await prisma.subscription.create({
      data: {
        companyId: companyId || 'student-workspace',
        userId: userId || null,
        plan,
        stripeSubscriptionId: razorpay_payment_id,
        stripeCustomerId: razorpay_order_id || `rzp_cust_${Date.now()}`,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    if (userId) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: 'RAZORPAY_PAYMENT_VERIFIED',
          details: `Subscribed to ${plan} via Razorpay (Payment ID: ${razorpay_payment_id})`,
        },
      });
    }

    if (req.user?.role !== 'STUDENT') {
      await syncCompanyNoraQuota(companyId, plan);
    }

    return res.json({ success: true, message: 'Razorpay payment verified and activated!', subscription: updatedSub });
  } catch (error) {
    console.error('Razorpay verify error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// 3. Retrieve subscription status (isolated per-user for STUDENTs, per-company for Orgs)
router.get('/subscription', authenticateToken, async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId;
  const userId = req.user?.id;
  const isStudent = req.user?.role === 'STUDENT';

  if (!companyId && !userId) {
    return res.status(400).json({ error: 'Authentication context missing' });
  }

  try {
    const subWhere: any = isStudent
      ? { userId: userId! }
      : { companyId: companyId! };

    const [activePaidSub, latestSub, company] = await Promise.all([
      prisma.subscription.findFirst({
        where: {
          ...subWhere,
          status: 'ACTIVE',
          plan: { in: PAID_PLANS },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.subscription.findFirst({
        where: subWhere,
        orderBy: { createdAt: 'desc' },
      }),
      companyId
        ? prisma.company.findUnique({
            where: { id: companyId },
            select: { noraMinutesLimit: true, noraMinutesUsed: true, defaultLanguage: true },
          })
        : null,
    ]);

    const subscription = activePaidSub || latestSub;
    const isPaid = Boolean(activePaidSub) || isOwnerUser(req.user);

    return res.json({
      subscription,
      companyQuota: company,
      isPaid,
      activePlan: activePaidSub?.plan || (isOwnerUser(req.user) ? 'ENTERPRISE' : 'TRIAL'),
    });
  } catch (error) {
    console.error('Get subscription error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
