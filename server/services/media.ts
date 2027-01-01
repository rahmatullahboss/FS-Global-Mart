import crypto from 'node:crypto';
import { getEnv } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import { getRequestContext } from '../runtime/context';

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024; // 5MB

export type MediaPurpose = 'product' | 'hero' | 'logo' | 'category';

export interface UploadedMediaResult {
  url: string;
  cardUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  contentType: string;
}

export type DetectedImageFormat = {
  ext: 'jpg' | 'png' | 'webp' | 'avif';
  contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif';
};

/**
 * Detects real image format from magic bytes — never trusting client MIME alone.
 */
export function detectImageFormat(buf: Buffer): DetectedImageFormat | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'heic' || brand === 'mif1') {
      return { ext: 'avif', contentType: 'image/avif' };
    }
  }
  return null;
}

/**
 * Validates raw magic bytes for JPEG, PNG, WebP, or AVIF — never trusting client MIME alone.
 */
export function validateImageMagicBytes(buf: Buffer): boolean {
  return detectImageFormat(buf) !== null;
}

export function isR2Configured(): boolean {
  const ctx = getRequestContext();
  if (ctx?.r2Public) return true;
  const env = getEnv();
  return Boolean(
    env.R2_ACCOUNT_ID &&
      env.R2_ACCESS_KEY_ID &&
      env.R2_SECRET_ACCESS_KEY &&
      env.R2_BUCKET &&
      env.R2_PUBLIC_BASE_URL
  );
}

let cachedS3Client: { send: (cmd: unknown) => Promise<unknown> } | null = null;

async function getNodeS3Client(): Promise<{
  client: { send: (cmd: unknown) => Promise<unknown> };
  PutObjectCommand: new (input: Record<string, unknown>) => unknown;
  bucket: string;
  publicBaseUrl: string;
}> {
  const env = getEnv();
  const acc = env.R2_ACCOUNT_ID;
  const kid = env.R2_ACCESS_KEY_ID;
  const sec = env.R2_SECRET_ACCESS_KEY;
  const bkt = env.R2_BUCKET;
  const pub = env.R2_PUBLIC_BASE_URL;

  if (!acc || !kid || !sec || !bkt || !pub) {
    throw new AppError(
      503,
      'R2_NOT_CONFIGURED',
      'Cloudflare R2 media storage is not configured (bind R2_MEDIA_PUBLIC in Workers or set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, and R2_PUBLIC_BASE_URL).'
    );
  }

  // Dynamic import via variable prevents Wrangler/esbuild from bundling Node-only AWS SDK into Workers
  const s3ModuleName = '@aws-sdk/client-s3';
  const s3Mod = (await import(/* @vite-ignore */ s3ModuleName)) as {
    S3Client: new (cfg: Record<string, unknown>) => { send: (cmd: unknown) => Promise<unknown> };
    PutObjectCommand: new (input: Record<string, unknown>) => unknown;
  };

  if (!cachedS3Client) {
    cachedS3Client = new s3Mod.S3Client({
      region: 'auto',
      endpoint: `https://${acc}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: kid,
        secretAccessKey: sec,
      },
    });
  }

  return {
    client: cachedS3Client,
    PutObjectCommand: s3Mod.PutObjectCommand,
    bucket: bkt,
    publicBaseUrl: pub.replace(/\/$/, ''),
  };
}

export async function processAndUploadImage(params: {
  buffer: Buffer;
  purpose: MediaPurpose;
  originalName?: string;
}): Promise<UploadedMediaResult> {
  if (params.buffer.length === 0) {
    throw new AppError(400, 'EMPTY_FILE', 'Uploaded image file is empty.');
  }
  if (params.buffer.length > MAX_MEDIA_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Image must be 5MB or smaller.');
  }
  const detected = detectImageFormat(params.buffer);
  if (!detected) {
    throw new AppError(
      400,
      'INVALID_IMAGE_FORMAT',
      'Unsupported image binary. Upload a valid JPEG, PNG, WebP, or AVIF image.'
    );
  }

  const datePrefix = new Date().toISOString().slice(0, 7);
  const fileId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const baseKey = `${params.purpose}/${datePrefix}/${fileId}`;
  const cacheControl = 'public, max-age=31536000, immutable';

  // Path A: Cloudflare Workers native R2 binding (zero native C++ dependencies)
  const reqCtx = getRequestContext();
  if (reqCtx?.r2Public) {
    const key = `${baseKey}.${detected.ext}`;
    await reqCtx.r2Public.put(key, params.buffer, {
      httpMetadata: {
        contentType: detected.contentType,
        cacheControl,
      },
    });

    const env = getEnv();
    const publicBase = env.R2_PUBLIC_BASE_URL
      ? env.R2_PUBLIC_BASE_URL.replace(/\/$/, '')
      : `${env.APP_ORIGIN.replace(/\/$/, '')}/api/v1/media`;
    const publicUrl = `${publicBase}/${key}`;

    return {
      url: publicUrl,
      cardUrl: publicUrl,
      thumbUrl: publicUrl,
      width: 0,
      height: 0,
      sizeBytes: params.buffer.length,
      contentType: detected.contentType,
    };
  }

  // Path B: Node.js VPS — sharp 3-tier WebP conversion + S3-compatible R2 upload
  const { client, PutObjectCommand, bucket, publicBaseUrl } = await getNodeS3Client();

  const sharpModuleName = 'sharp';
  const sharpMod = (await import(/* @vite-ignore */ sharpModuleName)) as {
    default: (input: Buffer) => {
      autoOrient: () => {
        resize: (opts: { width: number; withoutEnlargement: boolean }) => {
          webp: (opts: { quality: number }) => {
            toBuffer: (opts?: { resolveWithObject: true }) => Promise<
              Buffer | { data: Buffer; info: { width: number; height: number } }
            >;
          };
        };
      };
    };
  };
  const sharp = sharpMod.default;

  const maxDetailWidth = params.purpose === 'hero' ? 1920 : params.purpose === 'logo' ? 512 : 1400;
  const maxCardWidth = params.purpose === 'hero' ? 1200 : 640;
  const maxThumbWidth = 240;

  const [detailResult, cardBuffer, thumbBuffer] = await Promise.all([
    sharp(params.buffer)
      .autoOrient()
      .resize({ width: maxDetailWidth, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true }) as Promise<{
      data: Buffer;
      info: { width: number; height: number };
    }>,
    sharp(params.buffer)
      .autoOrient()
      .resize({ width: maxCardWidth, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer() as Promise<Buffer>,
    sharp(params.buffer)
      .autoOrient()
      .resize({ width: maxThumbWidth, withoutEnlargement: true })
      .webp({ quality: 74 })
      .toBuffer() as Promise<Buffer>,
  ]);

  const detailKey = `${baseKey}.webp`;
  const cardKey = `${baseKey}-card.webp`;
  const thumbKey = `${baseKey}-thumb.webp`;

  await Promise.all([
    client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: detailKey,
        Body: detailResult.data,
        ContentType: 'image/webp',
        CacheControl: cacheControl,
      })
    ),
    client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: cardKey,
        Body: cardBuffer,
        ContentType: 'image/webp',
        CacheControl: cacheControl,
      })
    ),
    client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: thumbKey,
        Body: thumbBuffer,
        ContentType: 'image/webp',
        CacheControl: cacheControl,
      })
    ),
  ]);

  return {
    url: `${publicBaseUrl}/${detailKey}`,
    cardUrl: `${publicBaseUrl}/${cardKey}`,
    thumbUrl: `${publicBaseUrl}/${thumbKey}`,
    width: detailResult.info.width,
    height: detailResult.info.height,
    sizeBytes: detailResult.data.length,
    contentType: 'image/webp',
  };
}
