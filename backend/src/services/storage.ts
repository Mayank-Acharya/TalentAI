import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// Zero-dependency S3 / Cloudflare R2 object storage adapter using AWS Signature V4,
// falling back automatically to UPLOAD_DIR local storage when S3/R2 env vars are unset.

function getObjectStorageConfig() {
  const bucket = process.env.S3_BUCKET?.trim();
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
  const endpoint = process.env.S3_ENDPOINT?.trim().replace(/\/$/, '');
  const region = process.env.S3_REGION?.trim() || 'auto';
  const publicBaseUrl = process.env.S3_PUBLIC_URL?.trim().replace(/\/$/, '');

  if (!bucket || !accessKeyId || !secretAccessKey || !endpoint) {
    return null;
  }
  return { bucket, accessKeyId, secretAccessKey, endpoint, region, publicBaseUrl };
}

export function isObjectStorageEnabled(): boolean {
  return Boolean(getObjectStorageConfig());
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

async function uploadToS3Compatible(
  buffer: Buffer,
  objectKey: string,
  contentType: string
): Promise<string> {
  const cfg = getObjectStorageConfig()!;
  const parsedEndpoint = new URL(cfg.endpoint);
  const host = parsedEndpoint.host;
  const normalizedKey = objectKey.replace(/^\/+/, '');
  const targetUrl = `${cfg.endpoint}/${cfg.bucket}/${normalizedKey}`;
  const canonicalUri = `/${cfg.bucket}/${normalizedKey}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(buffer);

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, cfg.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(targetUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    body: new Uint8Array(buffer),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Object storage upload failed (${res.status}): ${errText.slice(0, 160)}`);
  }

  return cfg.publicBaseUrl ? `${cfg.publicBaseUrl}/${normalizedKey}` : targetUrl;
}

export async function saveUploadedVideo(
  buffer: Buffer,
  filename: string,
  contentType = 'video/webm'
): Promise<string> {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');

  if (getObjectStorageConfig()) {
    try {
      return await uploadToS3Compatible(buffer, `videos/${safeName}`, contentType);
    } catch (err) {
      console.error('S3/R2 upload failed, falling back to local disk:', err);
    }
  }

  const uploadDir = process.env.UPLOAD_DIR || 'uploads';
  const absDir = path.resolve(uploadDir);
  if (!fs.existsSync(absDir)) {
    fs.mkdirSync(absDir, { recursive: true });
  }
  const filePath = path.join(absDir, safeName);
  await fs.promises.writeFile(filePath, buffer);
  // Return normalized relative route for /uploads static middleware
  return path.posix.join(uploadDir.replace(/\\/g, '/').replace(/\/$/, ''), safeName);
}
