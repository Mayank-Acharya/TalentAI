import React, { useEffect, useState } from 'react';
import { Monitor, Sparkles } from 'lucide-react';

interface NoraAvatarProps {
  status: 'IDLE' | 'SPEAKING' | 'LISTENING' | 'THINKING';
  screenActive?: boolean;
  size?: 'sm' | 'md' | 'lg';
  languageLabel?: string;
}

export default function NoraAvatar({
  status,
  screenActive = false,
  size = 'md',
  languageLabel,
}: NoraAvatarProps) {
  const [blink, setBlink] = useState(false);
  const [mouthStep, setMouthStep] = useState(0);

  // Natural blinking every ~3.4 seconds
  useEffect(() => {
    const id = setInterval(() => {
      setBlink(true);
      setTimeout(() => setBlink(false), 140);
    }, 3400);
    return () => clearInterval(id);
  }, []);

  // Real-time lip-sync mouth cadence while speaking
  useEffect(() => {
    if (status !== 'SPEAKING') {
      setMouthStep(0);
      return;
    }
    const id = setInterval(() => {
      setMouthStep((s) => (s + 1) % 4);
    }, 135);
    return () => clearInterval(id);
  }, [status]);

  const dims = size === 'sm' ? 68 : size === 'lg' ? 128 : 94;
  const ringColor =
    status === 'SPEAKING'
      ? '#6366f1'
      : status === 'LISTENING'
      ? '#ef4444'
      : status === 'THINKING'
      ? '#f59e0b'
      : '#2563eb';

  // Mouth path variations for expressive speech
  const mouthPath =
    status === 'SPEAKING'
      ? mouthStep === 1
        ? 'M44 61 Q50 67 56 61 Q50 63 44 61 Z'
        : mouthStep === 2
        ? 'M43 60 Q50 69 57 60 Q50 61 43 60 Z'
        : mouthStep === 3
        ? 'M45 61 Q50 65 55 61 Q50 62 45 61 Z'
        : 'M45 61 Q50 64 55 61'
      : 'M44 60.5 Q50 64.5 56 60.5';

  return (
    <div style={{ position: 'relative', display: 'inline-flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
      <div
        style={{
          width: dims,
          height: dims,
          borderRadius: 18,
          background: 'radial-gradient(circle at 50% 25%, #312e81 0%, #1e1b4b 58%, #0f172a 100%)',
          border: `2px solid ${ringColor}`,
          boxShadow: status !== 'IDLE' ? `0 0 20px ${ringColor}66` : '0 6px 18px rgba(15,23,42,0.25)',
          overflow: 'hidden',
          position: 'relative',
          transition: 'all 0.25s ease',
        }}
      >
        {/* Studio ambient rim glow */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              status === 'SPEAKING'
                ? 'radial-gradient(circle at 50% 80%, rgba(99,102,241,0.35), transparent 65%)'
                : 'radial-gradient(circle at 50% 80%, rgba(37,99,235,0.2), transparent 65%)',
          }}
        />

        {/* Animated Female AI Portrait (Nora) */}
        <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', position: 'relative', zIndex: 1 }}>
          {/* Back Hair */}
          <path d="M24 44 C20 22, 34 10, 50 10 C66 10, 80 22, 76 44 C78 60, 75 76, 68 82 L32 82 C25 76, 22 60, 24 44 Z" fill="#1e1b2e" />

          {/* Blazer / Shoulders */}
          <path d="M16 100 C18 80, 31 74, 50 74 C69 74, 82 80, 84 100 Z" fill="#1e293b" />
          <path d="M38 74 L50 92 L62 74 Z" fill="#f8fafc" />
          <path d="M35 74 L47 93 L41 96 L30 78 Z" fill="#334155" />
          <path d="M65 74 L53 93 L59 96 L70 78 Z" fill="#334155" />

          {/* Neck */}
          <rect x="43" y="64" width="14" height="14" rx="5" fill="#f2c4a6" />
          <path d="M43 68 Q50 72 57 68 L57 64 L43 64 Z" fill="#dfa987" opacity="0.55" />

          {/* AI Tech Headset Glow on Right Ear */}
          <circle cx="71" cy="48" r="3.4" fill="#38bdf8" opacity={status === 'LISTENING' || status === 'SPEAKING' ? 1 : 0.65} />
          <path d="M71 48 Q70 59 60 62" fill="none" stroke="#38bdf8" strokeWidth="1.3" strokeLinecap="round" opacity="0.8" />

          {/* Face Contour */}
          <path d="M31 41 C31 24, 69 24, 69 41 C69 57, 60 68, 50 68 C40 68, 31 57, 31 41 Z" fill="#f5ccb0" />

          {/* Subtle Cheek Glow */}
          <ellipse cx="38" cy="52" rx="4.2" ry="2.3" fill="#fb7185" opacity="0.22" />
          <ellipse cx="62" cy="52" rx="4.2" ry="2.3" fill="#fb7185" opacity="0.22" />

          {/* Eyebrows */}
          <path
            d={status === 'THINKING' ? 'M36 37 Q41 34 45 36.5' : 'M36 38 Q41 35.5 45 37.5'}
            fill="none"
            stroke="#272038"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            d={status === 'THINKING' ? 'M55 36.5 Q59 34 64 37' : 'M55 37.5 Q59 35.5 64 38'}
            fill="none"
            stroke="#272038"
            strokeWidth="1.7"
            strokeLinecap="round"
          />

          {/* Eyes (Natural Blinking) */}
          {blink ? (
            <>
              <path d="M37 44 Q41 46 45 44" fill="none" stroke="#1e1b2e" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M55 44 Q59 46 63 44" fill="none" stroke="#1e1b2e" strokeWidth="1.8" strokeLinecap="round" />
            </>
          ) : (
            <>
              <ellipse cx="41" cy="44" rx="3.4" ry="2.9" fill="#ffffff" />
              <circle cx="41.3" cy="44" r="1.9" fill="#1e293b" />
              <circle cx="42.1" cy="43.2" r="0.7" fill="#ffffff" />

              <ellipse cx="59" cy="44" rx="3.4" ry="2.9" fill="#ffffff" />
              <circle cx="59.3" cy="44" r="1.9" fill="#1e293b" />
              <circle cx="60.1" cy="43.2" r="0.7" fill="#ffffff" />
            </>
          )}

          {/* Nose */}
          <path d="M50 45 L48.8 53.5 Q50 55 51.5 53.8" fill="none" stroke="#d49c79" strokeWidth="1.4" strokeLinecap="round" />

          {/* Lip-Sync Mouth */}
          <path
            d={mouthPath}
            fill={status === 'SPEAKING' && mouthStep > 0 ? '#be123c' : 'none'}
            stroke="#be123c"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Styled Front Hair Framing */}
          <path d="M27 42 C27 22, 41 13, 53 14 C65 15, 74 25, 73 43 C70 30, 62 24, 52 24 C42 24, 34 31, 27 42 Z" fill="#2a243d" />
          <path d="M30 34 Q42 23 55 24" fill="none" stroke="#4c436b" strokeWidth="1.3" opacity="0.65" />
        </svg>

        {/* Live AI Voice Indicator Pill inside video frame */}
        <div
          style={{
            position: 'absolute',
            bottom: 4,
            left: 4,
            right: 4,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '2px 5px',
            borderRadius: 6,
            background: 'rgba(15,23,42,0.78)',
            backdropFilter: 'blur(4px)',
            color: '#fff',
            fontSize: size === 'sm' ? '0.54rem' : '0.6rem',
            fontWeight: 800,
            zIndex: 2,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            <span
              style={{
                width: 5,
                height: 5,
                borderRadius: '50%',
                background: status === 'LISTENING' ? '#ef4444' : status === 'SPEAKING' ? '#38bdf8' : '#10b981',
              }}
            />
            Nora AI
          </span>
          {screenActive ? <Monitor size={9} color="#38bdf8" /> : <Sparkles size={9} color="#818cf8" />}
        </div>
      </div>

      {languageLabel && size !== 'sm' && (
        <span style={{ marginTop: 4, fontSize: '0.62rem', fontWeight: 700, color: 'var(--text-muted)' }}>
          {languageLabel}
        </span>
      )}
    </div>
  );
}
