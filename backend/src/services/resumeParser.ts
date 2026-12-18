import zlib from 'zlib';
import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  AIParsedResumeResult,
  ResumeScoreResult,
  parseResumeHeuristic,
  scoreResumeHeuristic,
} from './ai';

export interface ExtractedDocument {
  text: string;
  method: 'pdf-parse' | 'pdf-stream' | 'docx-zip' | 'doc-binary' | 'plain-text' | 'gemini-vision';
  mimeType: string;
  needsMultimodalFallback: boolean;
}

export interface ExtendedResumeScoreResult extends ResumeScoreResult {
  engine: 'GEMINI_AI' | 'HEURISTIC_FALLBACK';
  modelUsed?: string;
  bulletRewrites?: Array<{ original: string; improved: string; reason: string }>;
  documentStats?: {
    wordCount: number;
    charCount: number;
    extractionMethod: string;
    totalExperienceYears?: number;
  };
}

function getGeminiModel(modelName: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const ai = new GoogleGenerativeAI(apiKey);
    return ai.getGenerativeModel({ model: modelName });
  } catch {
    return null;
  }
}

export function cleanExtractedText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/([a-zA-Z]{2,})-\n\s*([a-zA-Z]{2,})/g, '$1$2')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
    .replace(/[•*·▪▫►▸▶→–—]/g, '•')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/**
 * Extract XML entries from a .docx ZIP archive using built-in zlib (no external ZIP dep needed).
 */
function extractDocxFromZipBuffer(buffer: Buffer): string {
  const xmlFiles: Array<{ name: string; content: string }> = [];

  // Scan ZIP local file headers (PK\x03\x04) and use Central Directory if sizes are in data descriptor
  const entries: Array<{ name: string; compMethod: number; compSize: number; localOffset: number }> = [];

  // Try locating End of Central Directory (PK\x05\x06)
  let eocdOffset = -1;
  for (let i = Math.max(0, buffer.length - 65558); i <= buffer.length - 22; i++) {
    if (buffer[i] === 0x50 && buffer[i + 1] === 0x4b && buffer[i + 2] === 0x05 && buffer[i + 3] === 0x06) {
      eocdOffset = i;
    }
  }

  if (eocdOffset !== -1) {
    const cdSize = buffer.readUInt32LE(eocdOffset + 12);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
    let ptr = cdOffset;
    const end = Math.min(buffer.length, cdOffset + cdSize);

    while (ptr + 46 <= end) {
      if (buffer[ptr] !== 0x50 || buffer[ptr + 1] !== 0x4b || buffer[ptr + 2] !== 0x01 || buffer[ptr + 3] !== 0x02) break;
      const compMethod = buffer.readUInt16LE(ptr + 10);
      const compSize = buffer.readUInt32LE(ptr + 20);
      const nameLen = buffer.readUInt16LE(ptr + 28);
      const extraLen = buffer.readUInt16LE(ptr + 30);
      const commentLen = buffer.readUInt16LE(ptr + 32);
      const localOffset = buffer.readUInt32LE(ptr + 42);
      const name = buffer.toString('utf8', ptr + 46, ptr + 46 + nameLen);

      entries.push({ name, compMethod, compSize, localOffset });
      ptr += 46 + nameLen + extraLen + commentLen;
    }
  }

  for (const entry of entries) {
    if (!/^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/i.test(entry.name)) continue;
    const off = entry.localOffset;
    if (off + 30 > buffer.length) continue;
    if (buffer[off] !== 0x50 || buffer[off + 1] !== 0x4b || buffer[off + 2] !== 0x03 || buffer[off + 3] !== 0x04) continue;

    const lNameLen = buffer.readUInt16LE(off + 26);
    const lExtraLen = buffer.readUInt16LE(off + 28);
    const dataStart = off + 30 + lNameLen + lExtraLen;
    const dataEnd = Math.min(buffer.length, dataStart + entry.compSize);
    if (dataStart >= dataEnd) continue;

    const compressed = buffer.subarray(dataStart, dataEnd);
    let xmlBuf: Buffer | null = null;
    try {
      if (entry.compMethod === 0) xmlBuf = compressed;
      else if (entry.compMethod === 8) xmlBuf = zlib.inflateRawSync(compressed);
    } catch {
      xmlBuf = null;
    }
    if (xmlBuf) {
      xmlFiles.push({ name: entry.name, content: xmlBuf.toString('utf8') });
    }
  }

  if (xmlFiles.length === 0) return '';

  // Sort headers -> document -> footers
  xmlFiles.sort((a, b) => {
    const rank = (n: string) => (n.includes('header') ? 0 : n.includes('document') ? 1 : 2);
    return rank(a.name) - rank(b.name);
  });

  const parts = xmlFiles.map(({ content }) => {
    const withBreaks = content
      .replace(/<w:tab[^>]*\/>/g, ' | ')
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<\/w:tc>/g, ' | ')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<\/w:p>/g, '\n');
    const stripped = withBreaks.replace(/<[^>]+>/g, '');
    return decodeXmlEntities(stripped);
  });

  return cleanExtractedText(parts.join('\n'));
}

function isReadableText(text: string): boolean {
  if (!text || text.trim().length < 40) return false;
  const alphaNum = (text.match(/[a-zA-Z0-9]/g) || []).length;
  return alphaNum >= 25 && alphaNum / text.length >= 0.35;
}

/**
 * Extract raw text cleanly from PDF, DOCX, DOC, TXT, or Image buffers.
 */
export async function extractResumeDocument(buffer: Buffer, filename: string, mimeTypeHint?: string): Promise<ExtractedDocument> {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const mimeType =
    mimeTypeHint ||
    (ext === 'pdf'
      ? 'application/pdf'
      : ext === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : ext === 'png'
      ? 'image/png'
      : ext === 'jpg' || ext === 'jpeg'
      ? 'image/jpeg'
      : ext === 'webp'
      ? 'image/webp'
      : 'text/plain');

  // 1. Image resumes -> direct Gemini Vision
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || mimeType.startsWith('image/')) {
    return { text: '', method: 'gemini-vision', mimeType, needsMultimodalFallback: true };
  }

  // 2. PDF -> pdf-parse primary, then stream fallback, with multimodal fallback flag if weak/scanned
  if (ext === 'pdf' || mimeType === 'application/pdf') {
    try {
      const pdfModule = require('pdf-parse');
      if (typeof pdfModule === 'function' && !pdfModule.PDFParse) {
        const data = await pdfModule(buffer);
        const cleaned = cleanExtractedText(data?.text || '');
        if (isReadableText(cleaned)) {
          return {
            text: cleaned,
            method: 'pdf-parse',
            mimeType: 'application/pdf',
            needsMultimodalFallback: cleaned.length < 180,
          };
        }
      } else {
        const PDFClass = pdfModule.PDFParse || (typeof pdfModule === 'function' ? pdfModule : null);
        if (PDFClass && typeof PDFClass === 'function') {
          const parser = new PDFClass({ data: buffer });
          const data = await parser.getText();
          await parser.destroy().catch(() => {});
          const cleaned = cleanExtractedText(data?.text || '');
          if (isReadableText(cleaned)) {
            return {
              text: cleaned,
              method: 'pdf-parse',
              mimeType: 'application/pdf',
              needsMultimodalFallback: cleaned.length < 180,
            };
          }
        }
      }
    } catch (err) {
      console.warn('pdf-parse failed, trying stream fallback / Gemini PDF:', err);
    }

    // FlateDecode stream fallback
    try {
      const raw = buffer.toString('binary');
      let combinedStreamText = '';
      const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g;
      let match;
      while ((match = streamRegex.exec(raw)) !== null) {
        const streamData = Buffer.from(match[1], 'binary');
        let decompressed: Buffer | null = null;
        try {
          decompressed = zlib.inflateSync(streamData);
        } catch {
          try {
            decompressed = zlib.inflateRawSync(streamData);
          } catch {}
        }
        const textToScan = decompressed ? decompressed.toString('utf8') : streamData.toString('latin1');
        const btBlocks = textToScan.match(/BT[\s\S]*?ET/g) || [];
        for (const block of btBlocks) {
          const tjMatches = block.match(/\(([^()]*)\)\s*T[jJ]/g) || [];
          for (const tj of tjMatches) {
            const str = tj.replace(/^\(/, '').replace(/\)\s*T[jJ]$/, '').trim();
            if (str) combinedStreamText += str + ' ';
          }
          const arrayMatches = block.match(/\[([^\]]*)\]\s*TJ/g) || [];
          for (const arr of arrayMatches) {
            const subStrs = arr.match(/\(([^()]*)\)/g) || [];
            const joined = subStrs.map((s) => s.slice(1, -1)).join('');
            if (joined.trim()) combinedStreamText += joined.trim() + ' ';
          }
          combinedStreamText += '\n';
        }
      }
      const cleaned = cleanExtractedText(combinedStreamText);
      if (isReadableText(cleaned)) {
        return {
          text: cleaned,
          method: 'pdf-stream',
          mimeType: 'application/pdf',
          needsMultimodalFallback: cleaned.length < 180,
        };
      }
    } catch {}

    // Scanned/image/Canva PDF -> let Gemini read raw PDF directly
    return { text: '', method: 'gemini-vision', mimeType: 'application/pdf', needsMultimodalFallback: true };
  }

  // 3. DOCX -> genuine ZIP/XML extraction
  if (ext === 'docx') {
    try {
      const docxText = extractDocxFromZipBuffer(buffer);
      if (isReadableText(docxText)) {
        return { text: docxText, method: 'docx-zip', mimeType, needsMultimodalFallback: false };
      }
    } catch (err) {
      console.warn('DOCX ZIP extraction error:', err);
    }
  }

  // 4. Legacy binary .doc or uncompressed XML Word doc
  if (ext === 'doc' || ext === 'rtf') {
    const utf8 = buffer.toString('utf8');
    const wordTags = utf8.match(/<w:t[^>]*>([^<]+)<\/w:t>/g) || [];
    if (wordTags.length > 0) {
      const cleaned = cleanExtractedText(decodeXmlEntities(wordTags.map((t) => t.replace(/<[^>]+>/g, '')).join(' ')));
      if (isReadableText(cleaned)) {
        return { text: cleaned, method: 'doc-binary', mimeType, needsMultimodalFallback: false };
      }
    }
    // Extract longest clean ASCII/UTF-8 prose runs from .doc binary
    const runs = buffer.toString('latin1').match(/[A-Za-z0-9][A-Za-z0-9.,;:'"()/@+\-#%& \t\n\r]{12,}/g) || [];
    const cleaned = cleanExtractedText(runs.join('\n'));
    if (isReadableText(cleaned)) {
      return { text: cleaned, method: 'doc-binary', mimeType, needsMultimodalFallback: false };
    }
  }

  // 5. Plain text / Markdown
  const plainText = cleanExtractedText(
    buffer.toString('utf8').replace(/[^\x20-\x7E\t\n\r\u00A0-\uFFFF]/g, ' ')
  );
  if (isReadableText(plainText)) {
    return { text: plainText, method: 'plain-text', mimeType: 'text/plain', needsMultimodalFallback: false };
  }

  return { text: '', method: 'plain-text', mimeType, needsMultimodalFallback: false };
}

function parseJsonResponse(text: string): any | null {
  if (!text) return null;
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

async function callGeminiResumeJSON(parts: any[]): Promise<{ data: any; modelUsed: string } | null> {
  for (const modelName of ['gemini-3.5-flash', 'gemini-3.5-flash-lite']) {
    const model = getGeminiModel(modelName);
    if (!model) continue;
    try {
      const res = await model.generateContent({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.1 },
      });
      const out = res.response?.text?.() || '';
      const parsed = parseJsonResponse(out);
      if (parsed) return { data: parsed, modelUsed: modelName };
    } catch (err) {
      console.warn(`Gemini resume call failed on ${modelName}:`, err);
    }
  }
  return null;
}

export interface RealParsedResume extends AIParsedResumeResult {
  extractedText: string;
  extractionMethod: string;
  parsedByAI: boolean;
  totalExperienceYears?: number;
  location?: string | null;
}

/**
 * Parse and structure a resume genuinely using Gemini 3.5 Flash (supports PDF/image multimodal + text)
 * with clean deterministic heuristic fallback. Never invents contact placeholders.
 */
export async function parseRealResume(options: {
  text?: string;
  fileBuffer?: Buffer;
  mimeType?: string;
  extractionMethod?: string;
}): Promise<RealParsedResume> {
  let workingText = (options.text || '').trim();
  const method = options.extractionMethod || 'plain-text';
  const canUseBinary =
    !!options.fileBuffer &&
    !!options.mimeType &&
    (options.mimeType === 'application/pdf' || options.mimeType.startsWith('image/'));

  const prompt = `You are a strictly factual, precision ATS resume parser.
Extract structured data ONLY from the actual resume provided below.
CRITICAL RULES:
- NEVER fabricate, guess, or insert placeholder data (no fake phone numbers like 555-234-5678, no fake emails, no invented projects/metrics/skills).
- If a field (email, phone, location, GPA, company, date) is NOT present in the resume, set it to null (or empty array []).
- Copy project names, company names, job titles, degree names, skills, metrics, and highlights faithfully from the actual resume.
- In "rawText", return the complete, clean, readable full text of the resume in logical reading order (especially if reading from a PDF or image).
- In "summary", write 2 concise factual sentences strictly summarizing what is actually in this resume (actual years/role, core stack, key project/degree).

Return ONLY valid JSON with this exact schema:
{
  "rawText": "full clean resume text",
  "contact": {
    "name": "string or null",
    "email": "string or null",
    "phone": "string or null",
    "location": "string or null",
    "links": ["full url strings found in resume"]
  },
  "summary": "2-sentence factual summary based only on resume content",
  "skills": ["all technical and domain skills verbatim from resume"],
  "categorizedSkills": {
    "languages": ["programming/markup/query languages"],
    "frameworks": ["frameworks and libraries"],
    "databases": ["databases and storage systems"],
    "cloudDevOps": ["cloud platforms, containers, CI/CD, infra"],
    "toolsAndOthers": ["tools, testing, methodologies, core CS concepts"]
  },
  "experienceList": [
    {
      "role": "exact role title",
      "company": "exact company/org name",
      "duration": "exact dates or null",
      "highlights": ["bullet point 1 verbatim/cleaned", "bullet point 2"]
    }
  ],
  "educationList": [
    {
      "degree": "exact degree/program",
      "institution": "exact school/university",
      "year": "years/graduation date or null",
      "grade": "CGPA/GPA/percentage or null"
    }
  ],
  "projects": [
    {
      "name": "exact project title",
      "description": "factual description from resume",
      "technologies": ["tech used"]
    }
  ],
  "certifications": ["exact certifications or awards"],
  "totalExperienceYears": number
}

${workingText ? `--- EXTRACTED TEXT ---\n${workingText.slice(0, 24000)}` : 'Please transcribe and parse the attached resume document.'}`;

  const parts: any[] = [{ text: prompt }];
  if (canUseBinary && (!workingText || workingText.length < 400 || method === 'gemini-vision' || options.mimeType === 'application/pdf')) {
    // Attach native PDF / image if file size is within Gemini inline limits (< 12MB)
    if (options.fileBuffer!.length <= 12 * 1024 * 1024) {
      parts.push({
        inlineData: {
          mimeType: options.mimeType,
          data: options.fileBuffer!.toString('base64'),
        },
      });
    }
  }

  const aiRes = await callGeminiResumeJSON(parts);
  if (aiRes?.data) {
    const d = aiRes.data;
    if (
      typeof d.rawText === 'string' &&
      d.rawText.trim().length > 40 &&
      (!workingText || workingText.length < 400 || d.rawText.trim().length > workingText.length * 1.2)
    ) {
      workingText = cleanExtractedText(d.rawText);
    }

    const expList = Array.isArray(d.experienceList) ? d.experienceList : [];
    const eduList = Array.isArray(d.educationList) ? d.educationList : [];
    const projList = Array.isArray(d.projects) ? d.projects : [];
    const cat = d.categorizedSkills || {};
    const allSkills: string[] = Array.isArray(d.skills) && d.skills.length > 0
      ? Array.from(new Set(d.skills.map((s: any) => String(s).trim()).filter(Boolean)))
      : Array.from(new Set([
          ...(cat.languages || []),
          ...(cat.frameworks || []),
          ...(cat.databases || []),
          ...(cat.cloudDevOps || []),
          ...(cat.toolsAndOthers || []),
        ].map((s: any) => String(s).trim()).filter(Boolean)));

    const expStr = expList.length > 0
      ? expList.map((e: any) => `${e.role || 'Role'} @ ${e.company || 'Company'}${e.duration ? ` (${e.duration})` : ''}\n${(e.highlights || []).map((h: string) => `• ${h}`).join('\n')}`).join('\n\n')
      : 'No prior formal work experience listed in resume.';

    const eduStr = eduList.length > 0
      ? eduList.map((e: any) => `${e.degree || 'Degree'} — ${e.institution || 'Institution'}${e.year ? ` (${e.year})` : ''}${e.grade ? ` | Grade: ${e.grade}` : ''}`).join('\n')
      : 'No education entries detected in resume.';

    const rawContact = d.contact || {};
    return {
      summary: typeof d.summary === 'string' && d.summary.trim() ? d.summary.trim() : `Parsed resume with ${allSkills.length} technical skills and ${projList.length} project(s).`,
      skills: allSkills,
      categorizedSkills: {
        all: allSkills,
        languages: Array.isArray(cat.languages) ? cat.languages : [],
        frameworks: Array.isArray(cat.frameworks) ? cat.frameworks : [],
        databases: Array.isArray(cat.databases) ? cat.databases : [],
        cloudDevOps: Array.isArray(cat.cloudDevOps) ? cat.cloudDevOps : [],
        toolsAndOthers: Array.isArray(cat.toolsAndOthers) ? cat.toolsAndOthers : [],
      },
      experience: expStr,
      experienceList: expList,
      education: eduStr,
      educationList: eduList,
      projects: projList,
      certifications: Array.isArray(d.certifications) ? d.certifications : [],
      contact: {
        name: rawContact.name || 'Not specified',
        email: rawContact.email || '',
        phone: rawContact.phone || '',
        links: Array.isArray(rawContact.links) ? rawContact.links : [],
      },
      location: rawContact.location || null,
      totalExperienceYears: typeof d.totalExperienceYears === 'number' ? d.totalExperienceYears : undefined,
      extractedText: workingText,
      extractionMethod: method,
      parsedByAI: true,
    };
  }

  // Fallback to heuristic parser ONLY if text exists
  if (!workingText || workingText.trim().length < 25) {
    throw new Error('Could not extract readable text from this document. Please upload a text-based PDF, DOCX, TXT, or clear image resume.');
  }

  const heuristic = await parseResumeHeuristic(workingText);
  return {
    ...heuristic,
    extractedText: workingText,
    extractionMethod: method,
    parsedByAI: false,
  };
}

/**
 * Genuine evidence-grounded ATS evaluation against Target Role & optional Job Description.
 */
export async function scoreRealResume(options: {
  resumeText: string;
  jobTitle?: string;
  jobDescription?: string;
  requiredSkills?: string[];
  parsedResume?: Partial<RealParsedResume>;
  extractionMethod?: string;
}): Promise<ExtendedResumeScoreResult> {
  const resumeText = (options.resumeText || '').trim();
  const jobTitle = (options.jobTitle || 'Software Engineer').trim() || 'Software Engineer';
  const jobDescription = (options.jobDescription || '').trim();
  const requiredSkills = options.requiredSkills || [];
  const wordCount = resumeText.split(/\s+/).filter(Boolean).length;

  const prompt = `You are a Principal Technical Recruiter and ATS Calibration Auditor.
Evaluate this ACTUAL candidate resume strictly and honestly against the Target Role${jobDescription ? ' and Job Description' : ''}.

TARGET ROLE: ${jobTitle}
${requiredSkills.length > 0 ? `REQUIRED SKILLS: ${requiredSkills.join(', ')}` : ''}
${jobDescription ? `JOB DESCRIPTION:\n${jobDescription.slice(0, 6000)}\n` : ''}
${options.parsedResume ? `STRUCTURED SUMMARY:\n- Skills (${options.parsedResume.skills?.length || 0}): ${(options.parsedResume.skills || []).join(', ')}\n- Experience Entries: ${options.parsedResume.experienceList?.length || 0}\n- Projects: ${options.parsedResume.projects?.length || 0}\n- Education Entries: ${options.parsedResume.educationList?.length || 0}\n` : ''}

ACTUAL RESUME TEXT (${wordCount} words):
${resumeText.slice(0, 22000)}

STRICT CALIBRATION RULES:
1. Score strictly from REAL evidence in the text above. Do NOT flatter weak or unrelated resumes, and do NOT cap genuinely strong resumes arbitrarily.
   - 0-39: Poor Fit (wrong field, severe gaps, very sparse/unclear resume)
   - 40-59: Moderate / Needs Work (some relevant foundation, major role-specific skill or impact gaps)
   - 60-79: Strong Fit (solid skill & project/work match, minor gaps or missing metrics)
   - 80-100: Elite Match (high skill density, strong relevant work/projects, quantified metrics, crisp ATS format)
2. Use semantic equivalence when matching skills (e.g. "React.js" matches React, "Postgres" matches PostgreSQL, "K8s" matches Kubernetes, "RESTful APIs" matches REST API).
3. In "matchedKeywords", list ONLY skills/technologies/keywords genuinely evidenced in the resume for "${jobTitle}"${jobDescription ? ' and the Job Description' : ''}.
4. In "missingKeywords", list important skills/keywords expected for "${jobTitle}"${jobDescription ? ' and the Job Description' : ''} that are genuinely absent from the resume.
5. In "strengths" and "improvements", cite specific companies, projects, skills, or exact bullet gaps from THIS resume.
6. In "bulletRewrites", pick 2 to 3 weak or generic bullets (or project descriptions) actually in this resume and rewrite them to be high-impact and quantified. If the resume is too sparse for 2, return what applies.
7. Compute overallScore consistently with the 6 breakdown scores:
   Weighted rubric: skills (30%), experience (25%), quantifiedImpact (15%), keywords (15%), education (8%), formatting (7%).

Return ONLY valid JSON:
{
  "overallScore": integer 0-100,
  "level": "Elite Match" | "Strong Fit" | "Moderate / Needs Work" | "Poor Fit",
  "breakdown": {
    "skills": integer 0-100,
    "experience": integer 0-100,
    "education": integer 0-100,
    "formatting": integer 0-100,
    "keywords": integer 0-100,
    "quantifiedImpact": integer 0-100
  },
  "matchedKeywords": ["..."],
  "missingKeywords": ["..."],
  "strengths": ["specific evidence-backed strength 1", "..."],
  "improvements": ["specific actionable fix 1", "..."],
  "bulletRewrites": [
    { "original": "actual line from resume", "improved": "strong quantified rewrite", "reason": "why this boosts ATS score" }
  ],
  "honestReview": "3-4 sentence candid assessment referencing specific projects/roles/skills from this resume"
}`;

  const aiRes = await callGeminiResumeJSON([{ text: prompt }]);
  if (aiRes?.data && typeof aiRes.data.overallScore === 'number') {
    const d = aiRes.data;
    const b = d.breakdown || {};
    const clamp = (n: any, fb = 50) => Math.max(0, Math.min(100, Math.round(Number.isFinite(Number(n)) ? Number(n) : fb)));

    const breakdown = {
      skills: clamp(b.skills),
      experience: clamp(b.experience),
      education: clamp(b.education),
      formatting: clamp(b.formatting),
      keywords: clamp(b.keywords),
      quantifiedImpact: clamp(b.quantifiedImpact),
    };
    const overallScore = clamp(d.overallScore);
    const level: ResumeScoreResult['level'] =
      overallScore >= 80
        ? 'Elite Match'
        : overallScore >= 60
        ? 'Strong Fit'
        : overallScore >= 40
        ? 'Moderate / Needs Work'
        : 'Poor Fit';

    return {
      overallScore,
      level: d.level || level,
      breakdown,
      targetRole: jobTitle,
      matchedKeywords: Array.isArray(d.matchedKeywords) ? d.matchedKeywords : [],
      missingKeywords: Array.isArray(d.missingKeywords) ? d.missingKeywords : [],
      strengths: Array.isArray(d.strengths) ? d.strengths : [],
      improvements: Array.isArray(d.improvements) ? d.improvements : [],
      honestReview: typeof d.honestReview === 'string' && d.honestReview.trim() ? d.honestReview.trim() : `Evaluated resume (${wordCount} words) against ${jobTitle}.`,
      bulletRewrites: Array.isArray(d.bulletRewrites) ? d.bulletRewrites : [],
      engine: 'GEMINI_AI',
      modelUsed: aiRes.modelUsed,
      documentStats: {
        wordCount,
        charCount: resumeText.length,
        extractionMethod: options.extractionMethod || 'text',
        totalExperienceYears: options.parsedResume?.totalExperienceYears,
      },
    };
  }

  // Fallback to deterministic heuristic scorer
  const fallback = await scoreResumeHeuristic(resumeText, jobTitle, requiredSkills);
  return {
    ...fallback,
    engine: 'HEURISTIC_FALLBACK',
    documentStats: {
      wordCount,
      charCount: resumeText.length,
      extractionMethod: options.extractionMethod || 'text',
    },
  };
}
