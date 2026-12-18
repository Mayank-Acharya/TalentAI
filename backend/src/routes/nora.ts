import { Router, Response } from 'express';
import { prisma } from '../services/db';
import { authenticateToken, requireRole, AuthRequest } from '../middleware/auth';
import {
  SUPPORTED_LANGUAGES,
  getLanguageConfig,
  translateBatch,
  translateQuestionCached,
  translateStructuredProblem,
  translateText,
} from '../services/i18n';
import {
  generateNoraTurn,
  runNoraCopilot,
  runNoraStudentCoach,
} from '../services/nora';

const router = Router();

// 1. Supported international languages & AI voice capability flags
router.get('/languages', (_req, res: Response) => {
  return res.json({
    languages: SUPPORTED_LANGUAGES,
    capabilities: {
      geminiEnabled: Boolean(process.env.GEMINI_API_KEY),
      openaiEnabled: Boolean(process.env.OPENAI_API_KEY),
      visionEnabled: Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY),
      neuralTtsEnabled: Boolean(process.env.OPENAI_API_KEY),
      browserVoiceReady: true,
    },
  });
});

// 2. Candidate selects language in Session onboarding -> translate interview questions (cached)
router.post('/session/:token/language', async (req, res: Response) => {
  const { token } = req.params;
  const { language } = req.body;
  const langCfg = getLanguageConfig(language);

  try {
    const session = await prisma.interviewSession.findUnique({
      where: { token },
      include: {
        interview: {
          include: { questions: true },
        },
      },
    });

    if (!session) {
      return res.status(404).json({ error: 'Interview session not found' });
    }

    await prisma.interviewSession.update({
      where: { id: session.id },
      data: { candidateLanguage: langCfg.code },
    });

    const translatedQuestions = await Promise.all(
      session.interview.questions.map(async (q) => {
        const tr = await translateQuestionCached(q.id, q.title, q.text, langCfg.code);
        return {
          id: q.id,
          title: tr.title || q.title,
          text: tr.text || q.text,
          language: langCfg.code,
          cached: tr.cached,
        };
      })
    );

    return res.json({
      success: true,
      candidateLanguage: langCfg.code,
      speechLocale: langCfg.speechLocale,
      rtl: langCfg.rtl,
      translatedQuestions,
    });
  } catch (error) {
    console.error('Set session language error:', error);
    return res.status(500).json({ error: 'Failed to set interview language' });
  }
});

// 3. Live Nora AI conversational interview turn (voice transcript + code context)
router.post('/session/:token/turn', async (req, res: Response) => {
  const { token } = req.params;
  const {
    questionId,
    candidateMessage = '',
    codeContent = '',
    language,
    isOpening = false,
    screenImageBase64,
  } = req.body;

  try {
    const session = await prisma.interviewSession.findUnique({
      where: { token },
      include: {
        candidate: { include: { company: true } },
        interview: { include: { questions: true } },
      },
    });

    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const activeLang = language || session.candidateLanguage || session.interview.interviewLanguage || 'en';
    const langCfg = getLanguageConfig(activeLang);
    const question =
      session.interview.questions.find((q) => q.id === questionId) || session.interview.questions[0];

    if (!question) {
      return res.status(400).json({ error: 'No question found for this session' });
    }

    let existingTranscript: Array<any> = [];
    try {
      existingTranscript = session.noraTranscript ? JSON.parse(session.noraTranscript) : [];
    } catch {
      existingTranscript = [];
    }

    // Enforce company Nora AI minute meter softly (if non-opening)
    const company = session.candidate.company;
    if (!isOpening && company && company.noraMinutesLimit > 0 && company.noraMinutesUsed >= company.noraMinutesLimit) {
      // Allow browser-guided wrap-up without hard crashing an active candidate
      console.warn(`Company ${company.id} reached Nora AI minute quota (${company.noraMinutesUsed}/${company.noraMinutesLimit})`);
    }

    const turnResult = await generateNoraTurn({
      interviewTitle: session.interview.title,
      questionTitle: question.title || undefined,
      questionText: question.text,
      questionType: question.type,
      codeContent,
      candidateName: session.candidate.name,
      candidateMessage: String(candidateMessage || ''),
      language: langCfg.code,
      voiceStyle: session.interview.noraVoiceStyle || 'professional',
      history: existingTranscript.map((t) => ({ role: t.role, text: t.text })),
      isOpening: Boolean(isOpening),
      screenImageBase64: typeof screenImageBase64 === 'string' ? screenImageBase64 : undefined,
    });

    const now = new Date().toISOString();
    if (!isOpening && candidateMessage && String(candidateMessage).trim()) {
      existingTranscript.push({
        role: 'candidate',
        text: String(candidateMessage).trim(),
        questionId: question.id,
        language: langCfg.code,
        timestamp: now,
      });
    }

    existingTranscript.push({
      role: 'nora',
      text: turnResult.reply,
      englishTranslation: turnResult.englishTranslation || null,
      signal: turnResult.signal,
      questionId: question.id,
      language: langCfg.code,
      timestamp: now,
    });

    await prisma.interviewSession.update({
      where: { id: session.id },
      data: {
        noraTranscript: JSON.stringify(existingTranscript),
      },
    });

    if (!isOpening && company) {
      await prisma.company.update({
        where: { id: company.id },
        data: { noraMinutesUsed: { increment: 1 } },
      }).catch(() => {});
    }

    return res.json({
      success: true,
      ...turnResult,
      transcript: existingTranscript,
    });
  } catch (error) {
    console.error('Nora turn error:', error);
    return res.status(500).json({ error: 'Failed to process Nora AI turn' });
  }
});

// 4. Neural TTS audio synthesis (OpenAI tts-1 if configured, else browser fallback)
router.post('/session/:token/tts', async (req, res: Response) => {
  const { text, language } = req.body;
  const langCfg = getLanguageConfig(language);

  if (!text || !String(text).trim()) {
    return res.status(400).json({ error: 'Text is required for speech synthesis' });
  }

  const openaiKey = process.env.OPENAI_API_KEY;
  if (!openaiKey) {
    return res.json({
      fallbackBrowserTTS: true,
      speechLocale: langCfg.speechLocale,
      language: langCfg.code,
    });
  }

  try {
    const audioRes = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openaiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'tts-1',
        voice: 'nova',
        input: String(text).slice(0, 1000),
      }),
    });

    if (!audioRes.ok) {
      return res.json({
        fallbackBrowserTTS: true,
        speechLocale: langCfg.speechLocale,
        language: langCfg.code,
      });
    }

    const arrayBuf = await audioRes.arrayBuffer();
    const base64Audio = Buffer.from(arrayBuf).toString('base64');
    return res.json({
      fallbackBrowserTTS: false,
      audioBase64: base64Audio,
      mimeType: 'audio/mpeg',
      speechLocale: langCfg.speechLocale,
    });
  } catch (err) {
    console.warn('Neural TTS fallback to browser speechSynthesis:', err);
    return res.json({
      fallbackBrowserTTS: true,
      speechLocale: langCfg.speechLocale,
      language: langCfg.code,
    });
  }
});

// 5. Authenticated Recruiter Copilot ("Ask Nora AI")
router.post(
  '/copilot',
  authenticateToken,
  requireRole(['COMPANY_ADMIN', 'RECRUITER', 'INTERVIEWER']),
  async (req: AuthRequest, res: Response) => {
    const companyId = req.user?.companyId;
    const { prompt, language, screenImageBase64 } = req.body;

    if (!companyId) {
      return res.status(400).json({ error: 'Company context required' });
    }
    if (!prompt || !String(prompt).trim()) {
      return res.status(400).json({ error: 'Prompt is required' });
    }

    try {
      const result = await runNoraCopilot({
        companyId,
        prompt: String(prompt),
        language: language || 'en',
        screenImageBase64: typeof screenImageBase64 === 'string' ? screenImageBase64 : undefined,
      });
      return res.json({ success: true, ...result });
    } catch (error) {
      console.error('Nora Copilot error:', error);
      return res.status(500).json({ error: 'Nora Copilot failed' });
    }
  }
);

// 6. Student Nora AI Mock Coach
router.post('/student-coach', authenticateToken, async (req: AuthRequest, res: Response) => {
  const { questionTitle, questionText, codeContent, studentMessage, language, history, screenImageBase64 } = req.body;
  if (!studentMessage || !String(studentMessage).trim()) {
    return res.status(400).json({ error: 'Message is required' });
  }

  try {
    const result = await runNoraStudentCoach({
      questionTitle: questionTitle || 'Coding Challenge',
      questionText: questionText || '',
      codeContent: codeContent || '',
      studentMessage: String(studentMessage),
      language: language || 'en',
      history: Array.isArray(history) ? history : [],
      screenImageBase64: typeof screenImageBase64 === 'string' ? screenImageBase64 : undefined,
    });
    return res.json({ success: true, ...result });
  } catch (error) {
    console.error('Nora student coach error:', error);
    return res.status(500).json({ error: 'Failed to contact Nora Coach' });
  }
});

// 7. Cross-language Report & Transcript Translator for International Hiring Teams
router.post(
  '/translate-report',
  authenticateToken,
  requireRole(['COMPANY_ADMIN', 'RECRUITER', 'INTERVIEWER', 'STUDENT']),
  async (req: AuthRequest, res: Response) => {
    const { text, targetLanguage } = req.body;
    if (!text) return res.status(400).json({ error: 'Text is required' });

    try {
      const langCfg = getLanguageConfig(targetLanguage || 'en');
      const result = await translateText(String(text), langCfg.code, 'force_to_english');
      return res.json({
        success: true,
        translated: result.translated,
        usedAI: result.usedAI,
        targetLanguage: langCfg.code,
      });
    } catch (error) {
      console.error('Translate report error:', error);
      return res.status(500).json({ error: 'Translation failed' });
    }
  }
);

// 7b. Batch UI & Problem-list Translation
router.post('/translate-batch', async (req, res: Response) => {
  const { items, targetLanguage, context } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.json({ translations: [], language: 'en' });
  }
  try {
    const cleanItems = items.slice(0, 60).map((s: any) => String(s || ''));
    const langCfg = getLanguageConfig(targetLanguage || 'en');
    const result = await translateBatch(cleanItems, langCfg.code, context ? String(context) : undefined);
    return res.json({
      success: true,
      language: langCfg.code,
      translations: result.translations,
      usedAI: result.usedAI,
    });
  } catch (error) {
    console.error('Translate batch error:', error);
    return res.json({ success: false, translations: items, language: 'en' });
  }
});

// 7c. Full Coding / Technical Problem Translator (Title + Statement + Examples + Constraints + Optimal Approach)
router.post('/translate-question', async (req, res: Response) => {
  const { cacheKey, title, text, oneLiner, examples, constraints, optimalApproach, targetLanguage } = req.body;
  if (!text && !title) {
    return res.status(400).json({ error: 'Question title or text is required' });
  }
  try {
    const parsedExamples = typeof examples === 'string' ? (() => { try { return JSON.parse(examples); } catch { return []; } })() : examples;
    const parsedConstraints = typeof constraints === 'string' ? (() => { try { return JSON.parse(constraints); } catch { return []; } })() : constraints;
    const result = await translateStructuredProblem({
      cacheKey: cacheKey ? String(cacheKey) : undefined,
      title: title ? String(title) : '',
      text: String(text || title || ''),
      oneLiner: oneLiner ? String(oneLiner) : '',
      examples: Array.isArray(parsedExamples) ? parsedExamples : [],
      constraints: Array.isArray(parsedConstraints) ? parsedConstraints.map(String) : [],
      optimalApproach: optimalApproach ? String(optimalApproach) : '',
      targetLang: targetLanguage || 'en',
    });
    return res.json({ success: true, ...result });
  } catch (error) {
    console.error('Translate question error:', error);
    return res.status(500).json({ error: 'Failed to translate question' });
  }
});

// 8. Save user / company preferred UI language
router.post('/user-language', authenticateToken, async (req: AuthRequest, res: Response) => {
  const { language } = req.body;
  const langCfg = getLanguageConfig(language);

  try {
    if (req.user?.id) {
      await prisma.user.update({
        where: { id: req.user.id },
        data: { preferredLanguage: langCfg.code },
      }).catch(() => {});
    }
    if (req.user?.companyId && req.user?.role === 'COMPANY_ADMIN') {
      await prisma.company.update({
        where: { id: req.user.companyId },
        data: { defaultLanguage: langCfg.code },
      }).catch(() => {});
    }

    return res.json({ success: true, language: langCfg.code, rtl: langCfg.rtl });
  } catch (error) {
    console.error('Save user language error:', error);
    return res.status(500).json({ error: 'Failed to save language preference' });
  }
});

export default router;
