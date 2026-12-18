import { GoogleGenerativeAI } from '@google/generative-ai';
import { prisma } from './db';

export interface LanguageConfig {
  code: string;
  name: string;
  nativeName: string;
  flag: string;
  speechLocale: string;
  rtl: boolean;
}

export const SUPPORTED_LANGUAGES: LanguageConfig[] = [
  { code: 'en', name: 'English', nativeName: 'English', flag: '🇺🇸', speechLocale: 'en-US', rtl: false },
  { code: 'es', name: 'Spanish', nativeName: 'Español', flag: '🇪🇸', speechLocale: 'es-ES', rtl: false },
  { code: 'fr', name: 'French', nativeName: 'Français', flag: '🇫🇷', speechLocale: 'fr-FR', rtl: false },
  { code: 'de', name: 'German', nativeName: 'Deutsch', flag: '🇩🇪', speechLocale: 'de-DE', rtl: false },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', flag: '🇧🇷', speechLocale: 'pt-BR', rtl: false },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', flag: '🇮🇳', speechLocale: 'hi-IN', rtl: false },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', flag: '🇯🇵', speechLocale: 'ja-JP', rtl: false },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', flag: '🇸🇦', speechLocale: 'ar-SA', rtl: true },
  { code: 'zh', name: 'Chinese', nativeName: '中文', flag: '🇨🇳', speechLocale: 'zh-CN', rtl: false },
  { code: 'ko', name: 'Korean', nativeName: '한국어', flag: '🇰🇷', speechLocale: 'ko-KR', rtl: false },
];

export function getLanguageConfig(code?: string | null): LanguageConfig {
  const clean = (code || 'en').toLowerCase().split('-')[0];
  return SUPPORTED_LANGUAGES.find((l) => l.code === clean) || SUPPORTED_LANGUAGES[0];
}

const TRANSLATE_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
];

function getGeminiModel(modelName = TRANSLATE_MODELS[0]) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const ai = new GoogleGenerativeAI(apiKey);
    return ai.getGenerativeModel({ model: modelName });
  } catch {
    return null;
  }
}

async function fallbackTranslateViaFreeAPIs(text: string, targetCode: string): Promise<string | null> {
  if (!text || !text.trim() || targetCode === 'en') return text;
  const tl = targetCode === 'zh' ? 'zh-CN' : targetCode;

  // 1. MyMemory (chunked cleanly at <= 450 chars so multi-paragraph coding statements always translate)
  try {
    const paragraphs = text.split('\n');
    const chunks: string[] = [];
    let cur = '';
    for (const p of paragraphs) {
      if ((cur + '\n' + p).length > 440 && cur.trim()) {
        chunks.push(cur);
        cur = p;
      } else {
        cur = cur ? `${cur}\n${p}` : p;
      }
    }
    if (cur) chunks.push(cur);

    const translatedChunks: string[] = [];
    for (const chunk of chunks.slice(0, 8)) {
      if (!chunk.trim()) {
        translatedChunks.push(chunk);
        continue;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const r = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=en|${encodeURIComponent(tl)}`,
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (r.ok) {
        const d: any = await r.json();
        const tr = d?.responseData?.translatedText;
        if (tr && typeof tr === 'string' && !/MYMEMORY WARNING/i.test(tr)) {
          translatedChunks.push(tr);
          continue;
        }
      }
      translatedChunks.push(chunk);
    }
    const joined = translatedChunks.join('\n').trim();
    if (joined && joined !== text.trim()) return joined;
  } catch {}

  // 2. Single GTX request fallback (only 1 call, never parallel burst)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text.slice(0, 3500))}`;
    const r = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (r.ok) {
      const json: any = await r.json();
      if (Array.isArray(json?.[0])) {
        const joined = json[0].map((seg: any) => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('').trim();
        if (joined) return joined;
      }
    }
  } catch {}
  return null;
}

export async function translateText(
  text: string,
  targetLang: string,
  context = 'technical interview platform'
): Promise<{ translated: string; usedAI: boolean }> {
  if (!text || !text.trim()) return { translated: text, usedAI: false };
  const langCfg = getLanguageConfig(targetLang);
  if (langCfg.code === 'en' && context !== 'force_to_english') {
    return { translated: text, usedAI: false };
  }

  for (const modelName of TRANSLATE_MODELS) {
    const model = getGeminiModel(modelName);
    if (!model) continue;
    try {
      const prompt = `Translate the following ${context} text accurately and naturally into ${langCfg.name} (${langCfg.nativeName}). Keep code identifiers, variable names, Big-O notation, and HTML tags intact. Return ONLY the translated text without quotes or extra commentary.\n\nText:\n${text}`;
      const result = await model.generateContent(prompt);
      const out = result.response?.text?.()?.trim();
      if (out) return { translated: out, usedAI: true };
    } catch (err) {
      console.warn(`Gemini translation (${modelName}) fallback:`, err);
    }
  }

  const freeOut = await fallbackTranslateViaFreeAPIs(text, langCfg.code);
  if (freeOut) return { translated: freeOut, usedAI: true };
  return { translated: text, usedAI: false };
}

const batchMemCache = new Map<string, string>();
const questionMemCache = new Map<string, any>();

export async function translateBatch(
  items: string[],
  targetLang: string,
  context = 'SaaS technical interview and coding practice web application UI'
): Promise<{ translations: string[]; usedAI: boolean }> {
  const langCfg = getLanguageConfig(targetLang);
  if (!Array.isArray(items) || items.length === 0) {
    return { translations: [], usedAI: false };
  }
  if (langCfg.code === 'en') {
    return { translations: items, usedAI: false };
  }

  const results: string[] = [...items];
  const missIndices: number[] = [];
  const missTexts: string[] = [];

  items.forEach((raw, idx) => {
    const str = String(raw || '');
    const key = `${langCfg.code}::${str}`;
    if (!str.trim()) {
      results[idx] = str;
    } else if (batchMemCache.has(key)) {
      results[idx] = batchMemCache.get(key)!;
    } else {
      missIndices.push(idx);
      missTexts.push(str);
    }
  });

  if (missTexts.length === 0) {
    return { translations: results, usedAI: true };
  }

  const payload = missTexts.map((t, i) => ({ i, t }));
  const prompt = `Translate EVERY UI label, placeholder, button, and coding problem title below into ${langCfg.name} (${langCfg.nativeName}).
CRITICAL RULES:
- YOU MUST translate ALL English phrases and ALL coding problem titles into natural ${langCfg.name}! For example:
  • "Two Sum" -> natural translation of "Two Sum" in ${langCfg.name} (e.g. "Suma de dos números" in Spanish, "दो संख्याओं का योग" in Hindi, "Somme de deux nombres" in French)
  • "3Sum" -> natural translation of "Three Sum" in ${langCfg.name}
  • "Roman to Integer" -> natural translation in ${langCfg.name}
  • "Longest Common Prefix" -> natural translation in ${langCfg.name}
  • "Search problems..." -> natural translation in ${langCfg.name}
- NEVER leave an English phrase or problem title untranslated!
- Keep ONLY product brand names ("TalentAI", "Nora", "Nora AI", "LeetCode", "Codeforces", "Stripe", "UPI", "ATS"), numbers ("#1", "#13"), emojis, Big-O notation, and variable symbols intact.
- Return ONLY a valid JSON array of objects [{"i": 0, "t": "translated"}, ...] matching the exact input indices.

Input:
${JSON.stringify(payload)}`;

  for (const modelName of TRANSLATE_MODELS) {
    const model = getGeminiModel(modelName);
    if (!model) continue;
    try {
      const res = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1 },
      });
      const raw = res.response?.text?.() || '';
      const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
      const arrMatch = cleaned.match(/\[[\s\S]*\]/);
      if (arrMatch) {
        const parsed = JSON.parse(arrMatch[0]);
        if (Array.isArray(parsed)) {
          let translatedCount = 0;
          for (const entry of parsed) {
            const localIdx = Number(entry?.i);
            if (Number.isInteger(localIdx) && localIdx >= 0 && localIdx < missIndices.length && typeof entry?.t === 'string' && entry.t.trim()) {
              const origIdx = missIndices[localIdx];
              const origStr = missTexts[localIdx];
              const trStr = entry.t.trim();
              results[origIdx] = trStr;
              batchMemCache.set(`${langCfg.code}::${origStr}`, trStr);
              translatedCount++;
            }
          }
          if (translatedCount > 0) {
            return { translations: results, usedAI: true };
          }
        }
      }
    } catch (err) {
      console.warn(`translateBatch failed on ${modelName}:`, err);
    }
  }

  // Secondary resilient fallback so transient Gemini drops never stall UI translation
  try {
    const joined = missTexts.join('\n@@SEP@@\n');
    const freeOut = await fallbackTranslateViaFreeAPIs(joined, langCfg.code);
    if (freeOut) {
      const splitOut = freeOut.split(/\n?\s*@@SEP@@\s*\n?/);
      if (splitOut.length === missTexts.length) {
        splitOut.forEach((trRaw, localIdx) => {
          const origIdx = missIndices[localIdx];
          const origStr = missTexts[localIdx];
          const trStr = trRaw.trim() || origStr;
          results[origIdx] = trStr;
          batchMemCache.set(`${langCfg.code}::${origStr}`, trStr);
        });
        return { translations: results, usedAI: true };
      }
    }
  } catch {}

  return { translations: results, usedAI: false };
}

export async function translateStructuredProblem(input: {
  cacheKey?: string;
  title?: string;
  text: string;
  oneLiner?: string;
  examples?: Array<{ input?: string; output?: string; explanation?: string }>;
  constraints?: string[];
  optimalApproach?: string;
  targetLang: string;
}) {
  const langCfg = getLanguageConfig(input.targetLang);
  if (langCfg.code === 'en') {
    return {
      title: input.title || '',
      text: input.text,
      oneLiner: input.oneLiner || '',
      examples: input.examples || [],
      constraints: input.constraints || [],
      optimalApproach: input.optimalApproach || '',
      language: 'en',
      cached: true,
    };
  }

  const contentSig = `${(input.text || '').length}::${(input.text || '').slice(0, 40)}`;
  const memKey = input.cacheKey
    ? `${langCfg.code}::${input.cacheKey}::${contentSig}`
    : `${langCfg.code}::${(input.title || '').slice(0, 60)}::${contentSig}`;

  if (questionMemCache.has(memKey)) {
    return { ...questionMemCache.get(memKey), cached: true, usedAI: true };
  }

  const exampleExplanations = Array.isArray(input.examples)
    ? input.examples.map((ex) => ex.explanation || '')
    : [];

  const prompt = `Translate this coding / technical interview problem completely into ${langCfg.name} (${langCfg.nativeName}).
CRITICAL RULES:
- YOU MUST translate BOTH the problem "title" AND EVERY English sentence/phrase in "text", "oneLiner", "exampleExplanations", "constraints" (including phrases like "Time Complexity Target:", "Memory Complexity Target:", "Only one valid answer exists."), and "optimalApproach" into ${langCfg.name} (${langCfg.nativeName})!
- Keep leading "#1 · " or "[CP #E01] " numbers and translate the English problem name into natural ${langCfg.name} (e.g. "#1 · Two Sum" -> "#1 · Suma de dos números" in Spanish, "#1 · दो संख्याओं का योग" in Hindi, "#1 · Somme de deux nombres" in French).
- Preserve ONLY variable identifiers (e.g. nums, target, s, root, dp[i]), Big-O tokens (e.g. O(n)), numbers, and math inequalities (<=, >=, ==, 10^4) untouched.
- Return valid JSON ONLY with keys: "title", "text", "oneLiner", "exampleExplanations" (array of strings), "constraints" (array of strings), "optimalApproach".

Input JSON:
${JSON.stringify({
  title: input.title || '',
  text: (input.text || '').slice(0, 8000),
  oneLiner: input.oneLiner || '',
  exampleExplanations,
  constraints: Array.isArray(input.constraints) ? input.constraints : [],
  optimalApproach: input.optimalApproach || '',
})}`;

  for (const modelName of TRANSLATE_MODELS) {
    const model = getGeminiModel(modelName);
    if (!model) continue;
    try {
      const res = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1 },
      });
      const raw = res.response?.text?.() || '';
      const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (typeof parsed.text === 'string' && parsed.text.trim()) {
          const translatedExamples = Array.isArray(input.examples)
            ? input.examples.map((ex, i) => ({
                ...ex,
                explanation:
                  Array.isArray(parsed.exampleExplanations) && typeof parsed.exampleExplanations[i] === 'string' && parsed.exampleExplanations[i].trim()
                    ? parsed.exampleExplanations[i].trim()
                    : ex.explanation,
              }))
            : [];

          const resultObj = {
            title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : input.title || '',
            text: parsed.text.trim(),
            oneLiner: typeof parsed.oneLiner === 'string' && parsed.oneLiner.trim() ? parsed.oneLiner.trim() : input.oneLiner || '',
            examples: translatedExamples,
            constraints:
              Array.isArray(parsed.constraints) && parsed.constraints.length > 0
                ? parsed.constraints.map((c: any) => String(c))
                : input.constraints || [],
            optimalApproach:
              typeof parsed.optimalApproach === 'string' && parsed.optimalApproach.trim()
                ? parsed.optimalApproach.trim()
                : input.optimalApproach || '',
            language: langCfg.code,
            cached: false,
            usedAI: true,
          };
          questionMemCache.set(memKey, resultObj);
          if (questionMemCache.size > 500) {
            const firstKey = questionMemCache.keys().next().value;
            if (firstKey) questionMemCache.delete(firstKey);
          }
          return resultObj;
        }
      }
    } catch (err) {
      console.warn(`translateStructuredProblem failed on ${modelName}:`, err);
    }
  }

  // Secondary resilient single-stream fallback so coding problem statements ALWAYS translate cleanly
  try {
    const titleStr = input.title || '';
    const prefixMatch = titleStr.match(/^((?:#\d+|\[CP\s*#[^\]]+\])\s*[·:\-]?\s*)(.+)$/i);
    const titlePrefix = prefixMatch ? prefixMatch[1] : '';
    const titleBody = prefixMatch ? prefixMatch[2] : titleStr;

    const trTitleBody = titleBody ? await fallbackTranslateViaFreeAPIs(titleBody, langCfg.code) : null;
    const trText = input.text ? await fallbackTranslateViaFreeAPIs(input.text.slice(0, 3500), langCfg.code) : null;
    const trOneLiner = input.oneLiner ? await fallbackTranslateViaFreeAPIs(input.oneLiner, langCfg.code) : null;
    const trApproach = input.optimalApproach ? await fallbackTranslateViaFreeAPIs(input.optimalApproach, langCfg.code) : null;
    const trExplanationsStr = exampleExplanations.some(Boolean)
      ? await fallbackTranslateViaFreeAPIs(exampleExplanations.join('\n@@EX@@\n'), langCfg.code)
      : null;
    const trConstraintsStr = Array.isArray(input.constraints) && input.constraints.length > 0
      ? await fallbackTranslateViaFreeAPIs(input.constraints.join('\n@@CN@@\n'), langCfg.code)
      : null;

    if (trText || trTitleBody) {
      const splitEx = trExplanationsStr ? trExplanationsStr.split(/\n?\s*@@EX@@\s*\n?/) : [];
      const splitCn = trConstraintsStr ? trConstraintsStr.split(/\n?\s*@@CN@@\s*\n?/) : [];
      const translatedExamples = Array.isArray(input.examples)
        ? input.examples.map((ex, i) => ({
            ...ex,
            explanation: splitEx[i]?.trim() || ex.explanation,
          }))
        : [];
      const resultObj = {
        title: trTitleBody ? `${titlePrefix}${trTitleBody}` : titleStr,
        text: trText || input.text,
        oneLiner: trOneLiner || input.oneLiner || '',
        examples: translatedExamples,
        constraints:
          splitCn.length === (input.constraints || []).length && splitCn.length > 0
            ? splitCn.map((c) => c.trim())
            : input.constraints || [],
        optimalApproach: trApproach || input.optimalApproach || '',
        language: langCfg.code,
        cached: false,
        usedAI: true,
      };
      questionMemCache.set(memKey, resultObj);
      return resultObj;
    }
  } catch (err) {
    console.warn('translateStructuredProblem free fallback failed:', err);
  }

  return {
    title: input.title || '',
    text: input.text,
    oneLiner: input.oneLiner || '',
    examples: input.examples || [],
    constraints: input.constraints || [],
    optimalApproach: input.optimalApproach || '',
    language: langCfg.code,
    cached: false,
    usedAI: false,
  };
}

export async function translateQuestionCached(
  questionId: string,
  title: string | null | undefined,
  text: string,
  targetLang: string
): Promise<{ title: string; text: string; language: string; cached: boolean }> {
  const langCfg = getLanguageConfig(targetLang);
  const safeTitle = title || '';
  if (langCfg.code === 'en') {
    return { title: safeTitle, text, language: 'en', cached: true };
  }

  try {
    const cached = await prisma.questionTranslation.findUnique({
      where: { questionId_language: { questionId, language: langCfg.code } },
    });
    if (cached) {
      return {
        title: cached.translatedTitle || safeTitle,
        text: cached.translatedText,
        language: langCfg.code,
        cached: true,
      };
    }

    for (const modelName of TRANSLATE_MODELS) {
      const model = getGeminiModel(modelName);
      if (!model) continue;
      try {
        const prompt = `Translate this technical interview problem into ${langCfg.name} (${langCfg.nativeName}).
Preserve all HTML tags, code snippets, mathematical constraints, and variable names untouched.
Return valid JSON ONLY in this format: {"title": "...", "text": "..."}

Title: ${safeTitle}
Body: ${text}`;
        const res = await model.generateContent(prompt);
        const raw = res.response?.text?.() || '';
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (parsed.text) {
            await prisma.questionTranslation.create({
              data: {
                questionId,
                language: langCfg.code,
                translatedTitle: parsed.title || safeTitle,
                translatedText: parsed.text,
              },
            }).catch(() => {});
            return {
              title: parsed.title || safeTitle,
              text: parsed.text,
              language: langCfg.code,
              cached: false,
            };
          }
        }
      } catch {}
    }

    const gtxTitle = safeTitle ? await fallbackTranslateViaFreeAPIs(safeTitle, langCfg.code) : null;
    const gtxText = await fallbackTranslateViaFreeAPIs(text.slice(0, 3500), langCfg.code);
    if (gtxText) {
      await prisma.questionTranslation.create({
        data: {
          questionId,
          language: langCfg.code,
          translatedTitle: gtxTitle || safeTitle,
          translatedText: gtxText,
        },
      }).catch(() => {});
      return {
        title: gtxTitle || safeTitle,
        text: gtxText,
        language: langCfg.code,
        cached: false,
      };
    }
  } catch (err) {
    console.warn('Question translation cache fallback:', err);
  }

  return { title: safeTitle, text, language: langCfg.code, cached: false };
}

export interface LocalizedEmailCopy {
  greeting: string;
  ctaLabel: string;
  assessmentLabel: string;
  fallbackLinkLabel: string;
  defaultSubject: string;
  defaultBody: string;
  selectionBadge: string;
  rejectionBadge: string;
  defaultSelectionSubject: string;
  defaultSelectionBody: string;
  defaultRejectionSubject: string;
  defaultRejectionBody: string;
}

export function getLocalizedEmailCopy(
  lang: string,
  vars: { candidateName: string; orgName: string; interviewTitle?: string; jobTitle?: string }
): LocalizedEmailCopy {
  const code = getLanguageConfig(lang).code;
  const { candidateName, orgName, interviewTitle = 'Technical Assessment', jobTitle = 'Software Engineer' } = vars;

  const map: Record<string, LocalizedEmailCopy> = {
    en: {
      greeting: `Hello ${candidateName},`,
      ctaLabel: '🚀 Start Technical Assessment Session →',
      assessmentLabel: 'Interview Assessment',
      fallbackLinkLabel: 'Or click/copy this direct link:',
      defaultSubject: `🎉 Invitation to Technical Assessment: ${interviewTitle} at ${orgName}`,
      defaultBody: `Hello ${candidateName}! 🎉\n\nWe are thrilled to invite you to take the technical assessment for ${interviewTitle} at ${orgName}!\n\nYou will also meet Nora, our multilingual AI interviewer, ready to assist and evaluate your skills. Click the button below when ready.`,
      selectionBadge: 'SELECTION NOTICE',
      rejectionBadge: 'APPLICATION UPDATE',
      defaultSelectionSubject: `🎉 Selection Offer: ${jobTitle} at ${orgName}`,
      defaultSelectionBody: `Congratulations ${candidateName}!\n\nWe are delighted to inform you that following your technical assessment, you have been SELECTED for the ${jobTitle} role at ${orgName}. Our team will follow up with next steps shortly.`,
      defaultRejectionSubject: `Update regarding your application for ${jobTitle} at ${orgName}`,
      defaultRejectionBody: `Dear ${candidateName},\n\nThank you for completing the technical assessment for ${jobTitle} at ${orgName}. After careful review, we will not be moving forward at this time. We wish you every success ahead.`,
    },
    es: {
      greeting: `Hola ${candidateName},`,
      ctaLabel: '🚀 Iniciar Sesión de Evaluación Técnica →',
      assessmentLabel: 'Evaluación Técnica',
      fallbackLinkLabel: 'O copia/abre este enlace directo:',
      defaultSubject: `🎉 Invitación a Evaluación Técnica: ${interviewTitle} en ${orgName}`,
      defaultBody: `¡Hola ${candidateName}! 🎉\n\nNos complace invitarte a realizar la evaluación técnica para ${interviewTitle} en ${orgName}.\n\nNora AI te acompañará durante la entrevista en tu idioma. Haz clic en el botón cuando estés listo.`,
      selectionBadge: 'OFERTA DE SELECCIÓN',
      rejectionBadge: 'ACTUALIZACIÓN DE CANDIDATURA',
      defaultSelectionSubject: `🎉 Oferta de Selección: ${jobTitle} en ${orgName}`,
      defaultSelectionBody: `¡Felicidades ${candidateName}!\n\nNos alegra informarte que has sido SELECCIONADO/A para el puesto de ${jobTitle} en ${orgName}. Nuestro equipo se pondrá en contacto contigo pronto.`,
      defaultRejectionSubject: `Actualización sobre tu candidatura para ${jobTitle} en ${orgName}`,
      defaultRejectionBody: `Estimado/a ${candidateName},\n\nGracias por completar la evaluación técnica para ${jobTitle} en ${orgName}. En esta ocasión no avanzaremos con tu candidatura. ¡Te deseamos mucho éxito!`,
    },
    fr: {
      greeting: `Bonjour ${candidateName},`,
      ctaLabel: '🚀 Démarrer l’Évaluation Technique →',
      assessmentLabel: 'Évaluation Technique',
      fallbackLinkLabel: 'Ou copiez/ouvrez ce lien direct :',
      defaultSubject: `🎉 Invitation à l’Évaluation Technique : ${interviewTitle} chez ${orgName}`,
      defaultBody: `Bonjour ${candidateName} ! 🎉\n\nNous sommes ravis de vous inviter à passer l’évaluation technique pour ${interviewTitle} chez ${orgName}.\n\nNora AI vous guidera durant l’entretien. Cliquez ci-dessous dès que vous êtes prêt.`,
      selectionBadge: 'AVIS DE SÉLECTION',
      rejectionBadge: 'MISE À JOUR DE CANDIDATURE',
      defaultSelectionSubject: `🎉 Offre de Sélection : ${jobTitle} chez ${orgName}`,
      defaultSelectionBody: `Félicitations ${candidateName} !\n\nSuite à votre évaluation technique, nous avons le plaisir de vous annoncer votre SÉLECTION pour le poste de ${jobTitle} chez ${orgName}.`,
      defaultRejectionSubject: `Mise à jour concernant votre candidature pour ${jobTitle} chez ${orgName}`,
      defaultRejectionBody: `Bonjour ${candidateName},\n\nMerci d’avoir complété l’évaluation technique chez ${orgName}. Après examen, nous ne donnons pas suite à votre candidature pour le moment.`,
    },
    de: {
      greeting: `Hallo ${candidateName},`,
      ctaLabel: '🚀 Technisches Assessment starten →',
      assessmentLabel: 'Technisches Assessment',
      fallbackLinkLabel: 'Oder nutzen Sie diesen direkten Link:',
      defaultSubject: `🎉 Einladung zum Assessment: ${interviewTitle} bei ${orgName}`,
      defaultBody: `Hallo ${candidateName}! 🎉\n\nWir freuen uns, Sie zum technischen Assessment für ${interviewTitle} bei ${orgName} einzuladen.\n\nNora AI begleitet Sie interaktiv durch das Gespräch. Klicken Sie unten, wenn Sie bereit sind.`,
      selectionBadge: 'AUSWAHLBESCHEID',
      rejectionBadge: 'BEWERBUNGSSTATUS',
      defaultSelectionSubject: `🎉 Zusage: ${jobTitle} bei ${orgName}`,
      defaultSelectionBody: `Herzlichen Glückwunsch ${candidateName}!\n\nWir freuen uns, Ihnen mitteilen zu können, dass Sie für die Position ${jobTitle} bei ${orgName} ausgewählt wurden.`,
      defaultRejectionSubject: `Rückmeldung zu Ihrer Bewerbung als ${jobTitle} bei ${orgName}`,
      defaultRejectionBody: `Hallo ${candidateName},\n\nvielen Dank für Ihre Teilnahme am Assessment bei ${orgName}. Leider können wir Ihre Bewerbung aktuell nicht weiter berücksichtigen.`,
    },
    pt: {
      greeting: `Olá ${candidateName},`,
      ctaLabel: '🚀 Iniciar Avaliação Técnica →',
      assessmentLabel: 'Avaliação Técnica',
      fallbackLinkLabel: 'Ou copie/abra este link direto:',
      defaultSubject: `🎉 Convite para Avaliação Técnica: ${interviewTitle} na ${orgName}`,
      defaultBody: `Olá ${candidateName}! 🎉\n\nTemos o prazer de convidá-lo(a) para a avaliação técnica de ${interviewTitle} na ${orgName}.\n\nA Nora AI conduzirá sua entrevista. Clique abaixo quando estiver pronto(a).`,
      selectionBadge: 'AVISO DE SELEÇÃO',
      rejectionBadge: 'ATUALIZAÇÃO DA CANDIDATURA',
      defaultSelectionSubject: `🎉 Aprovação: ${jobTitle} na ${orgName}`,
      defaultSelectionBody: `Parabéns ${candidateName}!\n\nVocê foi SELECIONADO(A) para a vaga de ${jobTitle} na ${orgName}. Em breve enviaremos os próximos passos.`,
      defaultRejectionSubject: `Atualização sobre sua candidatura para ${jobTitle} na ${orgName}`,
      defaultRejectionBody: `Olá ${candidateName},\n\nAgradecemos por participar da avaliação técnica na ${orgName}. Neste momento, seguiremos com outros perfis.`,
    },
    hi: {
      greeting: `नमस्ते ${candidateName},`,
      ctaLabel: '🚀 तकनीकी मूल्यांकन सत्र शुरू करें →',
      assessmentLabel: 'तकनीकी मूल्यांकन',
      fallbackLinkLabel: 'या यह सीधा लिंक कॉपी/खोलें:',
      defaultSubject: `🎉 तकनीकी मूल्यांकन का निमंत्रण: ${interviewTitle} (${orgName})`,
      defaultBody: `नमस्ते ${candidateName}! 🎉\n\nहमें आपको ${orgName} में ${interviewTitle} के तकनीकी मूल्यांकन के लिए आमंत्रित करते हुए खुशी हो रही है।\n\nहमारी AI इंटरव्यूअर Nora आपके साथ इंटरव्यू में सहायता करेगी। शुरू करने के लिए नीचे क्लिक करें।`,
      selectionBadge: 'चयन सूचना',
      rejectionBadge: 'आवेदन अपडेट',
      defaultSelectionSubject: `🎉 चयन बधाई: ${jobTitle} — ${orgName}`,
      defaultSelectionBody: `बधाई हो ${candidateName}!\n\nआपके तकनीकी मूल्यांकन के आधार पर आपको ${orgName} में ${jobTitle} पद के लिए चुन लिया गया है।`,
      defaultRejectionSubject: `${orgName} में ${jobTitle} आवेदन के संबंध में अपडेट`,
      defaultRejectionBody: `प्रिय ${candidateName},\n\n${orgName} में मूल्यांकन पूरा करने के लिए धन्यवाद। समीक्षा के बाद, हम इस समय आपके आवेदन को आगे नहीं बढ़ा रहे हैं।`,
    },
    ja: {
      greeting: `${candidateName} 様`,
      ctaLabel: '🚀 技術評価セッションを開始 →',
      assessmentLabel: '技術評価テスト',
      fallbackLinkLabel: 'または直接リンクをご利用ください:',
      defaultSubject: `🎉 技術評価のご案内: ${interviewTitle} (${orgName})`,
      defaultBody: `${candidateName} 様\n\n${orgName} の ${interviewTitle} 技術評価へご招待いたします。\nAIインタビュアーNoraが対応いたします。準備が整いましたら下のボタンより開始してください。`,
      selectionBadge: '合格通知',
      rejectionBadge: '選考結果のお知らせ',
      defaultSelectionSubject: `🎉 選考通過のご連絡: ${jobTitle} (${orgName})`,
      defaultSelectionBody: `${candidateName} 様\n\n技術評価の結果、${orgName} の ${jobTitle} ポジションに合格されましたことをお知らせいたします。`,
      defaultRejectionSubject: `${orgName} ${jobTitle} 選考結果について`,
      defaultRejectionBody: `${candidateName} 様\n\nこの度は ${orgName} の技術評価にご参加いただきありがとうございました。慎重に検討した結果、今回は見送らせていただくこととなりました。`,
    },
    ar: {
      greeting: `مرحباً ${candidateName}،`,
      ctaLabel: '🚀 ابدأ جلسة التقييم التقني ←',
      assessmentLabel: 'التقييم التقني',
      fallbackLinkLabel: 'أو انسخ/افتح هذا الرابط المباشر:',
      defaultSubject: `🎉 دعوة للتقييم التقني: ${interviewTitle} في ${orgName}`,
      defaultBody: `مرحباً ${candidateName}! 🎉\n\nيسعدنا دعوتك لإجراء التقييم التقني لوظيفة ${interviewTitle} في ${orgName}.\nستقوم Nora AI بمرافقتك في المقابلة بلغتك. اضغط على الزر أدناه عندما تكون جاهزاً.`,
      selectionBadge: 'إشعار قبول',
      rejectionBadge: 'تحديث الطلب',
      defaultSelectionSubject: `🎉 عرض قبول: ${jobTitle} في ${orgName}`,
      defaultSelectionBody: `تهانينا ${candidateName}!\n\nيسرنا إبلاغك بأنه قد تم اختيارك لوظيفة ${jobTitle} في ${orgName} بناءً على أدائك المتميز.`,
      defaultRejectionSubject: `تحديث بخصوص طلبك لوظيفة ${jobTitle} في ${orgName}`,
      defaultRejectionBody: `عزيزي/عزيزتي ${candidateName}،\n\nشكراً لإكمالك التقييم التقني في ${orgName}. نأسف لإبلاغك بأننا لن نتمكن من المضي قدماً في طلبك حالياً.`,
    },
    zh: {
      greeting: `您好 ${candidateName}，`,
      ctaLabel: '🚀 开始技术评估面试 →',
      assessmentLabel: '技术评估',
      fallbackLinkLabel: '或复制/打开此直接链接：',
      defaultSubject: `🎉 技术评估邀请：${orgName} - ${interviewTitle}`,
      defaultBody: `您好 ${candidateName}！🎉\n\n很高兴邀请您参加 ${orgName} 的 ${interviewTitle} 技术评估。我们的 AI 面试官 Nora 将为您提供多语言交互评估。准备好后请点击下方按钮开始。`,
      selectionBadge: '录用通知',
      rejectionBadge: '申请进度更新',
      defaultSelectionSubject: `🎉 录用意向：${orgName} - ${jobTitle}`,
      defaultSelectionBody: `祝贺您 ${candidateName}！\n\n您已通过 ${orgName} ${jobTitle} 岗位的技术评估，我们团队将很快与您联系后续事宜。`,
      defaultRejectionSubject: `关于 ${orgName} ${jobTitle} 职位的评估更新`,
      defaultRejectionBody: `您好 ${candidateName}，\n\n感谢您参加 ${orgName} 的技术评估。经过仔细评估，我们暂时无法推进您的申请，祝您前程似锦。`,
    },
    ko: {
      greeting: `안녕하세요 ${candidateName}님,`,
      ctaLabel: '🚀 기술 평가 세션 시작하기 →',
      assessmentLabel: '기술 평가',
      fallbackLinkLabel: '또는 아래 직접 링크를 사용하세요:',
      defaultSubject: `🎉 기술 평가 초대: ${orgName} - ${interviewTitle}`,
      defaultBody: `안녕하세요 ${candidateName}님! 🎉\n\n${orgName}의 ${interviewTitle} 기술 평가에 초대합니다.\nAI 면접관 Nora가 다국어로 면접을 진행합니다. 준비되시면 아래 버튼을 클릭해 주세요.`,
      selectionBadge: '합격 안내',
      rejectionBadge: '지원 결과 안내',
      defaultSelectionSubject: `🎉 최종 합격 안내: ${orgName} - ${jobTitle}`,
      defaultSelectionBody: `축하합니다 ${candidateName}님!\n\n기술 평가 결과 ${orgName}의 ${jobTitle} 포지션에 최종 선정되셨습니다.`,
      defaultRejectionSubject: `${orgName} ${jobTitle} 지원 결과 안내`,
      defaultRejectionBody: `안녕하세요 ${candidateName}님,\n\n${orgName} 기술 평가에 응시해 주셔서 감사합니다. 아쉽게도 이번 채용에서는 모시지 못하게 되었습니다.`,
    },
  };

  return map[code] || map.en;
}
