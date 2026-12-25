import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

// Load environment variables
dotenv.config();

import { prisma } from './services/db';
import { createRateLimiter } from './middleware/rateLimit';
import { isRedisConfigured } from './services/sharedStore';
import { isObjectStorageEnabled } from './services/storage';
import authRouter from './routes/auth';
import companiesRouter from './routes/companies';
import interviewsRouter from './routes/interviews';
import candidatesRouter from './routes/candidates';
import sessionsRouter from './routes/sessions';
import analyticsRouter from './routes/analytics';
import billingRouter from './routes/billing';
import leetcodeRouter from './routes/leetcode';
import judgeRouter from './routes/judge';
import questionbankRouter from './routes/questionbank';
import studentRouter from './routes/student';
import arenaRouter from './routes/arena';
import noraRouter from './routes/nora';

const app = express();
const PORT = process.env.PORT || 5000;

// Respect reverse-proxy client IPs on Render/Vercel/Cloudflare
app.set('trust proxy', 1);

// Baseline security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  next();
});

// Enable CORS
app.use(cors());

// Parse JSON payloads (10mb limit for screen vision frames; preserve rawBody for Dodo Standard Webhooks)
app.use(express.json({
  limit: '10mb',
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  },
}));

// Ensure upload directory exists
const uploadDir = process.env.UPLOAD_DIR || './uploads';
const resolvedUploadDir = path.resolve(uploadDir);
if (!fs.existsSync(resolvedUploadDir)) {
  fs.mkdirSync(resolvedUploadDir, { recursive: true });
  console.log(`Created uploads directory at: ${resolvedUploadDir}`);
}

// Serve uploaded assets statically (videos, resumes) with proper video MIME types
app.use('/uploads', express.static(resolvedUploadDir, {
  setHeaders: (res, filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.webm' || ext === '.mp4' || ext === '.mkv' || !ext) {
      res.setHeader('Content-Type', 'video/webm');
      res.setHeader('Accept-Ranges', 'bytes');
    }
  }
}));

// Rate limiters (Redis-backed when UPSTASH_REDIS_REST_URL is set; bounded memory fallback otherwise)
const authLimiter = createRateLimiter({
  name: 'auth',
  windowMs: 15 * 60 * 1000,
  maxRequests: 40,
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});
const heavyComputeLimiter = createRateLimiter({
  name: 'compute',
  windowMs: 60 * 1000,
  maxRequests: 60,
  message: 'Rate limit exceeded for AI/execution requests. Please slow down.',
});
const generalApiLimiter = createRateLimiter({
  name: 'api',
  windowMs: 60 * 1000,
  maxRequests: 360,
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/judge', heavyComputeLimiter);
app.use('/api/nora', heavyComputeLimiter);
app.use('/api', generalApiLimiter);

// Register API Routes
app.use('/api/auth', authRouter);
app.use('/api/companies', companiesRouter);
app.use('/api/interviews', interviewsRouter);
app.use('/api/candidates', candidatesRouter);
app.use('/api/sessions', sessionsRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/billing', billingRouter);
app.use('/api/leetcode', leetcodeRouter);
app.use('/api/judge', judgeRouter);
app.use('/api/question-bank', questionbankRouter);
app.use('/api/student', studentRouter);
app.use('/api/arena', arenaRouter);
app.use('/api/nora', noraRouter);

// Basic health check endpoint
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'TalentAI Backend API is running', time: new Date() });
});

app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.json({
      status: 'ok',
      db: 'connected',
      sharedStore: isRedisConfigured() ? 'redis' : 'memory',
      storage: isObjectStorageEnabled() ? 's3-r2' : 'local-disk',
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date(),
    });
  } catch (err: any) {
    return res.status(503).json({
      status: 'degraded',
      db: 'disconnected',
      error: err?.message || 'Database check failed',
      time: new Date(),
    });
  }
});

// Start Express Server on both PORT (5000) and Render default (10000)
const primaryPort = Number(process.env.PORT) || 5000;
const primaryServer = app.listen(primaryPort, '0.0.0.0', () => {
  console.log(`[TalentAI Server] running on http://0.0.0.0:${primaryPort}`);
  console.log(`[Database Connection] using configuration in Prisma schema`);
});

let secondaryServer: ReturnType<typeof app.listen> | null = null;
if (primaryPort !== 10000) {
  try {
    secondaryServer = app.listen(10000, '0.0.0.0', () => {
      console.log(`[TalentAI Server] also listening on http://0.0.0.0:10000`);
    });
    secondaryServer.on('error', (err: any) => {
      console.log('Dual port bind notice:', err?.message || err);
    });
  } catch (err) {
    console.log('Dual port bind notice:', err);
  }
}

const shutdown = async (signal: string) => {
  console.log(`Received ${signal}, shutting down cleanly...`);
  primaryServer.close();
  if (secondaryServer) secondaryServer.close();
  await prisma.$disconnect().catch(() => {});
  process.exit(0);
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
