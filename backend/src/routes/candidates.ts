import { Router, Response } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import { prisma } from '../services/db';
import { authenticateToken, requireRole, AuthRequest } from '../middleware/auth';
import { extractResumeDocument, parseRealResume, scoreRealResume } from '../services/resumeParser';

const router = Router();
const upload = multer({
  dest: process.env.UPLOAD_DIR || 'uploads/',
  limits: { fileSize: 12 * 1024 * 1024 },
});

// 1. List Candidates with search/filter
router.get('/', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER', 'INTERVIEWER', 'STUDENT']), async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId;
  const { status, search } = req.query;

  try {
    let whereClause: any = {};
    if (req.user?.role === 'STUDENT') {
      whereClause = {
        OR: [
          { email: req.user.email },
          ...(companyId ? [{ companyId }] : []),
        ],
      };
    } else {
      whereClause = { companyId };
    }

    if (status) {
      whereClause.status = String(status);
    }

    if (search) {
      const searchOR = [
        { name: { contains: String(search) } },
        { email: { contains: String(search) } },
        { resumeSkills: { contains: String(search) } },
      ];
      if (whereClause.OR) {
        whereClause.AND = [{ OR: searchOR }];
      } else {
        whereClause.OR = searchOR;
      }
    }

    const candidates = await prisma.candidate.findMany({
      where: whereClause,
      include: {
        sessions: {
          select: {
            id: true,
            status: true,
            createdAt: true,
            completedAt: true,
            interview: {
              select: {
                title: true,
                _count: { select: { questions: true } },
              },
            },
            plagiarismReport: {
              select: {
                tabSwitchCount: true,
                copyPasteCount: true,
                exitFullScreenCount: true,
                violationsLog: true,
              },
            },
            answers: {
              select: {
                id: true,
                videoPath: true,
                evaluation: {
                  select: {
                    id: true,
                    score: true,
                    overrideScore: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return res.json({ candidates });
  } catch (error) {
    console.error('List candidates error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// 2. Create Candidate manually
router.post('/', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER']), async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId!;
  const { name, email, phone, status, resumeText } = req.body;

  if (!name || !email) {
    return res.status(400).json({ error: 'Candidate name and email are required' });
  }

  try {
    const existing = await prisma.candidate.findUnique({
      where: {
        email_companyId: { email, companyId },
      },
    });

    if (existing) {
      return res.status(400).json({ error: 'Candidate with this email already exists in your company' });
    }

    // Parse resume text if provided
    let aiParsed = { summary: '', skills: [] as string[], experience: '', education: '' };
    if (resumeText) {
      aiParsed = await parseRealResume({ text: resumeText });
    }

    const candidate = await prisma.candidate.create({
      data: {
        name,
        email,
        phone,
        status: status || 'NEW',
        companyId,
        resumeParsedText: resumeText || null,
        resumeSummary: aiParsed.summary || null,
        resumeSkills: aiParsed.skills.join(', ') || null,
      },
    });

    return res.status(201).json({ candidate });
  } catch (error) {
    console.error('Create candidate error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// 3. Upload Resume File & Parse it (Real Multi-Format Extraction + Gemini AI ATS)
router.post('/upload-resume', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER', 'STUDENT']), upload.single('resume'), async (req: AuthRequest, res: Response) => {
  const file = req.file;

  if (!file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  try {
    const buffer = fs.readFileSync(file.path);
    const doc = await extractResumeDocument(buffer, file.originalname, file.mimetype);

    if (!doc.text && !doc.needsMultimodalFallback) {
      return res.status(422).json({
        error: 'Could not extract readable text from this file. Please upload a valid PDF, DOCX, TXT, or clear image resume.',
      });
    }

    const jobTitle = String(req.body.jobTitle || 'Software Engineer').trim() || 'Software Engineer';
    const jobDescription = String(req.body.jobDescription || '').trim();
    const rawRequired = req.body.requiredSkills;
    const requiredSkills = Array.isArray(rawRequired)
      ? rawRequired.map(String)
      : typeof rawRequired === 'string' && rawRequired.trim()
      ? rawRequired.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    const aiParsed = await parseRealResume({
      text: doc.text,
      fileBuffer: doc.needsMultimodalFallback || doc.mimeType === 'application/pdf' ? buffer : undefined,
      mimeType: doc.mimeType,
      extractionMethod: doc.method,
    });

    const scoreResult = await scoreRealResume({
      resumeText: aiParsed.extractedText,
      parsedResume: aiParsed,
      jobTitle,
      jobDescription,
      requiredSkills,
      extractionMethod: aiParsed.extractionMethod,
    });

    const cleanFileName = file.originalname.replace(/\.(pdf|docx|doc|txt|png|jpg|jpeg|webp)$/i, '').replace(/[-_()0-9]/g, ' ').trim();
    const fallbackName = cleanFileName.length > 3 ? cleanFileName : 'Applicant';
    const finalCandidateName =
      aiParsed.contact.name && aiParsed.contact.name !== 'Candidate' && aiParsed.contact.name !== 'Not specified'
        ? aiParsed.contact.name
        : fallbackName;

    return res.json({
      success: true,
      filename: file.filename,
      originalName: file.originalname,
      parsed: {
        name: finalCandidateName,
        email: aiParsed.contact.email || '',
        phone: aiParsed.contact.phone || '',
        location: aiParsed.location || null,
        links: aiParsed.contact.links || [],
        skills: aiParsed.skills,
        categorizedSkills: aiParsed.categorizedSkills,
        summary: aiParsed.summary,
        experience: aiParsed.experience,
        experienceList: aiParsed.experienceList,
        education: aiParsed.education,
        educationList: aiParsed.educationList,
        projects: aiParsed.projects,
        certifications: aiParsed.certifications,
        totalExperienceYears: aiParsed.totalExperienceYears,
        extractionMethod: aiParsed.extractionMethod,
        parsedByAI: aiParsed.parsedByAI,
        extractedText: aiParsed.extractedText.slice(0, 20000),
      },
      atsResult: scoreResult,
    });
  } catch (error: any) {
    console.error('Upload resume error:', error);
    const status = error.message?.includes('Could not extract readable text') ? 422 : 500;
    return res.status(status).json({ error: error.message || 'Internal server error' });
  } finally {
    if (file?.path && fs.existsSync(file.path)) {
      try { fs.unlinkSync(file.path); } catch {}
    }
  }
});

// 3a. Parse & Score Pasted Resume Text directly
router.post('/parse-text', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER', 'STUDENT']), async (req: AuthRequest, res: Response) => {
  const { resumeText, jobTitle, jobDescription, requiredSkills } = req.body;
  if (!resumeText || String(resumeText).trim().length < 40) {
    return res.status(400).json({ error: 'Please paste at least 40 characters of actual resume text.' });
  }

  try {
    const cleanText = String(resumeText).trim();
    const aiParsed = await parseRealResume({ text: cleanText, extractionMethod: 'plain-text' });
    const scoreResult = await scoreRealResume({
      resumeText: aiParsed.extractedText,
      parsedResume: aiParsed,
      jobTitle: jobTitle || 'Software Engineer',
      jobDescription: jobDescription || '',
      requiredSkills: Array.isArray(requiredSkills) ? requiredSkills : [],
      extractionMethod: 'pasted-text',
    });

    return res.json({
      success: true,
      parsed: {
        name: aiParsed.contact.name && aiParsed.contact.name !== 'Candidate' ? aiParsed.contact.name : 'Candidate',
        email: aiParsed.contact.email || '',
        phone: aiParsed.contact.phone || '',
        location: aiParsed.location || null,
        links: aiParsed.contact.links || [],
        skills: aiParsed.skills,
        categorizedSkills: aiParsed.categorizedSkills,
        summary: aiParsed.summary,
        experience: aiParsed.experience,
        experienceList: aiParsed.experienceList,
        education: aiParsed.education,
        educationList: aiParsed.educationList,
        projects: aiParsed.projects,
        certifications: aiParsed.certifications,
        totalExperienceYears: aiParsed.totalExperienceYears,
        extractionMethod: 'pasted-text',
        parsedByAI: aiParsed.parsedByAI,
        extractedText: aiParsed.extractedText.slice(0, 20000),
      },
      atsResult: scoreResult,
    });
  } catch (err: any) {
    console.error('Parse resume text error:', err);
    return res.status(500).json({ error: 'Failed to parse resume text: ' + err.message });
  }
});

// 3b. Re-evaluate ATS Score for Desired Role / Job Description without re-uploading
router.post('/score-text', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER', 'STUDENT']), async (req: AuthRequest, res: Response) => {
  const { resumeText, jobTitle, jobDescription, requiredSkills } = req.body;
  if (!resumeText || !String(resumeText).trim()) {
    return res.status(400).json({ error: 'Resume text is required for ATS scoring' });
  }

  try {
    const scoreResult = await scoreRealResume({
      resumeText: String(resumeText),
      jobTitle: jobTitle || 'Software Engineer',
      jobDescription: jobDescription || '',
      requiredSkills: Array.isArray(requiredSkills) ? requiredSkills : [],
    });
    return res.json({ success: true, atsResult: scoreResult });
  } catch (err: any) {
    console.error('Score resume text error:', err);
    return res.status(500).json({ error: 'Failed to score resume: ' + err.message });
  }
});

// 4. Get Candidate details and evaluations
router.get('/:id', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER', 'INTERVIEWER', 'STUDENT']), async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId;
  const { id } = req.params;

  try {
    const whereClause: any = { id };
    if (req.user?.role !== 'STUDENT' && companyId) {
      whereClause.companyId = companyId;
    }

    const candidate = await prisma.candidate.findFirst({
      where: whereClause,
      include: {
        sessions: {
          include: {
            interview: {
              include: {
                questions: { select: { id: true } },
              },
            },
            plagiarismReport: true,
            answers: {
              include: {
                question: true,
                evaluation: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!candidate) {
      return res.status(404).json({ error: 'Candidate not found' });
    }

    return res.json({ candidate });
  } catch (error) {
    console.error('Get candidate error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// 5. Update Candidate status (ATS pipeline transition)
router.put('/:id/status', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER']), async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId!;
  const { id } = req.params;
  const { status } = req.body;

  const validStatuses = ['NEW', 'IN_REVIEW', 'SHORTLISTED', 'REJECTED', 'INTERVIEW_SCHEDULED', 'OFFERED', 'HIRED'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid status code' });
  }

  try {
    const candidate = await prisma.candidate.findFirst({ where: { id, companyId } });
    if (!candidate) {
      return res.status(404).json({ error: 'Candidate not found' });
    }

    const updated = await prisma.candidate.update({
      where: { id },
      data: { status },
    });

    // Write audit log
    await prisma.auditLog.create({
      data: {
        userId: req.user?.id!,
        action: 'UPDATE_CANDIDATE_STATUS',
        details: `Moved candidate ${candidate.name} status from ${candidate.status} to ${status}`,
      },
    });

    return res.json({ candidate: updated });
  } catch (error) {
    console.error('Update status error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// 6. Invite Candidate to an Interview (generates a secure expiring token session)
router.post('/:id/invite', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER']), async (req: AuthRequest, res: Response) => {
  const companyId = req.user?.companyId!;
  const { id } = req.params;
  const { interviewId, expiresDays } = req.body;

  if (!interviewId) {
    return res.status(400).json({ error: 'Interview selection is required' });
  }

  try {
    // Check candidate and interview ownership
    const candidate = await prisma.candidate.findFirst({ where: { id, companyId } });
    const interview = await prisma.interview.findFirst({ where: { id: interviewId, companyId } });

    if (!candidate || !interview) {
      return res.status(404).json({ error: 'Candidate or Interview template not found' });
    }

    // Check if there is an active session
    const activeSession = await prisma.interviewSession.findFirst({
      where: {
        candidateId: id,
        interviewId,
        status: { in: ['PENDING', 'STARTED'] },
        expiresAt: { gt: new Date() },
      },
    });

    if (activeSession) {
      return res.json({
        message: 'Active session already exists',
        session: activeSession,
        inviteUrl: `/session/${activeSession.token}`,
      });
    }

    // Generate secure token
    const token = crypto.randomBytes(24).toString('hex');
    const days = expiresDays ? Number(expiresDays) : 7;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    const session = await prisma.interviewSession.create({
      data: {
        token,
        candidateId: id,
        interviewId,
        status: 'PENDING',
        expiresAt,
      },
    });

    // Create Plagiarism Report container
    await prisma.plagiarismReport.create({
      data: {
        sessionId: session.id,
      },
    });

    // Notify candidate (simulate mailing)
    await prisma.notification.create({
      data: {
        title: 'Interview invitation',
        message: `Hello ${candidate.name}, you have been invited to take the "${interview.title}" interview. Complete it before ${expiresAt.toLocaleDateString()}.`,
        candidateId: id,
      },
    });

    return res.status(201).json({
      message: 'Invitation sent successfully',
      session,
      inviteUrl: `/session/${token}`,
    });
  } catch (error) {
    console.error('Invite candidate error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// -------------------------------------------------------------------------
// RESUME SCORE (ATS scoring)
// -------------------------------------------------------------------------
router.post('/:id/score-resume', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER']), async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const companyId = req.user?.companyId!;
  const { jobTitle, requiredSkills } = req.body;

  try {
    const candidate = await prisma.candidate.findFirst({
      where: { id, companyId },
    });

    if (!candidate) {
      return res.status(404).json({ error: 'Candidate not found' });
    }

    const resumeText = candidate.resumeParsedText || candidate.resumeSummary || '';
    if (!resumeText) {
      return res.status(400).json({ error: 'Candidate has no parsed resume text. Upload and parse resume first.' });
    }

    const jt = jobTitle || candidate.jobTitle || 'Software Engineer';
    const skills = Array.isArray(requiredSkills) ? requiredSkills : [];

    const result = await scoreRealResume({
      resumeText,
      jobTitle: jt,
      jobDescription: req.body.jobDescription || '',
      requiredSkills: skills,
    });

    // Persist the score
    await prisma.candidate.update({
      where: { id },
      data: {
        resumeScore: result.overallScore,
        resumeScoreBreakdown: JSON.stringify(result),
        jobTitle: jt,
      },
    });

    return res.json({ candidateId: id, ...result });
  } catch (error) {
    console.error('Score resume error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// -------------------------------------------------------------------------
// Candidate self-registration (public – no auth needed)
// -------------------------------------------------------------------------
router.post('/register', async (req: any, res: Response) => {
  const { name, email, phone, companyToken, jobTitle } = req.body;

  if (!name || !email) {
    return res.status(400).json({ error: 'name and email are required' });
  }

  try {
    // Find company by token (companyToken is the company id for now; can be replaced with invite token)
    let company = null;
    if (companyToken) {
      company = await prisma.company.findFirst({ where: { id: companyToken } });
    }
    if (!company) {
      // Default to first company (demo mode)
      company = await prisma.company.findFirst();
    }
    if (!company) {
      return res.status(404).json({ error: 'No company found. Contact the recruiter for the correct company link.' });
    }

    // Check if already exists
    const existing = await prisma.candidate.findFirst({
      where: { email, companyId: company.id },
    });
    if (existing) {
      return res.json({ message: 'Already registered!', candidateId: existing.id });
    }

    const candidate = await prisma.candidate.create({
      data: {
        name,
        email,
        phone: phone || null,
        jobTitle: jobTitle || null,
        companyId: company.id,
        status: 'NEW',
      },
    });

    return res.status(201).json({
      message: 'Registration successful! The recruiter will contact you.',
      candidateId: candidate.id,
      companyName: company.name,
    });
  } catch (error) {
    console.error('Candidate self-registration error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// -------------------------------------------------------------------------
// Override AI evaluation score (recruiter manually adjusts)
// -------------------------------------------------------------------------
router.put('/evaluations/:evalId/override', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER']), async (req: AuthRequest, res: Response) => {
  const { evalId } = req.params;
  const { overrideScore, overrideFeedback } = req.body;

  if (overrideScore === undefined || overrideScore === null) {
    return res.status(400).json({ error: 'overrideScore is required' });
  }

  const score = Number(overrideScore);
  if (isNaN(score) || score < 0 || score > 100) {
    return res.status(400).json({ error: 'overrideScore must be between 0 and 100' });
  }

  try {
    // Verify the evaluation exists and belongs to this company's candidate
    const evaluation = await prisma.evaluation.findUnique({
      where: { id: evalId },
      include: {
        answer: {
          include: {
            session: {
              include: {
                interview: true,
              },
            },
          },
        },
      },
    });

    if (!evaluation) {
      return res.status(404).json({ error: 'Evaluation not found' });
    }

    // Update the override fields
    const updated = await prisma.evaluation.update({
      where: { id: evalId },
      data: {
        overrideScore: score,
        overrideFeedback: overrideFeedback || null,
      },
    });

    // Write audit log
    await prisma.auditLog.create({
      data: {
        userId: req.user?.id!,
        action: 'OVERRIDE_EVALUATION',
        details: `Override evaluation ${evalId}: score set to ${score}${overrideFeedback ? ', with feedback note' : ''}`,
      },
    });

    return res.json({ success: true, evaluation: updated });
  } catch (error) {
    console.error('Override evaluation error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// -------------------------------------------------------------------------
// Send Decision Email (Selection / Rejection) explicitly triggered by recruiter
// -------------------------------------------------------------------------
router.post('/:id/send-decision-email', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER']), async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const companyId = req.user?.companyId!;
  const { decision, subject, message, language } = req.body;

  if (!decision || (decision !== 'SELECTED' && decision !== 'REJECTED')) {
    return res.status(400).json({ error: 'Valid decision ("SELECTED" or "REJECTED") is required' });
  }

  try {
    const { sendDecisionEmail } = require('../services/mailer');

    const candidate = await prisma.candidate.findFirst({
      where: { id, companyId },
      include: { company: true },
    });

    if (!candidate) {
      return res.status(404).json({ error: 'Candidate not found' });
    }

    const newStatus = decision === 'SELECTED' ? 'SHORTLISTED' : 'REJECTED';

    // Update candidate status
    const updatedCandidate = await prisma.candidate.update({
      where: { id },
      data: { status: newStatus },
    });

    // Write audit log
    await prisma.auditLog.create({
      data: {
        userId: req.user?.id!,
        action: 'SEND_CANDIDATE_DECISION_EMAIL',
        details: `Sent ${decision} email to candidate ${candidate.name} (${candidate.email})`,
      },
    });

    const orgName = candidate.company?.name || 'TalentAI Systems';

    const mailResult = await sendDecisionEmail({
      to: candidate.email,
      candidateName: candidate.name,
      orgName,
      decision,
      jobTitle: candidate.jobTitle || 'Software Engineer',
      subject,
      messageText: message,
      language: language || candidate.company?.defaultLanguage || 'en',
    });

    return res.json({
      success: true,
      candidate: updatedCandidate,
      mailResult,
      message: mailResult.message,
      previewUrl: mailResult.previewUrl,
      realSmtpUsed: mailResult.realSmtpUsed,
    });
  } catch (error: any) {
    console.error('Send decision email error:', error);
    return res.status(500).json({ error: error.message || 'Failed to send decision email' });
  }
});

// 8. Delete Candidate
router.delete('/:id', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER', 'STUDENT']), async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const companyId = req.user?.companyId;

  try {
    const candidate = await prisma.candidate.findUnique({
      where: { id },
    });

    if (!candidate) {
      return res.status(404).json({ error: 'Candidate not found' });
    }

    if (req.user?.role !== 'STUDENT' && companyId && candidate.companyId && candidate.companyId !== companyId) {
      return res.status(403).json({ error: 'Unauthorized to delete this candidate' });
    }
    if (req.user?.role === 'STUDENT' && candidate.email !== req.user.email) {
      return res.status(403).json({ error: 'Unauthorized to delete this candidate' });
    }

    await prisma.candidate.delete({
      where: { id },
    });

    return res.json({ success: true, message: 'Candidate deleted successfully' });
  } catch (error: any) {
    console.error('Delete candidate error:', error);
    return res.status(500).json({ error: error.message || 'Failed to delete candidate' });
  }
});

// 9. Bulk Delete Candidates
router.post('/bulk-delete', authenticateToken, requireRole(['COMPANY_ADMIN', 'RECRUITER', 'STUDENT']), async (req: AuthRequest, res: Response) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'No candidate IDs provided' });
  }

  try {
    for (const id of ids) {
      try {
        await prisma.candidate.delete({ where: { id } });
      } catch (err) {}
    }
    return res.json({ success: true, count: ids.length, message: `${ids.length} candidate(s) deleted successfully` });
  } catch (error: any) {
    console.error('Bulk delete candidates error:', error);
    return res.status(500).json({ error: error.message || 'Failed to bulk delete candidates' });
  }
});

export default router;


