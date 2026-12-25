import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck, Clock, CheckCircle2, XCircle, RefreshCw, Search,
  Copy, Check, Phone, IndianRupee, Calendar, CreditCard
} from 'lucide-react';
import ActionDialog, { ActionDialogState, INITIAL_DIALOG_STATE } from '../components/ActionDialog';

interface AdminPanelProps {
  token: string;
  user?: any;
}

type FilterTab = 'PENDING_VERIFICATION' | 'ACTIVE' | 'REJECTED' | 'ALL';

export default function AdminPanel({ token }: AdminPanelProps) {
  const [requests, setRequests] = useState<any[]>([]);
  const [counts, setCounts] = useState({
    pendingCount: 0,
    approvedCount: 0,
    rejectedCount: 0,
    totalCount: 0,
    approvedRevenueInr: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterTab>('PENDING_VERIFICATION');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedUtr, setCopiedUtr] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ActionDialogState>(INITIAL_DIALOG_STATE);

  const fetchRequests = async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/billing/admin/upi-requests', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load payment requests');
      setRequests(data.requests || []);
      if (data.counts) setCounts(data.counts);
    } catch (err: any) {
      setError(err.message || 'Could not load approval requests');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, [token]);

  const executeDecision = async (reqItem: any, approve: boolean) => {
    setBusyId(reqItem.id);
    try {
      const res = await fetch(`/api/billing/approve-upi/${reqItem.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ approve }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update request');
      await fetchRequests(true);
      setDialog({
        open: true,
        mode: 'notice',
        tone: approve ? 'success' : 'warning',
        title: approve ? 'Payment Approved' : 'Payment Rejected',
        message: approve
          ? `${reqItem.user?.name || reqItem.user?.email || 'User'} now has immediate access to ${reqItem.planLabel} for 30 days.`
          : `UTR ${reqItem.utrNumber} has been marked as Rejected.`,
      });
    } catch (err: any) {
      setDialog({
        open: true,
        mode: 'notice',
        tone: 'danger',
        title: 'Action Failed',
        message: err.message || 'Failed to update payment status.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const confirmDecision = (reqItem: any, approve: boolean) => {
    setDialog({
      open: true,
      mode: 'confirm',
      tone: approve ? 'success' : 'danger',
      title: approve ? 'Approve Payment & Unlock Access?' : 'Reject Payment Request?',
      message: approve
        ? `Confirm you received ₹${reqItem.amountInr} for UTR "${reqItem.utrNumber}" from ${reqItem.user?.name || reqItem.user?.email || 'this customer'}? This will immediately unlock their ${reqItem.planLabel} access.`
        : `Are you sure you want to reject payment UTR "${reqItem.utrNumber}" for ${reqItem.user?.email || 'this user'}? They will NOT be granted access.`,
      confirmLabel: approve ? 'Yes, Approve & Unlock' : 'Yes, Reject',
      onConfirm: () => executeDecision(reqItem, approve),
    });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (activeFilter !== 'ALL' && r.status !== activeFilter) return false;
      if (!q) return true;
      return (
        String(r.utrNumber || '').toLowerCase().includes(q) ||
        String(r.payerUpi || '').toLowerCase().includes(q) ||
        String(r.user?.name || '').toLowerCase().includes(q) ||
        String(r.user?.email || '').toLowerCase().includes(q) ||
        String(r.company?.name || '').toLowerCase().includes(q) ||
        String(r.planLabel || '').toLowerCase().includes(q)
      );
    });
  }, [requests, activeFilter, search]);

  const copyText = (val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedUtr(val);
    setTimeout(() => setCopiedUtr(null), 1800);
  };

  const statusBadge = (status: string) => {
    if (status === 'ACTIVE') {
      return { label: 'Approved', color: '#16a34a', bg: 'rgba(22,163,74,0.12)', border: 'rgba(22,163,74,0.3)' };
    }
    if (status === 'REJECTED') {
      return { label: 'Rejected', color: '#dc2626', bg: 'rgba(220,38,38,0.12)', border: 'rgba(220,38,38,0.3)' };
    }
    if (status === 'PENDING_VERIFICATION') {
      return { label: 'Pending', color: '#d97706', bg: 'rgba(217,119,6,0.14)', border: 'rgba(217,119,6,0.35)' };
    }
    return { label: status, color: '#64748b', bg: 'rgba(100,116,139,0.12)', border: 'rgba(100,116,139,0.28)' };
  };

  return (
    <div style={{ padding: '28px 28px 60px', maxWidth: 1360, margin: '0 auto', width: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14, marginBottom: 22 }}>
        <div>
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 11px',
            borderRadius: 999, background: 'rgba(124,58,237,0.12)', color: '#7c3aed',
            fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8,
          }}>
            <ShieldCheck size={12} /> Super Admin Approval Console
          </div>
          <h1 style={{ margin: 0, fontSize: '1.65rem', fontWeight: 900, color: 'var(--text-primary)' }}>
            UPI &amp; Subscription Payment Approvals
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Verify UTR references, review full customer payment details, and unlock student or organization access immediately.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px',
            borderRadius: 12, border: '1px solid rgba(16,185,129,0.3)',
            background: 'rgba(16,185,129,0.08)', color: 'var(--text-primary)', fontSize: '0.78rem', fontWeight: 700,
          }}>
            <Phone size={14} color="#10b981" />
            <span>Support No: <strong style={{ fontFamily: 'monospace' }}>7008185976</strong></span>
          </div>
          <button
            type="button"
            onClick={() => fetchRequests(true)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 15px',
              borderRadius: 11, border: '1px solid var(--border)', background: 'var(--bg-card)',
              color: 'var(--text-primary)', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, marginBottom: 22 }}>
        {[
          { label: 'Pending Approvals', value: counts.pendingCount, color: '#d97706', icon: <Clock size={18} color="#d97706" /> },
          { label: 'Approved Payments', value: counts.approvedCount, color: '#16a34a', icon: <CheckCircle2 size={18} color="#16a34a" /> },
          { label: 'Rejected Claims', value: counts.rejectedCount, color: '#dc2626', icon: <XCircle size={18} color="#dc2626" /> },
          { label: 'Verified INR Revenue', value: `₹${counts.approvedRevenueInr.toLocaleString('en-IN')}`, color: '#2563eb', icon: <IndianRupee size={18} color="#2563eb" /> },
        ].map((card) => (
          <div key={card.label} style={{
            background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 16,
            padding: '16px 18px', display: 'flex', alignItems: 'center', gap: 14,
          }}>
            <div style={{
              width: 42, height: 42, borderRadius: 12, background: `${card.color}16`,
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
            }}>
              {card.icon}
            </div>
            <div>
              <p style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: card.color, lineHeight: 1.1 }}>{card.value}</p>
              <p style={{ margin: '4px 0 0', fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{card.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Filter Tabs & Search */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', background: 'var(--bg-secondary)', padding: 5, borderRadius: 12, border: '1px solid var(--border)' }}>
          {([
            { id: 'PENDING_VERIFICATION', label: `Pending (${counts.pendingCount})`, color: '#d97706' },
            { id: 'ACTIVE', label: `Approved (${counts.approvedCount})`, color: '#16a34a' },
            { id: 'REJECTED', label: `Rejected (${counts.rejectedCount})`, color: '#dc2626' },
            { id: 'ALL', label: `All (${counts.totalCount})`, color: '#2563eb' },
          ] as Array<{ id: FilterTab; label: string; color: string }>).map((tab) => {
            const active = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                style={{
                  padding: '7px 14px', borderRadius: 9, border: 'none',
                  background: active ? tab.color : 'transparent',
                  color: active ? '#fff' : 'var(--text-secondary)',
                  fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', transition: 'all 0.15s',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div style={{ position: 'relative', width: 320, maxWidth: '100%' }}>
          <Search size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
          <input
            type="text"
            placeholder="Search by UTR no., name, email, or plan..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: '100%', padding: '9px 14px 9px 34px', borderRadius: 11,
              border: '1px solid var(--border)', background: 'var(--bg-card)',
              color: 'var(--text-primary)', fontSize: '0.82rem', outline: 'none', boxSizing: 'border-box',
            }}
          />
        </div>
      </div>

      {error && (
        <div style={{
          padding: '12px 16px', borderRadius: 12, marginBottom: 16,
          background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.28)',
          color: '#ef4444', fontSize: '0.82rem', fontWeight: 700,
        }}>
          {error}
        </div>
      )}

      {/* Payment Requests Table */}
      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ maxHeight: 540, overflowY: 'auto', overflowX: 'auto' }}>
          <table className="data-table" style={{ minWidth: 980, width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary)' }}>
              <tr>
                <th style={{ background: 'var(--bg-secondary)' }}>Student / Customer</th>
                <th style={{ background: 'var(--bg-secondary)' }}>Plan &amp; Amount</th>
                <th style={{ background: 'var(--bg-secondary)' }}>UTR / Transaction No.</th>
                <th style={{ background: 'var(--bg-secondary)' }}>Payment Details</th>
                <th style={{ background: 'var(--bg-secondary)' }}>Submitted / Validity</th>
                <th style={{ background: 'var(--bg-secondary)' }}>Status</th>
                <th style={{ background: 'var(--bg-secondary)', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '44px 16px', color: 'var(--text-secondary)' }}>
                    Loading payment approval queue...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '52px 16px', color: 'var(--text-secondary)' }}>
                    No payment requests in this view.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const st = statusBadge(item.status);
                  const isBusy = busyId === item.id;
                  return (
                    <tr key={item.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{
                            width: 34, height: 34, borderRadius: '50%',
                            background: item.user?.role === 'STUDENT' ? '#2563eb' : '#7c3aed',
                            color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontWeight: 900, fontSize: '0.78rem', flexShrink: 0,
                          }}>
                            {(item.user?.name || item.user?.email || 'U').charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontWeight: 800, fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                                {item.user?.name || 'Customer'}
                              </span>
                              <span style={{
                                fontSize: '0.62rem', fontWeight: 800, padding: '1px 6px', borderRadius: 5,
                                background: item.user?.role === 'STUDENT' ? 'rgba(37,99,235,0.12)' : 'rgba(124,58,237,0.12)',
                                color: item.user?.role === 'STUDENT' ? '#2563eb' : '#7c3aed',
                              }}>
                                {item.user?.role || 'USER'}
                              </span>
                            </div>
                            <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                              {item.user?.email || item.company?.name || 'No email'}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td>
                        <p style={{ margin: 0, fontWeight: 800, fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                          {item.planLabel}
                        </p>
                        <p style={{ margin: '2px 0 0', fontSize: '0.76rem', fontWeight: 800, color: '#16a34a' }}>
                          ₹{Number(item.amountInr || 0).toLocaleString('en-IN')} / mo
                        </p>
                      </td>

                      <td>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 9px', borderRadius: 8, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                          <code style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '0.8rem', color: '#2563eb' }}>
                            {item.utrNumber}
                          </code>
                          <button
                            type="button"
                            onClick={() => copyText(item.utrNumber)}
                            title="Copy UTR Number"
                            style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0, display: 'flex' }}
                          >
                            {copiedUtr === item.utrNumber ? <Check size={12} color="#16a34a" /> : <Copy size={12} />}
                          </button>
                        </div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700, color: 'var(--text-primary)' }}>
                            <CreditCard size={12} color="#10b981" /> {item.paymentMethod}
                          </span>
                          {item.payerUpi && item.payerUpi !== '—' && (
                            <span style={{ fontSize: '0.72rem' }}>Payer: {item.payerUpi}</span>
                          )}
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            Workspace: {item.company?.name || 'Student'}
                          </span>
                        </div>
                      </td>

                      <td>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <Calendar size={11} />
                            <span>{new Date(item.createdAt).toLocaleString()}</span>
                          </div>
                          {item.expiresAt && (
                            <p style={{ margin: '2px 0 0', fontSize: '0.7rem', color: '#16a34a', fontWeight: 700 }}>
                              Valid until: {new Date(item.expiresAt).toLocaleDateString()}
                            </p>
                          )}
                        </div>
                      </td>

                      <td>
                        <span style={{
                          display: 'inline-flex', alignItems: 'center', padding: '4px 10px',
                          borderRadius: 999, fontSize: '0.72rem', fontWeight: 800,
                          color: st.color, background: st.bg, border: `1px solid ${st.border}`,
                        }}>
                          {st.label}
                        </span>
                      </td>

                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          {item.status !== 'ACTIVE' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => confirmDecision(item, true)}
                              style={{
                                display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 12px',
                                borderRadius: 8, border: 'none', background: '#16a34a', color: '#fff',
                                fontSize: '0.74rem', fontWeight: 800, cursor: isBusy ? 'not-allowed' : 'pointer',
                              }}
                            >
                              <CheckCircle2 size={13} /> Approve
                            </button>
                          )}
                          {item.status !== 'REJECTED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => confirmDecision(item, false)}
                              style={{
                                display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 12px',
                                borderRadius: 8, border: '1px solid rgba(220,38,38,0.35)',
                                background: 'rgba(220,38,38,0.1)', color: '#dc2626',
                                fontSize: '0.74rem', fontWeight: 800, cursor: isBusy ? 'not-allowed' : 'pointer',
                              }}
                            >
                              <XCircle size={13} /> {item.status === 'ACTIVE' ? 'Revoke' : 'Reject'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ActionDialog dialog={dialog} onClose={() => setDialog(INITIAL_DIALOG_STATE)} />
    </div>
  );
}
