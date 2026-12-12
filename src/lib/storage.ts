import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

export const MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB limit per TZ Section 2

export interface StoredFileMeta {
  key: string;
  name: string;
  size: number;
  mimeType: string;
  url: string;
}

let s3Client: S3Client | null = null;
let bucketChecked = false;

function getS3Config() {
  const endpoint = process.env.S3_ENDPOINT?.trim();
  if (!endpoint) return null;
  return {
    endpoint,
    region: process.env.S3_REGION || 'us-east-1',
    bucket: process.env.S3_BUCKET || 'etec-platonus',
    accessKeyId: process.env.S3_ACCESS_KEY || 'minioadmin',
    secretAccessKey: process.env.S3_SECRET_KEY || 'minioadmin',
  };
}

function getS3Client(): { client: S3Client; bucket: string } | null {
  const cfg = getS3Config();
  if (!cfg) return null;

  if (!s3Client) {
    s3Client = new S3Client({
      endpoint: cfg.endpoint,
      region: cfg.region,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
      forcePathStyle: true,
    });
  }
  return { client: s3Client, bucket: cfg.bucket };
}

async function ensureBucket(client: S3Client, bucket: string) {
  if (bucketChecked) return;
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  }
  bucketChecked = true;
}

function getLocalBaseDir(): string {
  if (process.env.VERCEL && !process.env.LOCAL_STORAGE_DIR) {
    return path.join(os.tmpdir(), 'etec-platonus-uploads');
  }
  const rel = process.env.LOCAL_STORAGE_DIR || '.data/uploads';
  return path.isAbsolute(rel) ? rel : path.join(process.cwd(), rel);
}

export async function uploadFileBuffer(
  folder: 'umk' | 'assignments' | 'submissions' | 'chat' | 'avatars' | 'library',
  originalName: string,
  mimeType: string,
  buffer: Buffer
): Promise<StoredFileMeta> {
  if (buffer.byteLength > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error('FILE_TOO_LARGE_25MB');
  }

  const safeName = originalName.replace(/[^a-zA-Z0-9а-яА-ЯёЁәғқңөұүһіӘҒҚҢӨҰҮҺІ._-]/g, '_');
  const key = `${folder}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeName}`;

  const s3 = getS3Client();
  if (s3) {
    await ensureBucket(s3.client, s3.bucket);
    await s3.client.send(
      new PutObjectCommand({
        Bucket: s3.bucket,
        Key: key,
        Body: buffer,
        ContentType: mimeType || 'application/octet-stream',
      })
    );
  } else {
    const dest = path.join(getLocalBaseDir(), key);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, buffer);
  }

  return {
    key,
    name: originalName,
    size: buffer.byteLength,
    mimeType: mimeType || 'application/octet-stream',
    url: `/api/files/${key}`,
  };
}

export async function readStoredFile(
  key: string
): Promise<{ buffer: Buffer; mimeType?: string } | null> {
  const normalized = key.replace(/\.\./g, '').replace(/^\/+/, '');
  const s3 = getS3Client();
  if (s3) {
    try {
      const res = await s3.client.send(
        new GetObjectCommand({ Bucket: s3.bucket, Key: normalized })
      );
      if (!res.Body) return null;
      const bytes = await res.Body.transformToByteArray();
      return {
        buffer: Buffer.from(bytes),
        mimeType: res.ContentType,
      };
    } catch {
      return null;
    }
  }

  const fullPath = path.join(getLocalBaseDir(), normalized);
  try {
    const buffer = await fs.readFile(fullPath);
    return { buffer };
  } catch {
    return null;
  }
}
