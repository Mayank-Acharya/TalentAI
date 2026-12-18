import React, { useState } from 'react';
import { AlertTriangle, AlertCircle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

export interface ActionDialogState {
  open: boolean;
  mode: 'confirm' | 'notice';
  tone?: 'danger' | 'warning' | 'info' | 'success';
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void | Promise<void>;
}

export const INITIAL_DIALOG_STATE: ActionDialogState = {
  open: false,
  mode: 'notice',
  tone: 'info',
  title: '',
  message: '',
};

interface ActionDialogProps {
  dialog: ActionDialogState;
  onClose: () => void;
}

const TONE_STYLE: Record<string, { color: string; bg: string; border: string; btn: string }> = {
  danger:  { color: '#ef4444', bg: 'rgba(239,68,68,0.12)', border: 'rgba(239,68,68,0.28)', btn: '#ef4444' },
  warning: { color: '#f59e0b', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.28)', btn: '#d97706' },
  success: { color: '#10b981', bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.28)', btn: '#059669' },
  info:    { color: '#2563eb', bg: 'rgba(37,99,235,0.12)', border: 'rgba(37,99,235,0.28)', btn: '#2563eb' },
};

export default function ActionDialog({ dialog, onClose }: ActionDialogProps) {
  const [busy, setBusy] = useState(false);

  if (!dialog.open) return null;

  const tone = dialog.tone || (dialog.mode === 'confirm' ? 'danger' : 'info');
  const style = TONE_STYLE[tone] || TONE_STYLE.info;

  const Icon =
    tone === 'danger' ? AlertTriangle :
    tone === 'warning' ? AlertCircle :
    tone === 'success' ? CheckCircle2 :
    Info;

  const handleConfirm = async () => {
    if (!dialog.onConfirm) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      await dialog.onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2500,
        background: 'rgba(0,0,0,0.62)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 440,
          background: 'var(--bg-card)',
          border: '1px solid var(--border)',
          borderRadius: 18,
          padding: 24,
          boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: style.bg,
              border: `1px solid ${style.border}`,
              color: style.color,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Icon size={21} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {dialog.title}
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: busy ? 'not-allowed' : 'pointer', padding: 2 }}
              >
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: '8px 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.55, whiteSpace: 'pre-line' }}>
              {dialog.message}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 4 }}>
          {dialog.mode === 'confirm' && (
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              style={{
                padding: '8px 16px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: busy ? 'not-allowed' : 'pointer',
              }}
            >
              {dialog.cancelLabel || 'Cancel'}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            style={{
              padding: '8px 18px',
              borderRadius: 10,
              border: 'none',
              background: style.btn,
              color: '#ffffff',
              fontSize: '0.82rem',
              fontWeight: 800,
              cursor: busy ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {busy && <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />}
            {dialog.mode === 'confirm'
              ? (busy ? 'Processing...' : (dialog.confirmLabel || 'Yes, Continue'))
              : (dialog.confirmLabel || 'OK')}
          </button>
        </div>
      </div>
    </div>
  );
}
