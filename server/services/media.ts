import crypto from 'node:crypto';
import sharp from 'sharp';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getEnv } from '../config/env';
import { AppError } from '../middleware/errorHandler';

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024; // 5MB

export type MediaPurpose = 'product' | 'hero' | 'logo' | 'category';

export interface UploadedMediaResult {
  url: string;
  cardUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  contentType: 'image/webp';
}

let s3Client: S3Client | null = null;

function getR2Client(): { client: S3Client; bucket: string; publicBaseUrl: string } {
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
      'Cloudflare R2 media storage is not configured (set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, and R2_PUBLIC_BASE_URL).'
    );
  }

  if (!s3Client) {
    s3Client = new S3Client({
      region: 'auto',
      endpoint: `https://${acc}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: kid,
        secretAccessKey: sec,
      },
    });
  }

  return {
    client: s3Client,
    bucket: bkt,
    publicBaseUrl: pub.replace(/\/$/, ''),
  };
}

export function isR2Configured(): boolean {
  const env = getEnv();
  return Boolean(
    env.R2_ACCOUNT_ID &&
      env.R2_ACCESS_KEY_ID &&
      env.R2_SECRET_ACCESS_KEY &&
      env.R2_BUCKET &&
      env.R2_PUBLIC_BASE_URL
  );
}

/**
 * Validates raw magic bytes for JPEG, PNG, WebP, or AVIF — never trusting client MIME alone.
 */
export function validateImageMagicBytes(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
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
    return true;
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'heic' || brand === 'mif1') {
      return true;
    }
  }
  return false;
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
  if (!validateImageMagicBytes(params.buffer)) {
    throw new AppError(
      400,
      'INVALID_IMAGE_FORMAT',
      'Unsupported image binary. Upload a valid JPEG, PNG, WebP, or AVIF image.'
    );
  }

  const { client, bucket, publicBaseUrl } = getR2Client();

  const maxDetailWidth = params.purpose === 'hero' ? 1920 : params.purpose === 'logo' ? 512 : 1400;
  const maxCardWidth = params.purpose === 'hero' ? 1200 : 640;
  const maxThumbWidth = 240;

  const [detailResult, cardBuffer, thumbBuffer] = await Promise.all([
    sharp(params.buffer)
      .autoOrient()
      .resize({ width: maxDetailWidth, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true }),
    sharp(params.buffer)
      .autoOrient()
      .resize({ width: maxCardWidth, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer(),
    sharp(params.buffer)
      .autoOrient()
      .resize({ width: maxThumbWidth, withoutEnlargement: true })
      .webp({ quality: 74 })
      .toBuffer(),
  ]);

  const datePrefix = new Date().toISOString().slice(0, 7);
  const fileId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const baseKey = `${params.purpose}/${datePrefix}/${fileId}`;

  const detailKey = `${baseKey}.webp`;
  const cardKey = `${baseKey}-card.webp`;
  const thumbKey = `${baseKey}-thumb.webp`;

  const cacheControl = 'public, max-age=31536000, immutable';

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
