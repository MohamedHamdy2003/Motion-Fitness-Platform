import { query } from '../../infrastructure/database/query';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  CopyObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { environment } from '../../config/environment';
import { ApiError } from '../../common/http';
import {
  IMMUTABLE_MEDIA_CACHE_CONTROL,
  MAX_AVATAR_IMAGE_BYTES,
  MAX_LIBRARY_IMAGE_BYTES,
  isOptimizableImageMime,
  optimizeUploadedImage,
} from './image-optimizer';

function matchesMagicBytes(mime: string, bytes: Buffer): boolean {
  if (mime === 'video/mp4') {
    return (
      bytes.length >= 16 &&
      bytes.subarray(4, 8).toString() === 'ftyp' &&
      [
        'isom',
        'iso2',
        'iso3',
        'iso4',
        'iso5',
        'iso6',
        'mp41',
        'mp42',
        'mp4v',
        'avc1',
        'hvc1',
        'hev1',
        'av01',
        'dash',
        'M4V ',
        'MSNV',
      ].includes(bytes.subarray(8, 12).toString())
    );
  }
  if (mime === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    );
  }
  if (mime === 'image/jpeg') {
    return (
      bytes.length >= 3 &&
      bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
    );
  }
  return (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString() === 'RIFF' &&
    bytes.subarray(8, 12).toString() === 'WEBP'
  );
}
export interface MediaMetadataInput {
  title?: string | null;
  description?: string | null;
  muscleGroups?: string[];
  equipment?: string[];
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
  thumbnailMediaId?: string | null;
}

@Injectable()
export class MediaService {
  private readonly s3ClientCache = new Map<string, S3Client>();

  constructor(@Inject(DataSource) private db: DataSource) {}
  private buildClient(endpoint: string) {
    const e = environment();
    if (!e.S3_BUCKET || !e.S3_ACCESS_KEY_ID || !e.S3_SECRET_ACCESS_KEY)
      throw new ApiError('STORAGE_NOT_CONFIGURED', 503);

    const cacheKey = `${endpoint}|${e.S3_REGION}|${e.S3_FORCE_PATH_STYLE}|${e.S3_ACCESS_KEY_ID}|${e.S3_SECRET_ACCESS_KEY}`;
    if (e.NODE_ENV !== 'test') {
      const existing = this.s3ClientCache.get(cacheKey);
      if (existing) return existing;
    }

    const client = new S3Client({
      ...(endpoint ? { endpoint } : {}),
      region: e.S3_REGION,
      forcePathStyle: e.S3_FORCE_PATH_STYLE === 'true',
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: e.S3_ACCESS_KEY_ID,
        secretAccessKey: e.S3_SECRET_ACCESS_KEY,
      },
    });

    if (e.NODE_ENV !== 'test') {
      this.s3ClientCache.set(cacheKey, client);
    }
    return client;
  }

  client() {
    return this.buildClient(environment().S3_ENDPOINT);
  }

  presignClient() {
    const e = environment();
    return this.buildClient(e.S3_PUBLIC_ENDPOINT || e.S3_ENDPOINT);
  }

  async intent(
    id: string,
    mime: string,
    size: number,
    library = false,
    metadata?: MediaMetadataInput,
    manager?: EntityManager,
  ) {
    const client = this.presignClient();
    const mediaId = randomUUID();
    const key = `uploads/${library ? 'library' : 'avatars'}/${id}/${mediaId}`;
    const url = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: environment().S3_BUCKET,
        Key: key,
        ContentType: mime,
        ContentLength: size,
      }),
      { expiresIn: 300 },
    );
    await query(
      manager ?? this.db,
      `INSERT INTO media_assets(
         id,owner_user_id,storage_key,upload_key,mime,size,status,library_asset,
         title,description,muscle_groups,equipment,duration_seconds,width,height,thumbnail_media_id
       ) VALUES($1,$2,$3,$3,$4,$5,'PENDING',$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        mediaId,
        id,
        key,
        mime,
        size,
        library,
        metadata?.title ?? null,
        metadata?.description ?? null,
        metadata?.muscleGroups ?? [],
        metadata?.equipment ?? [],
        metadata?.durationSeconds ?? null,
        metadata?.width ?? null,
        metadata?.height ?? null,
        metadata?.thumbnailMediaId ?? null,
      ],
    );
    return {
      id: mediaId,
      uploadUrl: url,
      method: 'PUT',
      headers: { 'Content-Type': mime, 'Content-Length': String(size) },
      expiresIn: 300,
    };
  }

  async updateMetadata(
    id: string,
    metadata: MediaMetadataInput,
    db: DataSource | EntityManager = this.db,
  ) {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const push = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`${col}=$${params.length}`);
    };
    if (metadata.title !== undefined) push('title', metadata.title);
    if (metadata.description !== undefined)
      push('description', metadata.description);
    if (metadata.muscleGroups !== undefined)
      push('muscle_groups', metadata.muscleGroups);
    if (metadata.equipment !== undefined) push('equipment', metadata.equipment);
    if (metadata.durationSeconds !== undefined)
      push('duration_seconds', metadata.durationSeconds);
    if (metadata.width !== undefined) push('width', metadata.width);
    if (metadata.height !== undefined) push('height', metadata.height);
    if (metadata.thumbnailMediaId !== undefined)
      push('thumbnail_media_id', metadata.thumbnailMediaId);
    if (!sets.length) return;
    await query(
      db,
      `UPDATE media_assets SET ${sets.join(',')} WHERE id=$1 AND NOT library_archived`,
      params,
    );
  }

  async finalize(
    userId: string,
    id: string,
    library = false,
    metadata?: MediaMetadataInput,
  ) {
    const client = this.client();
    const [media] = await query(
      this.db,
      `SELECT * FROM media_assets WHERE id=$1 AND (owner_user_id=$2 OR ($3 AND owner_user_id IS NULL AND status='READY')) AND library_asset=$3 AND NOT library_archived`,
      [id, userId, library],
    );
    if (!media) throw new ApiError('NOT_FOUND', 404);
    if (media.status === 'READY') {
      if (metadata && Object.keys(metadata).length > 0) {
        await this.updateMetadata(id, metadata);
      }
      return { id, status: 'READY', mime: media.mime, size: media.size };
    }
    let result;
    try {
      result = await client.send(
        new HeadObjectCommand({
          Bucket: environment().S3_BUCKET,
          Key: media.upload_key,
        }),
      );
    } catch {
      throw new ApiError('UPLOAD_NOT_FOUND', 422);
    }
    if (
      result.ContentLength !== media.size ||
      result.ContentType !== media.mime
    ) {
      await client.send(
        new DeleteObjectCommand({
          Bucket: environment().S3_BUCKET,
          Key: media.upload_key,
        }),
      );
      throw new ApiError('UPLOAD_METADATA_MISMATCH', 422);
    }
    if (!result.ETag) throw new ApiError('STORAGE_INVALID_RESPONSE', 502);

    const finalKey = `${library ? 'library' : 'avatars'}/${userId}/${id}/${randomUUID()}`;
    let finalMime: string = media.mime;
    let finalSize: number = media.size;
    let optimizedMeta:
      { originalSize: number; width: number; height: number } | undefined;

    if (isOptimizableImageMime(media.mime)) {
      const maxImageBytes = library
        ? MAX_LIBRARY_IMAGE_BYTES
        : MAX_AVATAR_IMAGE_BYTES;
      if (media.size > maxImageBytes) {
        await this.erase(media.upload_key).catch(() => undefined);
        throw new ApiError('UPLOAD_TOO_LARGE', 422);
      }

      const uploaded = await client.send(
        new GetObjectCommand({
          Bucket: environment().S3_BUCKET,
          Key: media.upload_key,
          IfMatch: result.ETag,
        }),
      );
      const rawBytes = Buffer.from(await uploaded.Body!.transformToByteArray());
      if (!matchesMagicBytes(media.mime, rawBytes)) {
        await this.erase(media.upload_key).catch(() => undefined);
        throw new ApiError('UPLOAD_CONTENT_TYPE_MISMATCH', 422);
      }

      let optimized;
      try {
        optimized = await optimizeUploadedImage(
          rawBytes,
          media.mime,
          library ? 'library' : 'avatar',
        );
      } catch (error) {
        await this.erase(media.upload_key).catch(() => undefined);
        throw error;
      }
      finalMime = optimized.mime;
      finalSize = optimized.size;
      optimizedMeta = {
        originalSize: optimized.originalSize,
        width: optimized.width,
        height: optimized.height,
      };

      await client.send(
        new PutObjectCommand({
          Bucket: environment().S3_BUCKET,
          Key: finalKey,
          Body: optimized.buffer,
          ContentType: finalMime,
          ContentLength: finalSize,
          CacheControl: IMMUTABLE_MEDIA_CACHE_CONTROL,
        }),
      );
    } else {
      const prefix = await client.send(
        new GetObjectCommand({
          Bucket: environment().S3_BUCKET,
          Key: media.upload_key,
          Range: 'bytes=0-15',
          IfMatch: result.ETag,
        }),
      );
      const bytes = Buffer.from(await prefix.Body!.transformToByteArray());
      if (!matchesMagicBytes(media.mime, bytes)) {
        await this.erase(media.upload_key).catch(() => undefined);
        throw new ApiError('UPLOAD_CONTENT_TYPE_MISMATCH', 422);
      }

      await client.send(
        new CopyObjectCommand({
          Bucket: environment().S3_BUCKET,
          Key: finalKey,
          CopySource: encodeURIComponent(
            environment().S3_BUCKET + '/' + media.upload_key,
          ),
          CopySourceIfMatch: result.ETag,
          MetadataDirective: 'REPLACE',
          ContentType: media.mime,
          CacheControl: IMMUTABLE_MEDIA_CACHE_CONTROL,
        }),
      );
    }

    const [updated] = await query(
      this.db,
      `UPDATE media_assets
       SET status='READY',storage_key=$3,mime=$4,size=$5,
           width=COALESCE($6,width),height=COALESCE($7,height),
           owner_user_id=CASE WHEN library_asset THEN NULL ELSE owner_user_id END
       WHERE id=$1 AND owner_user_id=$2 AND status='PENDING' AND NOT library_archived
         AND EXISTS(SELECT 1 FROM users WHERE id=$2 AND status='ACTIVE')
       RETURNING id`,
      [
        id,
        userId,
        finalKey,
        finalMime,
        finalSize,
        optimizedMeta?.width ?? null,
        optimizedMeta?.height ?? null,
      ],
    );
    if (!updated) {
      await this.erase(finalKey).catch(() => undefined);
      const [current] = await query(
        this.db,
        `SELECT a.id,a.mime,a.size,a.status,a.library_archived FROM media_assets a WHERE a.id=$1 AND (a.owner_user_id=$2 OR (a.library_asset AND a.owner_user_id IS NULL))`,
        [id, userId],
      );
      if (!current || current.library_archived)
        throw new ApiError('NOT_FOUND', 404);
      if (current.status !== 'READY')
        throw new ApiError('ACCOUNT_UNAVAILABLE', 403);
      return {
        id,
        status: 'READY',
        mime: current.mime,
        size: current.size,
      };
    }
    if (metadata && Object.keys(metadata).length > 0) {
      const safeMeta = optimizedMeta
        ? (({ width: _w, height: _h, ...rest }) => {
            void _w;
            void _h;
            return rest;
          })(metadata)
        : metadata;
      if (Object.keys(safeMeta).length > 0) {
        await this.updateMetadata(id, safeMeta);
      }
    }
    await this.erase(media.upload_key).catch(() => undefined);
    const [fresh] = await query(
      this.db,
      `SELECT m.title,m.description,m.muscle_groups,m.equipment,
              m.duration_seconds,m.width,m.height,m.thumbnail_media_id,
              th.storage_key AS thumbnail_storage_key
       FROM media_assets m
       LEFT JOIN media_assets th
         ON th.id=m.thumbnail_media_id AND th.status='READY' AND th.library_asset AND NOT th.library_archived
       WHERE m.id=$1`,
      [id],
    );
    const thumbnailUrl = fresh?.thumbnail_storage_key
      ? await this.tryPresignReadyKey(fresh.thumbnail_storage_key)
      : null;
    return {
      id,
      status: 'READY',
      mime: finalMime,
      size: finalSize,
      ...(library && fresh
        ? {
            title: fresh.title,
            description: fresh.description,
            muscle_groups: fresh.muscle_groups ?? [],
            equipment: fresh.equipment ?? [],
            duration_seconds:
              fresh.duration_seconds == null
                ? null
                : Number(fresh.duration_seconds),
            width: fresh.width,
            height: fresh.height,
            thumbnail_media_id: fresh.thumbnail_media_id,
            ...(thumbnailUrl ? { thumbnail_url: thumbnailUrl } : {}),
          }
        : {}),
      ...(optimizedMeta ?? {}),
    };
  }
  async get(userId: string | null, id: string) {
    const [m] = await query(
      this.db,
      `SELECT m.id,m.mime,m.size,m.status,m.storage_key,m.created_at,
              m.title,m.description,m.muscle_groups,m.equipment,
              m.duration_seconds,m.width,m.height,m.thumbnail_media_id,
              th.storage_key AS thumbnail_storage_key
       FROM media_assets m
       LEFT JOIN media_assets th
         ON th.id=m.thumbnail_media_id AND th.status='READY' AND th.library_asset AND NOT th.library_archived
       WHERE m.id=$1 AND m.owner_user_id IS NOT DISTINCT FROM $2::uuid
         AND NOT m.library_archived AND m.library_asset=($2::uuid IS NULL)`,
      [id, userId],
    );
    if (!m) throw new ApiError('NOT_FOUND', 404);
    const { storage_key, thumbnail_storage_key, ...rest } = m;
    const base =
      userId === null
        ? {
            ...rest,
            duration_seconds:
              rest.duration_seconds == null
                ? null
                : Number(rest.duration_seconds),
          }
        : {
            id: rest.id,
            mime: rest.mime,
            size: rest.size,
            status: rest.status,
          };
    const thumbnailUrl =
      userId === null && thumbnail_storage_key
        ? await this.tryPresignReadyKey(thumbnail_storage_key)
        : null;
    return {
      ...base,
      ...(thumbnailUrl ? { thumbnailUrl, thumbnail_url: thumbnailUrl } : {}),
      ...(m.status === 'READY'
        ? {
            downloadUrl: await getSignedUrl(
              this.presignClient(),
              new GetObjectCommand({
                Bucket: environment().S3_BUCKET,
                Key: storage_key,
              }),
              { expiresIn: 300 },
            ),
            expiresIn: 300,
          }
        : {}),
    };
  }
  async tryPresignReadyKey(storageKey: string): Promise<string | null> {
    try {
      const signed = await this.presignReadyKey(storageKey);
      return signed.downloadUrl;
    } catch {
      return null;
    }
  }
  async presignReadyKey(storageKey: string): Promise<{
    downloadUrl: string;
    expiresIn: number;
  }> {
    return {
      downloadUrl: await getSignedUrl(
        this.presignClient(),
        new GetObjectCommand({
          Bucket: environment().S3_BUCKET,
          Key: storageKey,
        }),
        { expiresIn: 300 },
      ),
      expiresIn: 300,
    };
  }
  async erase(key: string) {
    await this.client().send(
      new DeleteObjectCommand({ Bucket: environment().S3_BUCKET, Key: key }),
    );
  }
}
