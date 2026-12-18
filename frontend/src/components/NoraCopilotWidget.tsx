import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, X, Send, Mic, MicOff, Volume2, VolumeX, Globe, Monitor, MonitorOff, Eye, GripVertical } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import NoraAvatar from './NoraAvatar';
import { speakNoraFemale, captureVideoFrameBase64 } from '../utils/noraMedia';

interface NoraCopilotWidgetProps {
  token: string;
  user: any;
}

export default function NoraCopilotWidget({ token, user }: NoraCopilotWidgetProps) {
  const { lang, langConfig, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [noraStatus, setNoraStatus] = useState<'IDLE' | 'SPEAKING' | 'LISTENING' | 'THINKING'>('IDLE');
  const [muted, setMuted] = useState(false);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [visionCapable, setVisionCapable] = useState<boolean>(true);
  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const suppressClickRef = useRef(false);
  const dragInfoRef = useRef<{
    active: boolean;
    hasMoved: boolean;
    startClientX: number;
    startClientY: number;
    origLeft: number;
    origTop: number;
    elWidth: number;
    elHeight: number;
  } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = localStorage.getItem('nora_widget_pos');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') return parsed;
      }
    } catch {}
    return null;
  });
  const [isDragging, setIsDragging] = useState(false);
  const isStudent = user?.role === 'STUDENT';

  const clampPos = (x: number, y: number, w: number, h: number) => ({
    x: Math.max(8, Math.min(window.innerWidth - w - 8, x)),
    y: Math.max(8, Math.min(window.innerHeight - h - 8, y)),
  });

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const info = dragInfoRef.current;
      if (!info || !info.active) return;
      const dx = e.clientX - info.startClientX;
      const dy = e.clientY - info.startClientY;
      if (!info.hasMoved && Math.hypot(dx, dy) < 5) return;
      info.hasMoved = true;
      suppressClickRef.current = true;
      setIsDragging(true);
      const next = clampPos(info.origLeft + dx, info.origTop + dy, info.elWidth, info.elHeight);
      setPos(next);
    };

    const handlePointerUp = () => {
      const info = dragInfoRef.current;
      if (!info) return;
      if (info.hasMoved) {
        setPos((latest) => {
          if (latest) {
            try { localStorage.setItem('nora_widget_pos', JSON.stringify(latest)); } catch {}
          }
          return latest;
        });
        setTimeout(() => { suppressClickRef.current = false; }, 60);
      }
      dragInfoRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  useEffect(() => {
    if (!pos) return;
    const syncBounds = () => {
      const el = open ? panelRef.current : pillRef.current;
      const w = el ? el.offsetWidth : (open ? Math.min(400, window.innerWidth - 24) : 200);
      const h = el ? el.offsetHeight : (open ? Math.min(560, window.innerHeight - 40) : 48);
      setPos((prev) => (prev ? clampPos(prev.x, prev.y, w, h) : prev));
    };
    const id = requestAnimationFrame(syncBounds);
    window.addEventListener('resize', syncBounds);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('resize', syncBounds);
    };
  }, [open]);

  const startDrag = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const targetEl = open ? panelRef.current : pillRef.current;
    if (!targetEl) return;
    const rect = targetEl.getBoundingClientRect();
    dragInfoRef.current = {
      active: true,
      hasMoved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
      elWidth: rect.width,
      elHeight: rect.height,
    };
  };

  const [messages, setMessages] = useState<Array<{ role: 'nora' | 'user'; text: string; usedAI?: boolean; sawScreen?: boolean }>>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/nora/languages')
      .then((r) => r.json())
      .then((d) => {
        if (d?.capabilities && typeof d.capabilities.visionEnabled === 'boolean') {
          setVisionCapable(d.capabilities.visionEnabled);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, open]);

  useEffect(() => {
    if (screenVideoRef.current && screenStream) {
      screenVideoRef.current.srcObject = screenStream;
    }
  }, [screenStream, open]);

  if (!token || !user) return null;

  const stopScreenShare = () => {
    if (screenStream) {
      screenStream.getTracks().forEach((tr) => tr.stop());
      setScreenStream(null);
    }
  };

  const toggleScreenShare = async () => {
    if (screenStream) {
      stopScreenShare();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenStream(null);
      });
      setScreenStream(stream);
    } catch {
      // user cancelled screen picker
    }
  };

  const handleSend = async (promptText?: string) => {
    const q = (promptText ?? input).trim();
    if (!q || noraStatus === 'THINKING') return;
    if (!promptText) setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setNoraStatus('THINKING');

    const screenImageBase64 = screenStream ? captureVideoFrameBase64(screenVideoRef.current) : undefined;

    try {
      const endpoint = isStudent ? '/api/nora/student-coach' : '/api/nora/copilot';
      const body = isStudent
        ? {
            questionTitle: 'Technical & Mock Interview Coaching',
            questionText: 'General coding, DSA complexity, debugging, and behavioral interview practice.',
            studentMessage: q,
            language: lang,
            history: messages.slice(-6).map((m) => ({ role: m.role === 'user' ? 'student' : 'nora', text: m.text })),
            screenImageBase64,
          }
        : {
            prompt: q,
            language: lang,
            screenImageBase64,
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      const reply = data.reply || data.error || 'Nora AI could not respond right now.';
      setMessages((prev) => [
        ...prev,
        { role: 'nora', text: reply, usedAI: Boolean(data.usedAI), sawScreen: Boolean(data.sawScreen) },
      ]);

      await speakNoraFemale({
        text: reply,
        lang,
        speechLocale: langConfig.speechLocale,
        muted,
        onStart: () => setNoraStatus('SPEAKING'),
        onEnd: () => setNoraStatus('IDLE'),
      });
    } catch {
      setMessages((prev) => [...prev, { role: 'nora', text: 'Connection error reaching Nora AI.' }]);
      setNoraStatus('IDLE');
    }
  };

  const toggleVoice = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages((prev) => [...prev, { role: 'nora', text: 'Voice input requires Chrome or Edge (Web Speech API). You can type your question or share your screen anytime!' }]);
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    const rec = new SpeechRec();
    rec.lang = langConfig.speechLocale;
    rec.onstart = () => setNoraStatus('LISTENING');
    rec.onresult = (e: any) => {
      const txt = e.results?.[0]?.[0]?.transcript;
      if (txt) handleSend(txt);
      else setNoraStatus('IDLE');
    };
    rec.onerror = () => setNoraStatus('IDLE');
    rec.onend = () => setNoraStatus((prev) => (prev === 'LISTENING' ? 'IDLE' : prev));
    rec.start();
  };

  const quickPrompts = isStudent
    ? [
        'Run a realistic behavioral mock question with me',
        'Review what is on my screen and tell me how to improve',
        'Explain Time & Space complexity trade-offs cleanly',
      ]
    : [
        'Rank my top candidates and explain strengths/risks',
        'Review what is on my screen right now',
        'Summarize my current hiring pipeline readiness',
      ];

  return (
    <>
      {!open && (
        <button
          ref={pillRef}
          type="button"
          onPointerDown={startDrag}
          onClick={() => {
            if (suppressClickRef.current) return;
            setOpen(true);
          }}
          title="Drag to move Nora AI or click to open"
          style={{
            position: 'fixed',
            ...(pos ? { left: pos.x, top: pos.y } : { bottom: 22, right: 22 }),
            zIndex: 45,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 16px 8px 8px',
            borderRadius: 999,
            border: '1px solid rgba(99,102,241,0.5)',
            background: 'linear-gradient(135deg,#1e1b4b,#312e81)',
            color: '#fff',
            fontWeight: 800,
            fontSize: '0.82rem',
            cursor: isDragging ? 'grabbing' : 'grab',
            userSelect: 'none',
            touchAction: 'none',
            boxShadow: '0 12px 32px rgba(37,99,235,0.35)',
          }}
        >
          <GripVertical size={13} style={{ opacity: 0.65, flexShrink: 0 }} />
          <div style={{ width: 32, height: 32, borderRadius: '50%', overflow: 'hidden', border: '1.5px solid #38bdf8', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a' }}>
            <Sparkles size={16} color="#38bdf8" />
          </div>
          <span data-no-translate="true">{isStudent ? t('nora.coachTitle') : t('nora.copilotTitle')}</span>
          <span data-no-translate="true" style={{ fontSize: '0.72rem', opacity: 0.9 }}>{langConfig.flag}</span>
        </button>
      )}

      {open && (
        <div
          ref={panelRef}
          style={{
            position: 'fixed',
            ...(pos ? { left: pos.x, top: pos.y } : { bottom: 22, right: 22 }),
            zIndex: 60,
            width: 400,
            maxWidth: 'calc(100vw - 24px)',
            height: 560,
            maxHeight: 'calc(100vh - 40px)',
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
            borderRadius: 22,
            boxShadow: '0 24px 64px rgba(0,0,0,0.4)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Visible Nora Header Card (Draggable Handle) */}
          <div
            onPointerDown={startDrag}
            title="Drag to move Nora AI"
            style={{
              padding: '12px 14px',
              background: 'linear-gradient(135deg,#1e1b4b,#312e81)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              cursor: isDragging ? 'grabbing' : 'grab',
              userSelect: 'none',
              touchAction: 'none',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <GripVertical size={15} style={{ opacity: 0.6, flexShrink: 0 }} />
              <NoraAvatar status={noraStatus} screenActive={Boolean(screenStream)} size="sm" />
              <div>
                <p style={{ margin: 0, fontWeight: 900, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: 5 }}>
                  Nora AI <span style={{ fontSize: '0.62rem', padding: '1px 6px', borderRadius: 6, background: 'rgba(56,189,248,0.2)', color: '#7dd3fc' }}>Senior Engineer</span>
                </p>
                <p data-no-translate="true" style={{ margin: '2px 0 0', fontSize: '0.69rem', opacity: 0.9, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Globe size={10} /> {langConfig.flag} {langConfig.nativeName} ·{' '}
                  {noraStatus === 'SPEAKING' ? t('nora.speaking') : noraStatus === 'LISTENING' ? t('nora.listening') : noraStatus === 'THINKING' ? t('nora.thinking') : t('nora.ready')}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }} onPointerDown={e => e.stopPropagation()}>
              <button
                type="button"
                onClick={toggleScreenShare}
                title={screenStream ? 'Stop Sharing Screen' : 'Share Screen with Nora'}
                style={{
                  background: screenStream ? '#0ea5e9' : 'rgba(255,255,255,0.16)',
                  border: 'none',
                  borderRadius: 8,
                  padding: 6,
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: '0.68rem',
                  fontWeight: 700,
                }}
              >
                {screenStream ? <MonitorOff size={14} /> : <Monitor size={14} />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMuted((m) => {
                    if (!m && typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
                    return !m;
                  });
                }}
                title={muted ? 'Unmute Nora Voice' : 'Mute Nora Voice'}
                style={{ background: 'rgba(255,255,255,0.16)', border: 'none', borderRadius: 8, padding: 6, color: '#fff', cursor: 'pointer' }}
              >
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <button
                type="button"
                onClick={() => {
                  stopScreenShare();
                  setOpen(false);
                }}
                style={{ background: 'rgba(255,255,255,0.16)', border: 'none', borderRadius: 8, padding: 6, color: '#fff', cursor: 'pointer' }}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Live Screen Preview Bar when Screen Sharing is Active */}
          {screenStream && (
            <div style={{ padding: '8px 12px', background: 'rgba(14,165,233,0.1)', borderBottom: '1px solid rgba(14,165,233,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <video
                  ref={screenVideoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: 64, height: 38, objectFit: 'cover', borderRadius: 6, border: '1px solid #38bdf8', background: '#000' }}
                />
                <div>
                  <p style={{ margin: 0, fontSize: '0.72rem', fontWeight: 800, color: '#0284c7', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Eye size={12} /> Nora sees your screen
                  </p>
                  <p style={{ margin: 0, fontSize: '0.64rem', color: 'var(--text-muted)' }}>
                    {visionCapable ? 'Live multimodal vision active' : 'Add GEMINI_API_KEY in backend/.env for AI vision'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleSend('Look at what is currently on my screen and help me step by step.')}
                style={{ padding: '5px 9px', borderRadius: 7, border: 'none', background: '#0284c7', color: '#fff', fontSize: '0.68rem', fontWeight: 800, cursor: 'pointer' }}
              >
                Analyze Screen
              </button>
            </div>
          )}

          {/* Chat Feed */}
          <div
            ref={scrollRef}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              background: 'var(--bg-primary)',
            }}
          >
            {messages.length === 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ padding: 12, borderRadius: 12, background: 'rgba(79,70,229,0.08)', border: '1px solid rgba(79,70,229,0.2)', fontSize: '0.77rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  <strong>Hi, I’m Nora ({langConfig.nativeName}).</strong>{' '}
                  {isStudent
                    ? 'Click the Monitor icon above to share your screen with me, or click the Mic to practice a spoken interview!'
                    : 'Share your screen or ask me to evaluate candidates, inspect proctoring flags, and explain scores.'}
                </div>
                {quickPrompts.map((qp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSend(qp)}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 10,
                      border: '1px solid var(--border)',
                      background: 'var(--bg-card)',
                      color: 'var(--text-secondary)',
                      fontSize: '0.74rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    → {qp}
                  </button>
                ))}
              </div>
            )}

            {messages.map((m, i) => (
              <div
                key={i}
                style={{
                  alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  padding: '9px 12px',
                  borderRadius: 12,
                  background: m.role === 'user' ? '#2563eb' : 'var(--bg-card)',
                  border: m.role === 'user' ? 'none' : '1px solid var(--border)',
                  color: m.role === 'user' ? '#fff' : 'var(--text-primary)',
                  fontSize: '0.78rem',
                  lineHeight: 1.55,
                  whiteSpace: 'pre-line',
                }}
              >
                {m.text}
                {m.role === 'nora' && m.sawScreen && (
                  <div style={{ marginTop: 4, fontSize: '0.64rem', color: '#0284c7', fontWeight: 700 }}>
                    👁️ Inspected shared screen
                  </div>
                )}
              </div>
            ))}

            {noraStatus === 'THINKING' && (
              <div style={{ fontSize: '0.74rem', color: 'var(--brand)', fontWeight: 700 }}>
                ✦ {t('nora.thinking')}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            style={{
              padding: 10,
              borderTop: '1px solid var(--border)',
              background: 'var(--bg-card)',
              display: 'flex',
              gap: 6,
            }}
          >
            <button
              type="button"
              onClick={toggleVoice}
              title="Speak to Nora"
              style={{
                padding: '0 10px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: noraStatus === 'LISTENING' ? '#ef4444' : 'var(--bg-hover)',
                color: noraStatus === 'LISTENING' ? '#fff' : 'var(--text-muted)',
                cursor: 'pointer',
              }}
            >
              {noraStatus === 'LISTENING' ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
            <input
              data-no-translate={!isStudent ? 'true' : undefined}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isStudent ? 'Speak or ask Nora about your screen/code...' : t('nora.copilotPlaceholder')}
              style={{
                flex: 1,
                padding: '8px 10px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                fontSize: '0.78rem',
                outline: 'none',
              }}
            />
            <button
              type="submit"
              disabled={noraStatus === 'THINKING' || !input.trim()}
              style={{
                padding: '0 12px',
                borderRadius: 9,
                border: 'none',
                background: '#2563eb',
                color: '#fff',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <Send size={14} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
