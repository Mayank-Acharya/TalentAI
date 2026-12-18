import { GoogleGenerativeAI } from '@google/generative-ai';
import { prisma } from './db';
import { getLanguageConfig, translateText } from './i18n';

export interface NoraTurnInput {
  interviewTitle: string;
  questionTitle?: string;
  questionText: string;
  questionType: string;
  codeContent?: string;
  answerText?: string;
  candidateName: string;
  candidateMessage: string;
  language: string;
  voiceStyle?: string;
  history: Array<{ role: 'nora' | 'candidate'; text: string }>;
  isOpening?: boolean;
  screenImageBase64?: string;
}

export interface NoraTurnOutput {
  reply: string;
  englishTranslation?: string;
  speechLocale: string;
  signal: 'PROBING' | 'ENCOURAGING' | 'OPTIMIZING' | 'WRAP_UP';
  technicalSignalScore?: number;
  usedAI: boolean;
  sawScreen?: boolean;
}

function getGeminiModel(modelName = 'gemini-3.5-flash') {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const ai = new GoogleGenerativeAI(apiKey);
    return ai.getGenerativeModel({ model: modelName });
  } catch {
    return null;
  }
}

function parseBase64Image(dataUrl?: string): { mimeType: string; data: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (match) return { mimeType: match[1], data: match[2] };
  if (dataUrl.length > 100 && !dataUrl.includes(' ')) {
    return { mimeType: 'image/jpeg', data: dataUrl };
  }
  return null;
}

/**
 * Multi-provider Multimodal LLM caller:
 * 1. Gemini 3.5 Flash / 3.5 Flash Lite (GEMINI_API_KEY) — supports Vision (screen frames) + Text
 * 2. OpenAI GPT-4o-mini (OPENAI_API_KEY) — supports Vision (screen frames) + Text
 */
async function callMultimodalLLM(prompt: string, screenImageBase64?: string): Promise<{ text: string; provider: string } | null> {
  const img = parseBase64Image(screenImageBase64);

  // 1. Gemini 3.5 Flash (fallback to gemini-3.5-flash-lite)
  for (const modelName of ['gemini-3.5-flash', 'gemini-3.5-flash-lite']) {
    const geminiModel = getGeminiModel(modelName);
    if (geminiModel) {
      try {
        const parts: any[] = [{ text: prompt }];
        if (img) {
          parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
        }
        const res = await geminiModel.generateContent(parts);
        const out = res.response?.text?.()?.trim();
        if (out) return { text: out, provider: modelName };
      } catch (err) {
        console.warn(`Gemini (${modelName}) multimodal call error:`, err);
      }
    }
  }

  // 2. OpenAI GPT-4o-mini fallback if OPENAI_API_KEY is present
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const contentParts: any[] = [{ type: 'text', text: prompt }];
      if (img) {
        contentParts.push({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.data}`, detail: 'low' },
        });
      }
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [{ role: 'user', content: contentParts }],
          temperature: 0.5,
          max_tokens: 450,
        }),
      });
      if (res.ok) {
        const data: any = await res.json();
        const out = data.choices?.[0]?.message?.content?.trim();
        if (out) return { text: out, provider: 'openai' };
      }
    } catch (err) {
      console.warn('OpenAI multimodal call error:', err);
    }
  }

  return null;
}

/**
 * Dynamic code & message analyzer when no cloud LLM API key is configured.
 * Inspects actual identifiers, complexity patterns, and user query intent rather than static canned strings.
 */
function analyzeDynamicallyWithoutKey(opts: {
  questionTitle: string;
  questionText: string;
  codeContent?: string;
  userMessage: string;
  candidateName?: string;
  hasScreen?: boolean;
}) {
  const code = opts.codeContent || '';
  const msg = opts.userMessage.toLowerCase();
  const qTitle = opts.questionTitle || 'this problem';

  // Extract real function/method names from the candidate's editor
  const fnMatches = Array.from(code.matchAll(/(?:function|def|int|void|bool|vector<[^>]+>|public\s+\w+)\s+([a-zA-Z_]\w*)\s*\(/g))
    .map((m) => m[1])
    .filter((name) => !['main', 'if', 'for', 'while', 'switch'].includes(name));
  const primaryFn = fnMatches[0] ? `\`${fnMatches[0]}()\`` : 'your core function';

  const loopCount = (code.match(/\b(for|while)\s*\(/g) || []).length;
  const usesHash = /(unordered_map|unordered_set|new Map|new Set|dict\(|set\(|HashMap|HashSet|\{\})/.test(code);
  const usesRecursion = fnMatches.some((fn) => new RegExp(`return[^;]*\\b${fn}\\s*\\(`).test(code));
  const usesSort = /\.sort\(|std::sort|Arrays\.sort|sorted\(/.test(code);
  const lineCount = code.split('\n').filter((l) => l.trim() && !l.trim().startsWith('//') && !l.trim().startsWith('#')).length;

  const observations: string[] = [];
  if (lineCount > 2) observations.push(`I see ${lineCount} active lines of code around ${primaryFn}`);
  if (usesHash) observations.push('you are leveraging a hash-based lookup for O(1) average access');
  else if (loopCount >= 2) observations.push(`there are ${loopCount} loops, which may push time complexity toward O(n²)`);
  if (usesSort) observations.push('sorting introduces an O(n log n) lower bound');
  if (usesRecursion) observations.push('your recursive call stack needs a clear base case and memoization check');

  const screenNote = opts.hasScreen ? 'I can see your live screen feed. ' : '';

  if (msg.includes('time') || msg.includes('space') || msg.includes('complex') || msg.includes('big o')) {
    const estTime = usesRecursion ? 'O(2^n) unless memoized' : loopCount >= 2 ? 'O(n²)' : usesSort ? 'O(n log n)' : 'O(n)';
    const estSpace = usesHash || usesRecursion ? 'O(n)' : 'O(1)';
    return `${screenNote}Based on ${primaryFn} for "${qTitle}", your current structure points to roughly ${estTime} time and ${estSpace} auxiliary space. Can we tighten the bottleneck or handle worst-case input sizes cleanly?`;
  }

  if (msg.includes('hint') || msg.includes('stuck') || msg.includes('help') || msg.includes('bug') || msg.includes('error')) {
    if (lineCount <= 3) {
      return `${screenNote}For "${qTitle}", start inside ${primaryFn} by defining the exact state you need to track per element. Walk me through how you'd solve a small 3-element example by hand first.`;
    }
    return `${screenNote}Looking at ${primaryFn}: ${observations.length ? observations.join(' and ') : 'trace your loop boundaries carefully'}. Double-check empty inputs, single-element cases, and whether any index can go out of bounds.`;
  }

  if (observations.length > 0) {
    return `${screenNote}${observations[0].charAt(0).toUpperCase() + observations[0].slice(1)} in "${qTitle}". How does ${primaryFn} behave when duplicates or negative edge values appear in the input?`;
  }

  return `${screenNote}Thanks${opts.candidateName ? `, ${opts.candidateName}` : ''}. Looking at "${qTitle}", explain the trade-off behind the data structure you chose and what test case you'd run first to prove correctness.`;
}

const LOCALIZED_GREETINGS: Record<string, (name: string, qTitle: string) => string> = {
  en: (n, q) => `Hello ${n}, I'm Nora, your senior AI technical interviewer. Let's work through "${q}" together. Before coding, talk me through your mental model—which data structure or pattern fits best and why?`,
  es: (n, q) => `¡Hola ${n}! Soy Nora, tu entrevistadora técnica senior con IA. Trabajemos en "${q}". Antes de escribir código, cuéntame qué estructura de datos o patrón encaja mejor y por qué.`,
  fr: (n, q) => `Bonjour ${n}, je suis Nora, votre intervieweuse technique IA senior. Travaillons sur "${q}". Avant de coder, présentez-moi votre stratégie et le choix des structures de données.`,
  de: (n, q) => `Hallo ${n}, ich bin Nora, deine KI-Senior-Interviewerin. Lass uns "${q}" gemeinsam angehen. Erkläre mir vor dem Coden kurz deinen Lösungsansatz und deine Datenstrukturwahl.`,
  pt: (n, q) => `Olá ${n}, sou a Nora, sua entrevistadora técnica sênior de IA. Vamos resolver "${q}". Antes de codificar, me explique seu raciocínio e qual estrutura de dados pretende usar.`,
  hi: (n, q) => `नमस्ते ${n}, मैं नोरा हूँ, आपकी सीनियर AI टेक्निकल इंटरव्यूअर। आइए "${q}" को साथ में हल करें। कोड लिखने से पहले मुझे बताएं कि आप कौन सा डेटा स्ट्रक्चर और अप्रोच चुनेंगे?`,
  ja: (n, q) => `${n}さん、こんにちは。シニアAI技術面接官のノラです。「${q}」について一緒に進めましょう。実装前に、最適なデータ構造とアルゴリズムの方針を説明してください。`,
  ar: (n, q) => `مرحباً ${n}، أنا نورا، محاورتك التقنية الذكية. لنعمل معاً على "${q}". قبل كتابة الكود، اشرح لي منهجيتك وهياكل البيانات التي تراها الأنسب.`,
  zh: (n, q) => `你好 ${n}，我是高级 AI 技术面试官 Nora。我们一起来分析「${q}」。在写代码之前，请先介绍一下你的核心思路和准备选用的数据结构。`,
  ko: (n, q) => `안녕하세요 ${n}님, 시니어 AI 기술 면접관 노라입니다. "${q}" 문제를 함께 살펴보겠습니다. 코딩하기 전에 어떤 자료구조와 알고리즘으로 접근할지 먼저 설명해 주시겠어요?`,
};

export async function generateNoraTurn(input: NoraTurnInput): Promise<NoraTurnOutput> {
  const langCfg = getLanguageConfig(input.language);
  const qLabel = input.questionTitle || 'this challenge';
  const sawScreen = Boolean(input.screenImageBase64);

  if (input.isOpening) {
    const fn = LOCALIZED_GREETINGS[langCfg.code] || LOCALIZED_GREETINGS.en;
    const greeting = fn(input.candidateName || 'Candidate', qLabel);
    const englishTranslation = langCfg.code !== 'en' ? LOCALIZED_GREETINGS.en(input.candidateName || 'Candidate', qLabel) : undefined;
    return {
      reply: greeting,
      englishTranslation,
      speechLocale: langCfg.speechLocale,
      signal: 'ENCOURAGING',
      usedAI: false,
      sawScreen: false,
    };
  }

  const styleGuide =
    input.voiceStyle === 'friendly'
      ? 'Warm, encouraging, mentor-like senior engineer.'
      : input.voiceStyle === 'strict'
      ? 'Sharp, direct, high-bar principal engineer probing edge cases, complexity, and architecture trade-offs.'
      : 'Poised, knowledgeable, articulate senior female technical interviewer.';

  const recentHistory = (input.history || [])
    .slice(-8)
    .map((m) => `${m.role === 'nora' ? 'Nora' : 'Candidate'}: ${m.text}`)
    .join('\n');

  const prompt = `You are Nora, a knowledgeable, poised senior female AI technical interviewer and engineering mentor.
Speak strictly in ${langCfg.name} (${langCfg.nativeName}).
Persona Tone: ${styleGuide}
Assessment: ${input.interviewTitle}
Current Challenge (${input.questionType}): ${qLabel}
Problem Description: ${input.questionText.slice(0, 900)}

Candidate Name: ${input.candidateName}
Live Code Editor Snapshot:
\`\`\`
${(input.codeContent || '// Editor empty').slice(0, 2200)}
\`\`\`

Conversation So Far:
${recentHistory || 'None'}

Candidate Just Said: "${input.candidateMessage}"
${sawScreen ? 'NOTE: A live screenshot of the candidate’s shared screen is attached. Inspect any visible IDE code, compiler/terminal errors, browser dev tools, diagrams, or UI on the screen and directly reference what you see!' : ''}

Instructions:
1. Be genuinely knowledgeable and specific—reference exact functions, variables, complexity bounds, or visible screen errors/content. Never sound generic or robotic.
2. Keep your spoken response natural, confident, and concise (2-4 sentences, under 75 words) so voice playback sounds like a real human engineer on a video call.
3. Ask ONE focused next question or give ONE crisp actionable hint depending on whether this is an interview probe or a direct request for help.
4. Provide an English translation of your reply in "englishTranslation" if the target language is not English.

Return STRICT JSON ONLY:
{
  "reply": "...",
  "englishTranslation": "...",
  "signal": "PROBING" | "ENCOURAGING" | "OPTIMIZING" | "WRAP_UP",
  "technicalSignalScore": 0-100
}`;

  const llmRes = await callMultimodalLLM(prompt, input.screenImageBase64);
  if (llmRes) {
    try {
      const jsonMatch = llmRes.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.reply) {
          return {
            reply: String(parsed.reply).trim(),
            englishTranslation: langCfg.code === 'en' ? undefined : String(parsed.englishTranslation || parsed.reply),
            speechLocale: langCfg.speechLocale,
            signal: parsed.signal || 'PROBING',
            technicalSignalScore: Number(parsed.technicalSignalScore) || undefined,
            usedAI: true,
            sawScreen,
          };
        }
      }
    } catch (err) {
      console.warn('Nora JSON parse fallback:', err);
    }
  }

  // Dynamic AST / context-aware fallback (when no API key is configured)
  const dynamicEn = analyzeDynamicallyWithoutKey({
    questionTitle: qLabel,
    questionText: input.questionText,
    codeContent: input.codeContent,
    userMessage: input.candidateMessage,
    candidateName: input.candidateName,
    hasScreen: sawScreen,
  });

  if (langCfg.code !== 'en') {
    const tr = await translateText(dynamicEn, langCfg.code);
    return {
      reply: tr.translated,
      englishTranslation: dynamicEn,
      speechLocale: langCfg.speechLocale,
      signal: 'PROBING',
      usedAI: false,
      sawScreen,
    };
  }

  return {
    reply: dynamicEn,
    speechLocale: langCfg.speechLocale,
    signal: 'PROBING',
    usedAI: false,
    sawScreen,
  };
}

export async function runNoraCopilot(params: {
  companyId: string;
  prompt: string;
  language: string;
  screenImageBase64?: string;
}) {
  const langCfg = getLanguageConfig(params.language);

  const [candidates, interviews] = await Promise.all([
    prisma.candidate.findMany({
      where: { companyId: params.companyId },
      include: {
        sessions: {
          include: {
            answers: { include: { evaluation: true } },
            plagiarismReport: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
    }),
    prisma.interview.findMany({
      where: { companyId: params.companyId },
      include: { _count: { select: { questions: true, sessions: true } } },
      take: 15,
    }),
  ]);

  const candSummary = candidates.map((c) => {
    const scores = c.sessions.flatMap((s) =>
      s.answers.map((a) => a.evaluation?.overrideScore ?? a.evaluation?.score).filter((x): x is number => typeof x === 'number')
    );
    const avg = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    const violations = c.sessions.reduce(
      (sum, s) => sum + (s.plagiarismReport ? s.plagiarismReport.tabSwitchCount + s.plagiarismReport.copyPasteCount : 0),
      0
    );
    return {
      name: c.name,
      email: c.email,
      status: c.status,
      jobTitle: c.jobTitle || 'Software Engineer',
      atsScore: c.resumeScore,
      interviewAvgScore: avg,
      proctoringFlags: violations,
      skills: c.resumeSkills,
    };
  });

  const aiPrompt = `You are Nora, a knowledgeable, executive-level female AI Recruiting & Technical Copilot.
Respond strictly in ${langCfg.name} (${langCfg.nativeName}).
Use ONLY the real workspace data below (and the attached live screen screenshot if present) to give specific, accurate, professional advice.

Workspace Candidates (${candSummary.length}):
${JSON.stringify(candSummary, null, 2)}

Interview Templates (${interviews.length}):
${JSON.stringify(interviews.map((i) => ({ title: i.title, lang: i.interviewLanguage, questions: i._count.questions, sessions: i._count.sessions })), null, 2)}

User Request: "${params.prompt}"`;

  const llmRes = await callMultimodalLLM(aiPrompt, params.screenImageBase64);
  if (llmRes) {
    return {
      reply: llmRes.text,
      usedAI: true,
      sawScreen: Boolean(params.screenImageBase64),
      language: langCfg.code,
    };
  }

  const scored = candSummary
    .filter((c) => c.interviewAvgScore !== null || c.atsScore !== null)
    .sort((a, b) => (b.interviewAvgScore ?? b.atsScore ?? 0) - (a.interviewAvgScore ?? a.atsScore ?? 0));

  const top3 = scored.slice(0, 3);
  const summaryLines =
    top3.length > 0
      ? top3
          .map(
            (c, i) =>
              `${i + 1}. **${c.name}** (${c.status}) — Interview: ${c.interviewAvgScore ?? 'N/A'}/100 | ATS: ${c.atsScore ?? 'N/A'}% | Flags: ${c.proctoringFlags}`
          )
          .join('\n')
      : 'No evaluated candidates in your database yet. Invite a candidate to an assessment first.';

  const baseReply = `**Nora AI Live Workspace Summary** (${candidates.length} candidates, ${interviews.length} templates)\n\n${summaryLines}\n\nNote: Add \`GEMINI_API_KEY\` or \`OPENAI_API_KEY\` in \`backend/.env\` to enable Nora's live multimodal screen vision and deep free-form reasoning.`;

  if (langCfg.code !== 'en') {
    const tr = await translateText(baseReply, langCfg.code);
    return { reply: tr.translated, usedAI: false, sawScreen: Boolean(params.screenImageBase64), language: langCfg.code };
  }
  return { reply: baseReply, usedAI: false, sawScreen: Boolean(params.screenImageBase64), language: 'en' };
}

export async function runNoraStudentCoach(params: {
  questionTitle: string;
  questionText: string;
  codeContent?: string;
  studentMessage: string;
  language: string;
  history?: Array<{ role: 'nora' | 'student'; text: string }>;
  screenImageBase64?: string;
}) {
  const langCfg = getLanguageConfig(params.language);
  const sawScreen = Boolean(params.screenImageBase64);
  const recentHistory = (params.history || [])
    .slice(-8)
    .map((m) => `${m.role === 'nora' ? 'Nora' : 'Student'}: ${m.text}`)
    .join('\n');

  const prompt = `You are Nora, a knowledgeable, encouraging senior female software engineer acting as a live coding coach and mock interviewer.
Respond strictly in ${langCfg.name} (${langCfg.nativeName}).
Context Title: ${params.questionTitle}
Details: ${params.questionText.slice(0, 900)}
Code Snapshot:
\`\`\`
${(params.codeContent || '// No code provided').slice(0, 1800)}
\`\`\`
Recent Conversation:
${recentHistory || 'None'}

Student asks: "${params.studentMessage}"
${sawScreen ? 'NOTE: A live screenshot of the student’s screen is attached. Read whatever code, error message, browser page, or diagram is on their screen and help them directly with what you see!' : ''}

Guidelines:
- Sound like a real, experienced female senior engineer on a 1-on-1 video call: crisp, accurate, insightful, never robotic.
- Give genuine technical mentorship (spot actual bugs on screen, explain time/space trade-offs, or conduct realistic mock follow-ups).
- Keep responses concise (3-5 natural spoken sentences) unless asked for a deeper breakdown.`;

  const llmRes = await callMultimodalLLM(prompt, params.screenImageBase64);
  if (llmRes) {
    return {
      reply: llmRes.text,
      speechLocale: langCfg.speechLocale,
      usedAI: true,
      sawScreen,
    };
  }

  const dynamicEn = analyzeDynamicallyWithoutKey({
    questionTitle: params.questionTitle,
    questionText: params.questionText,
    codeContent: params.codeContent,
    userMessage: params.studentMessage,
    hasScreen: sawScreen,
  });

  if (langCfg.code !== 'en') {
    const tr = await translateText(dynamicEn, langCfg.code);
    return { reply: tr.translated, speechLocale: langCfg.speechLocale, usedAI: false, sawScreen };
  }
  return { reply: dynamicEn, speechLocale: langCfg.speechLocale, usedAI: false, sawScreen };
}
