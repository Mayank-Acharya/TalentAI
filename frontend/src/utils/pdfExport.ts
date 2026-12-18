// Pure-TypeScript multi-page A4 PDF-1.4 generator & separate-tab HTML report helper
// Zero external dependencies — triggers instant .pdf file download in any modern browser.

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN_X = 42;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const TOP_Y = 795;
const BOTTOM_Y = 54;

function sanitizeAscii(input: string = ''): string {
  return String(input || '')
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u2192/g, '->')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u00B2/g, '^2')
    .replace(/\u207F/g, '^n')
    .replace(/\u2713|\u2705/g, '[PASS]')
    .replace(/\u2717|\u2715|\u274C/g, '[FAIL]')
    .replace(/\u26A0\uFE0F?/g, '[WARN]')
    .replace(/[^\x0A\x20-\x7E]/g, ' ');
}

function escapePdfStr(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLines(text: string, maxChars: number): string[] {
  const clean = sanitizeAscii(text);
  const rawLines = clean.split('\n');
  const out: string[] = [];

  for (const raw of rawLines) {
    if (!raw.trim()) {
      out.push('');
      continue;
    }
    let remaining = raw;
    while (remaining.length > maxChars) {
      let cut = remaining.lastIndexOf(' ', maxChars);
      if (cut <= 0) cut = maxChars;
      out.push(remaining.slice(0, cut));
      remaining = remaining.slice(cut).trimStart();
    }
    if (remaining.length > 0) out.push(remaining);
  }
  return out;
}

class PdfDocBuilder {
  private pages: string[][] = [[]];
  private y = TOP_Y;

  private cmds(): string[] {
    return this.pages[this.pages.length - 1];
  }

  private ensureSpace(needed: number) {
    if (this.y - needed < BOTTOM_Y) {
      this.pages.push([]);
      this.y = TOP_Y;
    }
  }

  addBanner(title: string, subtitle: string, rightMeta: string) {
    this.ensureSpace(64);
    const boxTop = this.y;
    const boxH = 54;
    const boxY = boxTop - boxH;
    this.cmds().push(
      `0.118 0.227 0.541 rg`,
      `${MARGIN_X} ${boxY} ${CONTENT_W} ${boxH} re f`,
      `BT /F2 15 Tf 1 1 1 rg ${MARGIN_X + 14} ${boxTop - 22} Td (${escapePdfStr(sanitizeAscii(title))}) Tj ET`,
      `BT /F1 9 Tf 0.85 0.91 1 rg ${MARGIN_X + 14} ${boxTop - 39} Td (${escapePdfStr(sanitizeAscii(subtitle))}) Tj ET`,
      `BT /F1 8 Tf 0.85 0.91 1 rg ${PAGE_W - MARGIN_X - 150} ${boxTop - 22} Td (${escapePdfStr(sanitizeAscii(rightMeta))}) Tj ET`
    );
    this.y = boxY - 16;
  }

  addKeyValueBox(rows: Array<[string, string]>) {
    const lineH = 15;
    const boxH = rows.length * lineH + 14;
    this.ensureSpace(boxH + 8);
    const boxTop = this.y;
    const boxY = boxTop - boxH;
    this.cmds().push(
      `0.965 0.976 0.992 rg`,
      `${MARGIN_X} ${boxY} ${CONTENT_W} ${boxH} re f`,
      `0.85 0.88 0.92 RG 0.6 w ${MARGIN_X} ${boxY} ${CONTENT_W} ${boxH} re S`
    );
    let cy = boxTop - 16;
    for (const [k, v] of rows) {
      this.cmds().push(
        `BT /F2 9 Tf 0.28 0.33 0.41 rg ${MARGIN_X + 12} ${cy} Td (${escapePdfStr(sanitizeAscii(k))}:) Tj ET`,
        `BT /F1 9 Tf 0.06 0.09 0.16 rg ${MARGIN_X + 140} ${cy} Td (${escapePdfStr(sanitizeAscii(v).slice(0, 72))}) Tj ET`
      );
      cy -= lineH;
    }
    this.y = boxY - 14;
  }

  addScoreBanner(heading: string, bigScore: string, detailLine: string, alertLine?: string) {
    const boxH = alertLine ? 66 : 52;
    this.ensureSpace(boxH + 10);
    const boxTop = this.y;
    const boxY = boxTop - boxH;
    this.cmds().push(
      `0.145 0.388 0.922 rg`,
      `${MARGIN_X} ${boxY} ${CONTENT_W} ${boxH} re f`,
      `BT /F2 8 Tf 0.85 0.92 1 rg ${MARGIN_X + 14} ${boxTop - 14} Td (${escapePdfStr(sanitizeAscii(heading).toUpperCase())}) Tj ET`,
      `BT /F2 17 Tf 1 1 1 rg ${MARGIN_X + 14} ${boxTop - 33} Td (${escapePdfStr(sanitizeAscii(bigScore))}) Tj ET`,
      `BT /F1 9 Tf 0.92 0.95 1 rg ${MARGIN_X + 14} ${boxTop - 46} Td (${escapePdfStr(sanitizeAscii(detailLine).slice(0, 88))}) Tj ET`
    );
    if (alertLine) {
      this.cmds().push(
        `BT /F2 8.5 Tf 1 0.9 0.9 rg ${MARGIN_X + 14} ${boxTop - 59} Td (${escapePdfStr(sanitizeAscii(alertLine).slice(0, 90))}) Tj ET`
      );
    }
    this.y = boxY - 16;
  }

  addSectionHeading(text: string) {
    this.ensureSpace(28);
    this.cmds().push(
      `BT /F2 11.5 Tf 0.118 0.227 0.541 rg ${MARGIN_X} ${this.y} Td (${escapePdfStr(sanitizeAscii(text))}) Tj ET`,
      `0.82 0.85 0.90 RG 0.8 w ${MARGIN_X} ${this.y - 5} m ${PAGE_W - MARGIN_X} ${this.y - 5} l S`
    );
    this.y -= 20;
  }

  addParagraph(label: string | null, text: string, colorRgb = '0.18 0.22 0.30', fontSize = 9.2) {
    const wrapped = wrapLines(text || '-', 88);
    const neededFirst = (label ? 15 : 0) + Math.min(wrapped.length, 3) * 13 + 6;
    this.ensureSpace(neededFirst);

    if (label) {
      this.cmds().push(
        `BT /F2 8.5 Tf 0.12 0.25 0.68 rg ${MARGIN_X} ${this.y} Td (${escapePdfStr(sanitizeAscii(label))}) Tj ET`
      );
      this.y -= 13;
    }
    for (const line of wrapped) {
      this.ensureSpace(13);
      if (line.length > 0) {
        this.cmds().push(
          `BT /F1 ${fontSize} Tf ${colorRgb} rg ${MARGIN_X} ${this.y} Td (${escapePdfStr(line)}) Tj ET`
        );
      }
      this.y -= 12.5;
    }
    this.y -= 4;
  }

  addCodeBlock(label: string, code: string) {
    const lines = wrapLines(code || '', 78).slice(0, 45);
    if (lines.length === 0) return;
    this.ensureSpace(34);
    this.cmds().push(
      `BT /F2 8 Tf 0.39 0.45 0.55 rg ${MARGIN_X} ${this.y} Td (${escapePdfStr(sanitizeAscii(label))}) Tj ET`
    );
    this.y -= 13;

    // Render chunked lines with dark-tinted background per batch so page breaks remain clean
    let idx = 0;
    while (idx < lines.length) {
      const availLines = Math.max(1, Math.floor((this.y - BOTTOM_Y - 12) / 11));
      const slice = lines.slice(idx, idx + availLines);
      const boxH = slice.length * 11 + 10;
      const boxTop = this.y + 4;
      const boxY = boxTop - boxH;
      this.cmds().push(
        `0.06 0.09 0.16 rg`,
        `${MARGIN_X} ${boxY} ${CONTENT_W} ${boxH} re f`
      );
      let cy = boxTop - 12;
      for (const l of slice) {
        this.cmds().push(
          `BT /F3 8 Tf 0.22 0.74 0.97 rg ${MARGIN_X + 8} ${cy} Td (${escapePdfStr(l)}) Tj ET`
        );
        cy -= 11;
      }
      this.y = boxY - 8;
      idx += slice.length;
      if (idx < lines.length) {
        this.pages.push([]);
        this.y = TOP_Y;
      }
    }
  }

  addDivider() {
    this.ensureSpace(14);
    this.cmds().push(
      `0.88 0.90 0.94 RG 0.5 w ${MARGIN_X} ${this.y} m ${PAGE_W - MARGIN_X} ${this.y} l S`
    );
    this.y -= 12;
  }

  buildBytes(): Uint8Array {
    const encoder = new TextEncoder();
    const totalPages = this.pages.length;

    // Add consistent page footer onto every page
    for (let i = 0; i < totalPages; i++) {
      this.pages[i].push(
        `BT /F1 8 Tf 0.55 0.60 0.68 rg ${MARGIN_X} 26 Td (Generated by TalentAI Assessment Platform) Tj ET`,
        `BT /F1 8 Tf 0.55 0.60 0.68 rg ${PAGE_W - MARGIN_X - 65} 26 Td (Page ${i + 1} of ${totalPages}) Tj ET`
      );
    }

    const pageObjIds: number[] = [];
    const objStrings: string[] = [];

    // 1: Catalog, 2: Pages, 3-5: Fonts
    const pageKidsOffset = 6;
    for (let i = 0; i < totalPages; i++) {
      pageObjIds.push(pageKidsOffset + i * 2);
    }

    objStrings[1] = `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`;
    objStrings[2] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map(id => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`;
    objStrings[3] = `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`;
    objStrings[4] = `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`;
    objStrings[5] = `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n`;

    for (let i = 0; i < totalPages; i++) {
      const pageId = pageKidsOffset + i * 2;
      const contentId = pageId + 1;
      const streamBody = this.pages[i].join('\n');
      const streamByteLen = encoder.encode(streamBody).length;

      objStrings[pageId] = `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`;
      objStrings[contentId] = `${contentId} 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamBody}\nendstream\nendobj\n`;
    }

    const header = `%PDF-1.4\n`;
    const parts: string[] = [header];
    const offsets: number[] = [0];
    let cursor = encoder.encode(header).length;

    const totalObjects = pageKidsOffset + totalPages * 2 - 1;
    for (let id = 1; id <= totalObjects; id++) {
      offsets[id] = cursor;
      const chunk = objStrings[id];
      parts.push(chunk);
      cursor += encoder.encode(chunk).length;
    }

    const xrefOffset = cursor;
    let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
    for (let id = 1; id <= totalObjects; id++) {
      xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    parts.push(xref, trailer);

    return encoder.encode(parts.join(''));
  }
}

export function triggerFileDownload(bytes: Uint8Array | BlobPart, mimeType: string, filename: string) {
  const part: BlobPart = bytes instanceof Uint8Array
    ? new Uint8Array(bytes).buffer as ArrayBuffer
    : bytes;
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function openHtmlReportInNewTab(html: string, onBlocked?: () => void) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  // Passing no window features string opens cleanly in a separate browser tab rather than a popup window
  const tab = window.open(url, '_blank');
  if (!tab) {
    URL.revokeObjectURL(url);
    onBlocked?.();
    return false;
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

export function exportCandidateReportPdf(
  candidate: any,
  metrics: { attempted: number; totalQuestions: number; unanswered: number; correct: number; pct: number; avgScore: number | null; hasViolations: boolean; totalViolations: number },
  eligibilityLabelText: string,
  stripHtmlFn: (s: string) => string
) {
  const doc = new PdfDocBuilder();
  const safeName = candidate?.name || 'Candidate';
  const tokenShort = String(candidate?.id || '').slice(-8) || 'REPORT';

  doc.addBanner(
    'TalentAI Candidate Evaluation Report',
    'Technical Code Review & Integrity Assessment',
    `Date: ${new Date().toLocaleDateString()} | #${tokenShort}`
  );

  doc.addKeyValueBox([
    ['Candidate Name', safeName],
    ['Email Address', candidate?.email || 'N/A'],
    ['Target Role', candidate?.jobTitle || 'Software Engineer'],
    ['Pipeline Status', candidate?.status || 'IN_REVIEW'],
  ]);

  const scoreStr = metrics.avgScore !== null
    ? `${metrics.avgScore} / ${metrics.hasViolations ? '70 (Violation Cap)' : '100'}`
    : 'N/A';
  const detailStr = `Success Rate: ${metrics.pct}% (${metrics.correct}/${metrics.totalQuestions || metrics.attempted} passed${metrics.unanswered > 0 ? ` | ${metrics.unanswered} unanswered = 0 pts` : ''}) | ${eligibilityLabelText}`;
  const violationAlert = metrics.hasViolations
    ? `INTEGRITY PENALTY APPLIED: -30 Points (${metrics.totalViolations} proctoring violation(s) flagged; scored out of 70 max)`
    : undefined;

  doc.addScoreBanner('Overall Technical Rating', scoreStr, detailStr, violationAlert);

  const sessions: any[] = candidate?.sessions || [];
  for (const s of sessions) {
    if (!s?.plagiarismReport) continue;
    const pr = s.plagiarismReport;
    const totalV = (pr.tabSwitchCount || 0) + (pr.copyPasteCount || 0) + (pr.exitFullScreenCount || 0);
    doc.addSectionHeading(`Integrity Report: ${s.interview?.title || 'Session'} (${totalV > 0 ? `${totalV} Violation(s)` : 'Clean'})`);
    doc.addParagraph(null, `Tab Switches: ${pr.tabSwitchCount || 0}   |   Copy-Paste Events: ${pr.copyPasteCount || 0}   |   Exit Fullscreen: ${pr.exitFullScreenCount || 0}`);
    try {
      const logs = JSON.parse(pr.violationsLog || '[]');
      if (Array.isArray(logs) && logs.length > 0) {
        for (const v of logs.slice(0, 15)) {
          const ts = v?.timestamp ? new Date(v.timestamp).toLocaleTimeString() : '';
          doc.addParagraph(null, `[${v?.type || 'EVENT'}] ${ts} - ${String(v?.details || '').slice(0, 300)}`, '0.6 0.1 0.1', 8.5);
        }
      }
    } catch {}
  }

  const allAnswers = sessions.flatMap((s: any) => s?.answers || []);
  if (allAnswers.length > 0) {
    doc.addSectionHeading('Detailed Question-by-Question Review');
    allAnswers.forEach((ans: any, idx: number) => {
      const evalObj = ans?.evaluation || {};
      const sc = evalObj.overrideScore ?? evalObj.score ?? 0;
      const qTitle = stripHtmlFn(ans?.question?.text || ans?.question?.title || 'Technical Question');

      doc.addParagraph(`Question ${idx + 1} (Score: ${sc}/100)`, qTitle, '0.06 0.09 0.16', 9.2);
      if (ans?.codeContent) {
        doc.addCodeBlock('Candidate Submitted Code:', ans.codeContent);
      }
      if (ans?.answerText) {
        doc.addParagraph('Written Response:', ans.answerText);
      }
      doc.addParagraph('Strengths:', evalObj.strengths || 'Code syntax structure submitted.', '0.09 0.40 0.20');
      doc.addParagraph('Areas to Improve:', evalObj.weaknesses || 'Check edge cases & optimal complexity.', '0.60 0.11 0.11');
      if (evalObj.overrideFeedback || evalObj.feedback) {
        doc.addParagraph('Reviewer Feedback:', evalObj.overrideFeedback || evalObj.feedback, '0.12 0.25 0.55');
      }
      doc.addDivider();
    });
  } else {
    doc.addParagraph(null, 'No submitted question responses recorded yet for this candidate.');
  }

  const fileSlug = safeName.replace(/[^a-zA-Z0-9]/g, '_') || 'Candidate';
  triggerFileDownload(doc.buildBytes(), 'application/pdf', `${fileSlug}_TalentAI_Report.pdf`);
}

export function exportResumeAtsPdf(
  parsedResult: any,
  atsBreakdown: any,
  atsScore: number,
  jobTitle: string
) {
  const doc = new PdfDocBuilder();
  const safeName = parsedResult?.name || 'Candidate';

  doc.addBanner(
    'TalentAI Autonomous ATS Dossier',
    `${safeName} | ${parsedResult?.email || 'No email'} | ${parsedResult?.phone || 'No phone'}`,
    `Role: ${jobTitle} | ${new Date().toLocaleDateString()}`
  );

  const bd = atsBreakdown?.breakdown || {};
  doc.addScoreBanner(
    `Genuine ATS Fit Score (${atsBreakdown?.level || 'Evaluated'})`,
    `${atsScore}%`,
    `Skills: ${bd.skills || 0}%  |  Experience: ${bd.experience || 0}%  |  Education: ${bd.education || 0}%  |  Keywords: ${bd.keywords || 0}%`
  );

  if (parsedResult?.summary) {
    doc.addSectionHeading('Executive Summary');
    doc.addParagraph(null, parsedResult.summary);
  }

  if (Array.isArray(parsedResult?.skills) && parsedResult.skills.length > 0) {
    doc.addSectionHeading('Extracted Core Skills');
    doc.addParagraph(null, parsedResult.skills.join(', '));
  }

  if (Array.isArray(atsBreakdown?.matchedKeywords) && atsBreakdown.matchedKeywords.length > 0) {
    doc.addParagraph('Matched Role Keywords:', atsBreakdown.matchedKeywords.join(', '), '0.09 0.40 0.20');
  }
  if (Array.isArray(atsBreakdown?.missingKeywords) && atsBreakdown.missingKeywords.length > 0) {
    doc.addParagraph('Missing Keywords / Gaps:', atsBreakdown.missingKeywords.join(', '), '0.60 0.11 0.11');
  }

  if (Array.isArray(atsBreakdown?.strengths) && atsBreakdown.strengths.length > 0) {
    doc.addSectionHeading('Key Strengths');
    atsBreakdown.strengths.forEach((s: string) => doc.addParagraph(null, `* ${s}`, '0.09 0.40 0.20'));
  }
  if (Array.isArray(atsBreakdown?.improvements) && atsBreakdown.improvements.length > 0) {
    doc.addSectionHeading('Recommended Improvements');
    atsBreakdown.improvements.forEach((s: string) => doc.addParagraph(null, `* ${s}`, '0.18 0.22 0.30'));
  }

  const fileSlug = safeName.replace(/[^a-zA-Z0-9]/g, '_') || 'Candidate';
  triggerFileDownload(doc.buildBytes(), 'application/pdf', `${fileSlug}_TalentAI_ATS_Report.pdf`);
}
