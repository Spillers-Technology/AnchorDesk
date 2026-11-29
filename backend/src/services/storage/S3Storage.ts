import { Readable } from 'stream';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { AttachmentStorage } from './AttachmentStorage';
import type { StorageConfig } from '../settingsService';

/**
 * Stores attachment bytes in any S3-compatible object store: AWS S3, MinIO,
 * Cloudflare R2, Backblaze B2. For non-AWS providers set `s3Endpoint` and usually
 * `s3ForcePathStyle=true`. Objects are streamed both in and out so large files
 * don't buffer the whole body in memory on download.
 */
export class S3Storage implements AttachmentStorage {
  readonly backend = 's3' as const;
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(cfg: StorageConfig) {
    if (!cfg.s3Bucket) throw new Error('S3 storage selected but S3_BUCKET is not set');
    this.bucket = cfg.s3Bucket;
    this.client = new S3Client({
      region: cfg.s3Region || 'us-east-1',
      endpoint: cfg.s3Endpoint || undefined,
      forcePathStyle: cfg.s3ForcePathStyle,
      credentials:
        cfg.s3AccessKeyId && cfg.s3SecretAccessKey
          ? { accessKeyId: cfg.s3AccessKeyId, secretAccessKey: cfg.s3SecretAccessKey }
          : undefined, // fall back to ambient/IAM credentials
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  async beginUpload(key: string, contentType: string) {
    const result = await this.client.send(new CreateMultipartUploadCommand({
      Bucket: this.bucket, Key: key, ContentType: contentType,
    }));
    if (!result.UploadId) throw new Error('Object store did not start the upload');
    return result.UploadId;
  }

  async writePart(key: string, uploadId: string, part: number, _offset: number, bytes: Buffer) {
    const result = await this.client.send(new UploadPartCommand({
      Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumber: part, Body: bytes,
    }));
    if (!result.ETag) throw new Error('Object store did not acknowledge the part');
    return result.ETag;
  }

  async finishUpload(key: string, uploadId: string, parts: string[], size: number) {
    try {
      await this.client.send(new CompleteMultipartUploadCommand({
        Bucket: this.bucket, Key: key, UploadId: uploadId,
        MultipartUpload: { Parts: parts.map((ETag, index) => ({ PartNumber: index + 1, ETag })) },
      }));
    } catch (error) {
      // Completing S3 and committing the database are separate operations. A
      // retry may find that S3 already finalized this unique session key.
      if (!(error instanceof Error) || error.name !== 'NoSuchUpload') throw error;
      const obj = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      if (obj.ContentLength !== size) throw error;
    }
  }

  async abortUpload(key: string, uploadId: string) {
    try {
      await this.client.send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId }));
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'NoSuchUpload') throw error;
    }
    // Covers termination between S3 completion and the attachment row commit.
    await this.delete(key);
  }

  async get(key: string): Promise<Readable> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!res.Body) throw new Error(`Object not found: ${key}`);
    return res.Body as Readable;
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
