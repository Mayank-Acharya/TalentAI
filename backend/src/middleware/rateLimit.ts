import { Request, Response, NextFunction } from 'express';
import { sharedIncr } from '../services/sharedStore';

interface RateLimitOptions {
  name: string;
  windowMs: number;
  maxRequests: number;
  message?: string;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function createRateLimiter(options: RateLimitOptions) {
  const windowSeconds = Math.max(1, Math.ceil(options.windowMs / 1000));

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ip = getClientIp(req);
      const bucket = Math.floor(Date.now() / options.windowMs);
      const key = `rl:${options.name}:${ip}:${bucket}`;
      const count = await sharedIncr(key, windowSeconds);

      const remaining = Math.max(0, options.maxRequests - count);
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(remaining));

      if (count > options.maxRequests) {
        res.setHeader('Retry-After', String(windowSeconds));
        return res.status(429).json({
          error: options.message || 'Too many requests. Please wait a moment and try again.',
        });
      }
      return next();
    } catch {
      // Never block valid traffic if rate limiter storage hits an unexpected error
      return next();
    }
  };
}
