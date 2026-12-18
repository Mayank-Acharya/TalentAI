const FEMALE_VOICE_HINTS = [
  'female', 'aria', 'jenny', 'zira', 'samantha', 'victoria', 'karen', 'moira',
  'tessa', 'fiona', 'hazel', 'susan', 'monica', 'paulina', 'helena', 'amelie',
  'thomasina', 'hedda', 'katja', 'lekha', 'kyoko', 'o-ren', 'yuna', 'ting-ting',
  'meijia', 'sinji', 'luciana', 'joana', 'laila', 'mariam', 'salma', 'nova',
];

export function pickFemaleVoice(langCode: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const short = (langCode || 'en').toLowerCase().split('-')[0];
  const localeMatches = voices.filter((v) => v.lang.toLowerCase().startsWith(short));
  const pool = localeMatches.length > 0 ? localeMatches : voices;

  const femaleMatch = pool.find((v) =>
    FEMALE_VOICE_HINTS.some((hint) => v.name.toLowerCase().includes(hint))
  );
  if (femaleMatch) return femaleMatch;

  const avoidMale = pool.find((v) => !/\b(male|david|mark|george|daniel|alex|rishi|thomas|ivan)\b/i.test(v.name));
  return avoidMale || pool[0] || null;
}

export async function speakNoraFemale(opts: {
  text: string;
  lang: string;
  speechLocale: string;
  muted?: boolean;
  ttsEndpoint?: string;
  onStart?: () => void;
  onEnd?: () => void;
}) {
  const { text, lang, speechLocale, muted, ttsEndpoint, onStart, onEnd } = opts;
  if (muted || !text) {
    onEnd?.();
    return;
  }

  onStart?.();

  if (ttsEndpoint) {
    try {
      const res = await fetch(ttsEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, language: lang }),
      });
      const data = await res.json();
      if (!data.fallbackBrowserTTS && data.audioBase64) {
        const audio = new Audio(`data:${data.mimeType || 'audio/mpeg'};base64,${data.audioBase64}`);
        audio.onended = () => onEnd?.();
        audio.onerror = () => onEnd?.();
        await audio.play();
        return;
      }
    } catch {}
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = speechLocale || 'en-US';
    utter.rate = 1.01;
    utter.pitch = 1.08;
    const voice = pickFemaleVoice(lang);
    if (voice) utter.voice = voice;
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utter);
  } else {
    onEnd?.();
  }
}

export function captureVideoFrameBase64(videoEl: HTMLVideoElement | null): string | undefined {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return undefined;
  }
  const maxW = 960;
  const scale = Math.min(1, maxW / videoEl.videoWidth);
  const w = Math.round(videoEl.videoWidth * scale);
  const h = Math.round(videoEl.videoHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(videoEl, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.65);
}
