import React, { useState, useEffect } from 'react';
import { 
  CheckCircle2, 
  AlertCircle, 
  QrCode, 
  Copy, 
  Check, 
  ShieldCheck, 
  GraduationCap, 
  Building2, 
  CreditCard,
  Globe,
  Lock,
  Zap,
  ExternalLink,
  Sparkles,
  RefreshCw,
  Crown,
  Clock,
  XCircle,
  Phone
} from 'lucide-react';

interface BillingProps {
  token: string;
  company: any;
  onCompanyUpdate: (updatedCompany: any) => void;
  user?: any;
}

type PlanKey = 'STUDENT' | 'STUDENT_PRO' | 'ORGANISATION' | 'GLOBAL_GROWTH' | 'ENTERPRISE';

const BILLING_TIERS: Array<{
  id: PlanKey;
  name: string;
  inr: number;
  usd: number;
  noraMins: string;
  badge?: string;
  desc: string;
  accent: string;
  forRole: 'STUDENT' | 'ORG';
}> = [
  {
    id: 'STUDENT',
    name: 'Student Pass',
    inr: 199,
    usd: 5,
    noraMins: '30 Nora AI mins',
    desc: '4,000+ LeetCode DSA, 1v1 Arena, 5 Nora AI Mock Interviews/mo, Multi-language UI.',
    accent: 'blue',
    forRole: 'STUDENT',
  },
  {
    id: 'STUDENT_PRO',
    name: 'Student Pro',
    inr: 499,
    usd: 12,
    noraMins: '180 Nora AI mins',
    badge: 'POPULAR',
    desc: 'Unlimited Nora AI Mock Coach, Resume Behavioral Drills & International Prep.',
    accent: 'indigo',
    forRole: 'STUDENT',
  },
  {
    id: 'ORGANISATION',
    name: 'Starter Org',
    inr: 1999,
    usd: 29,
    noraMins: '60 Nora AI mins',
    desc: 'Video proctoring, automated coding judge, candidate pipeline & 2 interview languages.',
    accent: 'purple',
    forRole: 'ORG',
  },
  {
    id: 'GLOBAL_GROWTH',
    name: 'Global Growth',
    inr: 5999,
    usd: 79,
    noraMins: '300 Nora AI mins',
    badge: 'BEST SELLER',
    desc: '10+ International Languages, Neural Nora Voice, Translated Scorecards & Copilot.',
    accent: 'emerald',
    forRole: 'ORG',
  },
  {
    id: 'ENTERPRISE',
    name: 'Enterprise Agency',
    inr: 19999,
    usd: 249,
    noraMins: '1,500+ Nora AI mins',
    desc: 'Custom Nora persona, HD Neural TTS, RTL Arabic support & unlimited seats.',
    accent: 'amber',
    forRole: 'ORG',
  },
];

export default function Billing({ token, company, onCompanyUpdate, user }: BillingProps) {
  const [sub, setSub] = useState<any>(null);
  const [companyQuota, setCompanyQuota] = useState<{ noraMinutesLimit: number; noraMinutesUsed: number; defaultLanguage?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Payment method selector: Domestic UPI vs International Dodo Payments
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'DODO'>('UPI');

  // Payment configuration from backend
  const [paymentConfig, setPaymentConfig] = useState({
    upiId: '30062006@cnrb',
    upiName: 'MAYANK KUMAR ACHARYA',
    razorpayKeyId: '',
    razorpayEnabled: false,
    dodoEnabled: false,
    dodoEnvironment: 'test_mode',
    dodoConfiguredPlans: [] as string[],
    isProduction: false,
  });

  // Selected tier
  const [selectedPlan, setSelectedPlan] = useState<PlanKey>(user?.role === 'STUDENT' ? 'STUDENT_PRO' : 'GLOBAL_GROWTH');

  // Domestic UPI State
  const [utrNumber, setUtrNumber] = useState('');
  const [senderUpi, setSenderUpi] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [submittingUpi, setSubmittingUpi] = useState(false);
  const [submittingRazorpay, setSubmittingRazorpay] = useState(false);
  const [upiSuccess, setUpiSuccess] = useState('');
  const [upiError, setUpiError] = useState('');

  // Dodo Payments International Hosted Checkout State
  const [submittingDodo, setSubmittingDodo] = useState(false);
  const [dodoSuccess, setDodoSuccess] = useState('');
  const [dodoError, setDodoError] = useState('');

  // Founder UPI Verification Queue
  const isOwner =
    user?.role === 'SUPER_ADMIN' ||
    user?.email?.toLowerCase() === 'mayankacharya0701@gmail.com';
  const [pendingUpi, setPendingUpi] = useState<any[]>([]);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const fetchSubscription = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/billing/subscription', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setSub(data.subscription);
      if (data.companyQuota) setCompanyQuota(data.companyQuota);
    } catch (err: any) {
      setError(err.message || 'Failed to load subscription status');
    } finally {
      setLoading(false);
    }
  };

  const fetchPendingUpi = async () => {
    if (!isOwner) return;
    try {
      const res = await fetch('/api/billing/pending-upi', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.pending)) {
        setPendingUpi(data.pending);
      }
    } catch {
      // Ignore silent load errors
    }
  };

  useEffect(() => {
    fetchSubscription();
    if (isOwner) fetchPendingUpi();

    fetch('/api/billing/payment-config')
      .then(r => r.json())
      .then(data => {
        if (data.upiId) {
          setPaymentConfig(prev => ({
            ...prev,
            upiId: data.upiId,
            upiName: data.upiName || prev.upiName,
            razorpayKeyId: data.razorpayKeyId || '',
            razorpayEnabled: Boolean(data.razorpayEnabled),
            dodoEnabled: Boolean(data.dodoEnabled),
            dodoEnvironment: data.dodoEnvironment || 'test_mode',
            dodoConfiguredPlans: Array.isArray(data.dodoConfiguredPlans) ? data.dodoConfiguredPlans : [],
            isProduction: Boolean(data.isProduction),
          }));
        }
      })
      .catch(() => {});

    // Handle redirect return from Dodo Payments Checkout (?tab=billing&dodo_return=true&plan=...&payment_id=...&subscription_id=...&status=...)
    const params = new URLSearchParams(window.location.search);
    const dodoReturn = params.get('dodo_return');
    const paymentId = params.get('payment_id');
    const subscriptionId = params.get('subscription_id');
    const dodoStatus = params.get('status');
    const sessionId = localStorage.getItem('dodo_pending_session') || undefined;
    const returnedPlan = (params.get('plan') as PlanKey) || selectedPlan;

    if (dodoReturn === 'true') {
      setPaymentMethod('DODO');
      if (dodoStatus && dodoStatus !== 'succeeded' && dodoStatus !== 'active') {
        setDodoError(`Payment was not completed (status: ${dodoStatus}). No charge was confirmed.`);
        localStorage.removeItem('dodo_pending_session');
        window.history.replaceState({}, '', window.location.pathname);
      } else if (paymentId || subscriptionId || sessionId) {
        setSubmittingDodo(true);
        fetch('/api/billing/confirm-dodo-payment', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({ plan: returnedPlan, paymentId, subscriptionId, sessionId }),
        })
          .then(async (res) => {
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to verify Dodo checkout');
            setDodoSuccess(data.message || `Payment verified via Dodo Payments! ${returnedPlan} is now ACTIVE.`);
            if (company && onCompanyUpdate) {
              onCompanyUpdate({ ...company, plan: returnedPlan });
            }
            fetchSubscription();
          })
          .catch((err) => {
            setDodoError(err.message || 'Dodo payment verification failed.');
          })
          .finally(() => {
            localStorage.removeItem('dodo_pending_session');
            setSubmittingDodo(false);
            window.history.replaceState({}, '', window.location.pathname);
          });
      }
    }
  }, [token]);

  const handleCopyUpi = () => {
    navigator.clipboard.writeText(paymentConfig.upiId);
    setCopiedUpi(true);
    setTimeout(() => setCopiedUpi(false), 2000);
  };

  // Submit Direct UPI UTR verification
  const handleVerifyUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpiError('');
    setUpiSuccess('');

    const cleanUtr = utrNumber.trim().toUpperCase();
    if (!/^[A-Z0-9]{10,22}$/.test(cleanUtr)) {
      setUpiError('Please enter a valid 10–22 character alphanumeric UPI UTR / Transaction Reference ID.');
      return;
    }

    setSubmittingUpi(true);
    try {
      const res = await fetch('/api/billing/submit-upi-payment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          plan: selectedPlan,
          utrNumber: cleanUtr,
          senderUpi: senderUpi.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Payment verification failed');

      setUtrNumber('');
      setSenderUpi('');
      if (data.pendingVerification) {
        setUpiSuccess(data.message || `UTR ${cleanUtr} received! Pending founder bank verification.`);
      } else {
        setUpiSuccess(`Payment verified! ${selectedPlan} subscription activated successfully.`);
        if (company && onCompanyUpdate) {
          onCompanyUpdate({ ...company, plan: selectedPlan });
        }
      }
      fetchSubscription();
      if (isOwner) fetchPendingUpi();
    } catch (err: any) {
      setUpiError(err.message || 'Payment verification failed. Please check your UTR.');
    } finally {
      setSubmittingUpi(false);
    }
  };

  // Load Razorpay Checkout script dynamically
  const loadRazorpayScript = (): Promise<boolean> => {
    return new Promise((resolve) => {
      if ((window as any).Razorpay) return resolve(true);
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  // Instant Razorpay Checkout (UPI Auto-Verify / Cards / Netbanking)
  const handleRazorpayPayment = async () => {
    setUpiError('');
    setUpiSuccess('');
    setSubmittingRazorpay(true);
    try {
      const orderRes = await fetch('/api/billing/create-razorpay-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ plan: selectedPlan }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok) throw new Error(orderData.error || 'Failed to create Razorpay order');

      if (!orderData.isLive) {
        throw new Error('Razorpay instant checkout is not configured yet. Please scan the UPI QR and submit your 12-digit UTR below.');
      }

      const loaded = await loadRazorpayScript();
      if (!loaded) throw new Error('Could not load Razorpay Checkout SDK.');

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: 'TalentAI',
        description: `${planName} Monthly Subscription`,
        order_id: orderData.orderId,
        prefill: {
          name: user?.name || '',
          email: user?.email || '',
        },
        theme: { color: '#4f46e5' },
        handler: async (response: any) => {
          try {
            const verifyRes = await fetch('/api/billing/verify-razorpay-payment', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
              },
              body: JSON.stringify({
                plan: selectedPlan,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok) throw new Error(verifyData.error || 'Payment signature verification failed');

            setUpiSuccess(verifyData.message || `${planName} activated instantly via Razorpay!`);
            if (company && onCompanyUpdate) {
              onCompanyUpdate({ ...company, plan: selectedPlan });
            }
            fetchSubscription();
          } catch (verifyErr: any) {
            setUpiError(verifyErr.message || 'Razorpay verification failed.');
          }
        },
      };

      const rzp = new (window as any).Razorpay(options);
      rzp.open();
    } catch (err: any) {
      setUpiError(err.message || 'Razorpay initialization failed.');
    } finally {
      setSubmittingRazorpay(false);
    }
  };

  // Owner action: Approve or Reject manual UPI UTR claim
  const handleApproveUpi = async (id: string, approve: boolean) => {
    setApprovingId(id);
    try {
      const res = await fetch(`/api/billing/approve-upi/${id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ approve }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Approval action failed');
      setUpiSuccess(data.message || 'Updated UPI claim.');
      fetchPendingUpi();
      fetchSubscription();
    } catch (err: any) {
      setUpiError(err.message || 'Failed to update UPI claim.');
    } finally {
      setApprovingId(null);
    }
  };

  // Redirect to Dodo Payments Hosted Checkout (or Sandbox test confirmation when DODO_PAYMENTS_API_KEY is unset in dev)
  const handleDodoCheckout = async () => {
    setDodoError('');
    setDodoSuccess('');
    setSubmittingDodo(true);
    try {
      const res = await fetch('/api/billing/create-dodo-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ plan: selectedPlan }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to initialize Dodo checkout');

      if (data.url && data.isLive) {
        if (data.sessionId) localStorage.setItem('dodo_pending_session', data.sessionId);
        window.location.href = data.url;
        return;
      }

      // Development Sandbox fallback
      const confirmRes = await fetch('/api/billing/confirm-dodo-payment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          plan: selectedPlan,
          sessionId: data.sessionId,
        }),
      });

      const confirmData = await confirmRes.json();
      if (!confirmRes.ok) throw new Error(confirmData.error || 'Dodo sandbox confirmation failed');

      setDodoSuccess(confirmData.message || `Dodo Sandbox Checkout confirmed! ${planName} is now ACTIVE.`);
      if (company && onCompanyUpdate) {
        onCompanyUpdate({ ...company, plan: selectedPlan });
      }
      fetchSubscription();
    } catch (err: any) {
      setDodoError(err.message || 'Payment processing failed. Please try again.');
    } finally {
      setSubmittingDodo(false);
    }
  };

  const activeTier = BILLING_TIERS.find(t => t.id === selectedPlan) || BILLING_TIERS[0];
  const domesticPrice = activeTier.inr;
  const intlPriceUsd = activeTier.usd;
  const planName = activeTier.name;

  const upiUri = `upi://pay?pa=${encodeURIComponent(paymentConfig.upiId)}&pn=${encodeURIComponent(paymentConfig.upiName)}&am=${domesticPrice}&cu=INR&tn=${encodeURIComponent(selectedPlan + ' Plan')}`;
  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}`;

  const isSubscriptionActive = sub?.status === 'ACTIVE';
  const isSubscriptionPending = sub?.status === 'PENDING_VERIFICATION';

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto w-full font-sans space-y-6">
      
      {/* ── Page Header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-[var(--border)]">
        <div>
          <h1 className="text-2xl font-black text-[var(--text-primary)] tracking-tight">
            Subscription &amp; Payments
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Choose your plan and pay securely via Domestic UPI (0% fee) or International Dodo Payments (Cards &amp; Apple Pay).
          </p>
        </div>

        {isSubscriptionActive && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 text-xs font-bold shrink-0 self-start md:self-auto">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Active Plan: {sub?.plan}</span>
          </div>
        )}
        {!isSubscriptionActive && isSubscriptionPending && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-500 text-xs font-bold shrink-0 self-start md:self-auto">
            <Clock className="w-4 h-4 text-amber-500" />
            <span>Pending Bank Verification: {sub?.plan}</span>
          </div>
        )}
      </div>

      {/* ── Nora AI Voice Quota Meter ── */}
      {companyQuota && (
        <div className="p-4 rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-indigo-500 shrink-0" />
            <div>
              <p className="text-xs font-extrabold text-[var(--text-primary)]">
                Nora AI Multilingual Voice Quota
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Used {companyQuota.noraMinutesUsed} of {companyQuota.noraMinutesLimit} monthly AI interview minutes
              </p>
            </div>
          </div>
          <div className="w-full sm:w-48 h-2.5 rounded-full bg-[var(--bg-primary)] overflow-hidden border border-[var(--border)]">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-blue-500"
              style={{ width: `${Math.min(100, Math.round((companyQuota.noraMinutesUsed / Math.max(1, companyQuota.noraMinutesLimit)) * 100))}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ── 1. Multi-Tier Global Plan Selector ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {BILLING_TIERS.map((tier) => {
          const isSelected = selectedPlan === tier.id;
          return (
            <button
              key={tier.id}
              type="button"
              onClick={() => setSelectedPlan(tier.id)}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer relative overflow-hidden flex flex-col justify-between ${
                isSelected
                  ? 'border-indigo-500 bg-indigo-500/[0.09] ring-2 ring-indigo-500/25 shadow-md'
                  : 'border-[var(--border)] bg-[var(--bg-card)] hover:border-indigo-500/40'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-white ${tier.forRole === 'STUDENT' ? 'bg-blue-600' : 'bg-purple-600'}`}>
                      {tier.forRole === 'STUDENT' ? <GraduationCap className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
                    </div>
                    <span className="font-extrabold text-sm text-[var(--text-primary)]">{tier.name}</span>
                  </div>
                  {tier.badge && (
                    <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                      {tier.badge}
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-1.5 mb-2">
                  <span className="text-xl font-black text-[var(--brand)]">
                    {paymentMethod === 'UPI' ? `₹${tier.inr.toLocaleString('en-IN')}` : `$${tier.usd}`}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">/mo</span>
                  <span className="ml-auto text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-400">
                    {tier.noraMins}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                {tier.desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* ── 2. Payment Gateway Mode Switcher ── */}
      <div className="flex rounded-xl p-1 bg-[var(--bg-card)] border border-[var(--border)]">
        <button
          type="button"
          onClick={() => setPaymentMethod('UPI')}
          className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            paymentMethod === 'UPI'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <QrCode className="w-4 h-4" />
          <span>🇮🇳 Domestic India (UPI QR • GPay • PhonePe)</span>
        </button>

        <button
          type="button"
          onClick={() => setPaymentMethod('DODO')}
          className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            paymentMethod === 'DODO'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Globe className="w-4 h-4" />
          <span>🌍 International (Dodo Payments • Cards • Apple Pay)</span>
        </button>
      </div>

      {/* ── 3A. Method A: UPI QR Scanner ── */}
      {paymentMethod === 'UPI' && (
        <div className="p-6 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] shadow-md space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-emerald-600" />
              <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                Domestic India Payments (Razorpay &amp; Direct UPI)
              </h2>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600">
              GPay • PhonePe • Paytm • BHIM
            </span>
          </div>

          {paymentConfig.razorpayEnabled && (
            <div className="p-4 rounded-xl bg-indigo-500/[0.07] border border-indigo-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  Instant Automated Activation (Razorpay)
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Pay ₹{domesticPrice.toLocaleString('en-IN')} via UPI Intent, RuPay, or Indian Cards for zero-wait activation.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRazorpayPayment}
                disabled={submittingRazorpay}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs shadow-md shadow-indigo-600/20 flex items-center justify-center gap-2 shrink-0 cursor-pointer"
              >
                {submittingRazorpay ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                <span>Pay ₹{domesticPrice.toLocaleString('en-IN')} Instantly</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            {/* QR Code Container */}
            <div className="flex flex-col items-center justify-center p-4 rounded-2xl bg-white border border-slate-200 text-center shadow-sm">
              <img
                src={qrCodeUrl}
                alt="Payment QR Code"
                className="w-40 h-40 object-contain rounded-lg"
              />
              <p className="text-xs font-black text-slate-900 mt-2">
                Scan to Pay ₹{domesticPrice} for {planName}
              </p>
              
              <div className="flex items-center gap-1.5 mt-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-mono font-bold text-slate-700">
                <span>{paymentConfig.upiId}</span>
                <button
                  type="button"
                  onClick={handleCopyUpi}
                  className="p-0.5 hover:text-blue-600 transition-colors"
                  title="Copy UPI ID"
                >
                  {copiedUpi ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* UTR Verification Form */}
            <div className="space-y-3">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Direct 0%-fee UPI transfer — enter your 12-digit UTR for verification:
              </p>

              {isSubscriptionPending && !upiSuccess && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-500 flex items-center gap-2">
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>Your manual UTR claim ({sub?.stripeSubscriptionId?.replace('upi_', '')}) is awaiting bank verification.</span>
                </div>
              )}

              {upiError && (
                <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{upiError}</span>
                </div>
              )}

              {upiSuccess && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-600 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{upiSuccess}</span>
                </div>
              )}

              <form onSubmit={handleVerifyUpi} className="space-y-2.5">
                <input
                  type="text"
                  value={utrNumber}
                  onChange={e => setUtrNumber(e.target.value)}
                  placeholder="Enter 12-digit UTR (e.g. 423819847291)"
                  maxLength={22}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg-primary)] text-sm font-mono text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none focus:border-emerald-500"
                />
                <input
                  type="text"
                  value={senderUpi}
                  onChange={e => setSenderUpi(e.target.value)}
                  placeholder="Your UPI ID or Phone No. (optional, for fast verification)"
                  className="w-full px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-primary)] text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none focus:border-emerald-500"
                />

                <button
                  type="submit"
                  disabled={submittingUpi}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  {submittingUpi ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Submit UTR for Verification</span>
                    </>
                  )}
                </button>
              </form>

              <div className="p-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
                  <Phone className="w-3.5 h-3.5 text-emerald-500" />
                  Payment &amp; Approval Support:
                </span>
                <a href="tel:+917008185976" className="font-mono font-extrabold text-emerald-600 hover:underline">
                  +91 7008185976
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 3B. Method B: International Dodo Payments (Merchant of Record) ── */}
      {paymentMethod === 'DODO' && (
        <div className="p-6 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] shadow-md space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                International Card &amp; Wallet Checkout (Dodo Payments)
              </h2>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600">
              <Lock className="w-3 h-3" />
              <span>Merchant of Record • Global Tax &amp; VAT Handled</span>
            </div>
          </div>

          {dodoError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{dodoError}</span>
            </div>
          )}

          {dodoSuccess && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-600 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{dodoSuccess}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
            
            {/* Summary Badge */}
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-blue-950 text-white shadow-lg space-y-3 relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black tracking-wider text-blue-400">Dodo Hosted Checkout</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-500/20 text-blue-200">
                    {paymentConfig.dodoEnabled
                      ? paymentConfig.dodoEnvironment === 'live_mode'
                        ? 'LIVE'
                        : 'TEST MODE'
                      : paymentConfig.isProduction
                        ? 'KEY NEEDED'
                        : 'SANDBOX'}
                  </span>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Selected Tier</p>
                  <p className="font-extrabold text-sm text-white">{planName}</p>
                </div>
                <div className="pt-1 flex items-baseline gap-1">
                  <span className="text-2xl font-black text-white">${intlPriceUsd}</span>
                  <span className="text-xs text-slate-300">USD / month</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border)] text-center space-y-1.5">
                <p className="text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                  Accepted via Dodo Payments
                </p>
                <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-[var(--text-primary)] flex-wrap">
                  <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px]">Visa</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px]">Mastercard</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px]">Amex</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px]">Apple Pay</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px]">Google Pay</span>
                </div>
              </div>
            </div>

            {/* Hosted Checkout Explanation & CTA */}
            <div className="md:col-span-2 space-y-4">
              <div className="p-4 rounded-xl bg-[var(--bg-primary)] border border-[var(--border)] space-y-2">
                <h3 className="text-xs font-extrabold text-[var(--text-primary)] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  Global Cards, Apple Pay &amp; Automated VAT/Tax Compliance
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  Card details never touch our servers. Clicking below redirects you to Dodo Payments&apos; encrypted checkout page, handles global sales tax/VAT automatically, and unlocks your account immediately upon verification.
                </p>
                {!paymentConfig.dodoEnabled && !paymentConfig.isProduction && (
                  <p className="text-[11px] text-amber-500 font-semibold">
                    Local Sandbox Mode: <code className="font-mono">DODO_PAYMENTS_API_KEY</code> is not set yet, so clicking below simulates an instant test checkout in dev.
                  </p>
                )}
                {!paymentConfig.dodoEnabled && paymentConfig.isProduction && (
                  <p className="text-[11px] text-red-500 font-semibold">
                    Live International Checkout requires <code className="font-mono">DODO_PAYMENTS_API_KEY</code> and <code className="font-mono">DODO_PRODUCT_*</code> in backend environment variables.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={handleDodoCheckout}
                disabled={submittingDodo || (!paymentConfig.dodoEnabled && paymentConfig.isProduction)}
                className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-extrabold text-xs shadow-md shadow-blue-600/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {submittingDodo ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      {paymentConfig.dodoEnabled
                        ? `Continue to Dodo Checkout ($${intlPriceUsd}.00/mo)`
                        : `Simulate Dodo Sandbox Activation ($${intlPriceUsd}.00/mo)`}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 3C. Founder Console: Pending Manual UPI Claims ── */}
      {isOwner && (
        <div className="p-5 rounded-2xl border border-purple-500/30 bg-purple-500/[0.04] space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Crown className="w-4 h-4 text-purple-500" />
              <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                Founder Console: Pending Manual UPI Verifications ({pendingUpi.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={fetchPendingUpi}
              className="text-xs font-bold text-purple-500 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          {pendingUpi.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">
              No pending manual UPI UTR claims right now.
            </p>
          ) : (
            <div className="space-y-2">
              {pendingUpi.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 text-xs">
                    <p className="font-extrabold text-[var(--text-primary)]">
                      {item.user?.name || 'User'} ({item.user?.email || item.company?.name || 'Workspace'})
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Plan: <strong className="text-indigo-400">{item.plan}</strong> • UTR:{' '}
                      <code className="font-mono font-bold">{String(item.stripeSubscriptionId || '').replace(/^upi_/, '')}</code>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={approvingId === item.id}
                      onClick={() => handleApproveUpi(item.id, true)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={approvingId === item.id}
                      onClick={() => handleApproveUpi(item.id, false)}
                      className="px-3 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── 4. Feature Highlights ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
        <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
            <Zap className="w-4 h-4 text-amber-500" />
            <span>Instant Plan Activation</span>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-1">
            Accounts are upgraded automatically upon verification with zero delay.
          </p>
        </div>

        <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
            <Lock className="w-4 h-4 text-emerald-500" />
            <span>Bank-Grade Encryption</span>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-1">
            Global payments are processed via PCI-compliant Dodo Payments and direct RBI UPI rails.
          </p>
        </div>

        <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
            <ShieldCheck className="w-4 h-4 text-blue-500" />
            <span>Support Helpline: +91 7008185976</span>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-1">
            Need help with billing, UPI approval, or refunds? Call or WhatsApp <strong>+91 7008185976</strong>.
          </p>
        </div>
      </div>
    </div>
  );
}
