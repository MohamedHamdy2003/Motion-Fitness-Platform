import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { DataSource, EntityManager } from 'typeorm';
import { AuthGuard } from '../../common/auth.guard';
import {
  ApiError,
  ApiRequest,
  empty,
  escapeLike,
  parse,
  uuid,
} from '../../common/http';
import { query } from '../../infrastructure/database/query';
import {
  MAX_LIBRARY_IMAGE_BYTES,
  MAX_LIBRARY_VIDEO_BYTES,
  isOptimizableImageMime,
} from '../media/image-optimizer';
import { MediaMetadataInput, MediaService } from '../media/media.service';
import { ContentGuard } from './content.guard';

const tagCode = z.string().trim().min(1).max(60);

const metadataFields = {
  title: z.string().trim().min(1).max(160).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  muscleGroups: z.array(tagCode).max(20).optional(),
  equipment: z.array(tagCode).max(20).optional(),
  durationSeconds: z.number().positive().max(600).nullable().optional(),
  width: z.number().int().positive().max(8192).nullable().optional(),
  height: z.number().int().positive().max(8192).nullable().optional(),
  thumbnailMediaId: uuid.nullable().optional(),
};

const uploadIntentSchema = z
  .object({
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
    size: z.number().int().min(1).max(MAX_LIBRARY_VIDEO_BYTES),
    ...metadataFields,
  })
  .strict()
  .refine(
    (v) => !isOptimizableImageMime(v.mime) || v.size <= MAX_LIBRARY_IMAGE_BYTES,
    {
      message: 'Image uploads must be 15 MB or smaller',
      path: ['size'],
    },
  );

const finalizeSchema = z.object(metadataFields).strict();

const patchMetadataSchema = z
  .object(metadataFields)
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one metadata field is required',
  });

const listQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).default(0),
    kind: z.enum(['video', 'image']).optional(),
    search: z.string().trim().max(120).optional(),
    muscleGroup: z.string().trim().max(60).optional(),
    equipment: z.string().trim().max(60).optional(),
    includeArchived: z.enum(['true', 'false']).optional(),
    paginated: z.enum(['true', 'false']).optional(),
  })
  .strict();

const USED_BY_EXERCISES_SQL = `COALESCE(
  (
    SELECT json_agg(row_to_json(u))
    FROM (
      SELECT DISTINCT ON (e.id)
        e.id,
        e.slug,
        e.archived,
        COALESCE(er.content->>'title', e.slug) AS title
      FROM exercise_revisions er
      JOIN exercises e ON e.id = er.exercise_id
      WHERE er.media_id = m.id AND e.deleted_at IS NULL AND er.deleted_at IS NULL
      ORDER BY e.id, er.version DESC
    ) u
  ),
  '[]'::json
) AS used_by_exercises`;

const ACTIVE_USAGE_COUNT_SQL = `(
  (SELECT count(*)::int FROM exercise_revisions er JOIN exercises e ON e.id = er.exercise_id WHERE er.media_id = m.id AND er.deleted_at IS NULL AND e.deleted_at IS NULL) +
  (SELECT count(*)::int FROM food_versions fv JOIN foods f ON f.id = fv.food_id WHERE fv.media_id = m.id AND fv.deleted_at IS NULL AND f.deleted_at IS NULL) +
  (SELECT count(*)::int FROM meal_versions mv JOIN meals ml ON ml.id = mv.meal_id WHERE mv.media_id = m.id AND mv.deleted_at IS NULL AND ml.deleted_at IS NULL)
) AS usage_count`;

function normalizeMetadata(input: MediaMetadataInput): MediaMetadataInput {
  const out: MediaMetadataInput = {};
  if (input.title !== undefined) {
    out.title = input.title && input.title.trim() ? input.title.trim() : null;
  }
  if (input.description !== undefined) {
    out.description =
      input.description && input.description.trim()
        ? input.description.trim()
        : null;
  }
  if (input.muscleGroups !== undefined) {
    out.muscleGroups = [
      ...new Set(input.muscleGroups.map((item) => item.trim().toUpperCase())),
    ];
  }
  if (input.equipment !== undefined) {
    out.equipment = [
      ...new Set(input.equipment.map((item) => item.trim().toUpperCase())),
    ];
  }
  if (input.durationSeconds !== undefined) {
    out.durationSeconds =
      input.durationSeconds === null
        ? null
        : Number(input.durationSeconds.toFixed(2));
  }
  if (input.width !== undefined) out.width = input.width;
  if (input.height !== undefined) out.height = input.height;
  if (input.thumbnailMediaId !== undefined) {
    out.thumbnailMediaId = input.thumbnailMediaId;
  }
  return out;
}

@Controller('admin/media')
@UseGuards(AuthGuard, ContentGuard)
export class ContentMediaController {
  constructor(
    @Inject(MediaService) private media: MediaService,
    @Inject(DataSource) private db: DataSource,
  ) {}

  private async ensureValidThumbnail(
    thumbnailId: string | null | undefined,
    selfId?: string,
    manager?: EntityManager,
  ) {
    if (!thumbnailId) return;
    if (selfId && thumbnailId === selfId) {
      throw new ApiError('INVALID_THUMBNAIL', 422);
    }
    const lockSql = manager ? ' FOR SHARE' : '';
    const [thumb] = await query(
      manager ?? this.db,
      `SELECT id FROM media_assets
       WHERE id=$1 AND library_asset AND NOT library_archived
         AND status='READY' AND owner_user_id IS NULL AND mime LIKE 'image/%'${lockSql}`,
      [thumbnailId],
    );
    if (!thumb) throw new ApiError('CONTENT_MEDIA_NOT_READY', 422);
  }

  private async formatAssetRow(row: Record<string, any>) {
    const thumbnailUrl = row.thumbnail_storage_key
      ? await this.media.tryPresignReadyKey(row.thumbnail_storage_key)
      : null;
    const { thumbnail_storage_key, ...rest } = row;
    void thumbnail_storage_key;
    return {
      ...rest,
      duration_seconds:
        rest.duration_seconds == null ? null : Number(rest.duration_seconds),
      usage_count: Number(rest.usage_count ?? 0),
      used_by_exercises: Array.isArray(rest.used_by_exercises)
        ? rest.used_by_exercises
        : [],
      ...(thumbnailUrl ? { thumbnail_url: thumbnailUrl } : {}),
    };
  }

  private async getAssetMetadataRow(id: string) {
    const [row] = await query(
      this.db,
      `SELECT m.id,m.mime,m.size,m.status,m.library_archived,m.created_at,
              m.title,m.description,m.muscle_groups,m.equipment,
              m.duration_seconds,m.width,m.height,m.thumbnail_media_id,
              th.storage_key AS thumbnail_storage_key,
              ${ACTIVE_USAGE_COUNT_SQL},
              ${USED_BY_EXERCISES_SQL}
       FROM media_assets m
       LEFT JOIN media_assets th
         ON th.id=m.thumbnail_media_id AND th.status='READY' AND NOT th.library_archived
       WHERE m.id=$1`,
      [id],
    );
    return this.formatAssetRow(row);
  }

  @Post('upload-intents')
  async intent(@Req() req: ApiRequest, @Body() body: unknown) {
    const b = parse(uploadIntentSchema, body);
    const { mime, size, ...rawMeta } = b;
    const meta = normalizeMetadata(rawMeta);
    return this.db.transaction(async (m) => {
      await this.ensureValidThumbnail(meta.thumbnailMediaId, undefined, m);
      return this.media.intent(req.principal.userId, mime, size, true, meta, m);
    });
  }

  @Post(':id/finalize')
  async finalize(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const rawMeta = parse(finalizeSchema, body ?? {});
    const meta = normalizeMetadata(rawMeta);
    id = parse(uuid, id);
    const alreadyReady = await this.db.transaction(async (m) => {
      await this.ensureValidThumbnail(meta.thumbnailMediaId, id, m);
      const [asset] = await query(
        m,
        `SELECT * FROM media_assets WHERE id=$1 AND library_asset=true AND NOT library_archived FOR UPDATE`,
        [id],
      );
      if (!asset) throw new ApiError('NOT_FOUND', 404);
      if (asset.status === 'READY' && asset.owner_user_id === null) {
        if (Object.keys(meta).length > 0) {
          await this.media.updateMetadata(id, meta, m);
        }
        return true;
      }
      return false;
    });
    if (alreadyReady) {
      return this.getAssetMetadataRow(id);
    }
    const result = await this.media.finalize(
      req.principal.userId,
      id,
      true,
      meta,
    );
    return result;
  }

  @Get()
  async list(@Req() req: ApiRequest, @Query() input: unknown) {
    const q = parse(listQuerySchema, input);
    const params: unknown[] = [req.principal.userId];
    const where: string[] = [
      `m.library_asset`,
      `(m.owner_user_id IS NULL OR m.owner_user_id=$1)`,
    ];
    if (q.includeArchived !== 'true') {
      where.push(`NOT m.library_archived`);
    }
    if (q.kind === 'video') {
      where.push(`m.mime='video/mp4'`);
    } else if (q.kind === 'image') {
      where.push(`m.mime LIKE 'image/%'`);
    }
    if (q.search) {
      params.push(`%${escapeLike(q.search)}%`);
      where.push(
        `(COALESCE(m.title,'') ILIKE $${params.length} ESCAPE '\\' OR COALESCE(m.description,'') ILIKE $${params.length} ESCAPE '\\')`,
      );
    }
    if (q.muscleGroup) {
      params.push(q.muscleGroup.toUpperCase());
      where.push(`$${params.length} = ANY(m.muscle_groups)`);
    }
    if (q.equipment) {
      params.push(q.equipment.toUpperCase());
      where.push(`$${params.length} = ANY(m.equipment)`);
    }
    const whereSql = where.join(' AND ');
    const listParams = [...params, q.limit, q.offset];
    const rowsPromise = query(
      this.db,
      `SELECT m.id,m.mime,m.size,m.status,m.library_archived,m.created_at,
              m.title,m.description,m.muscle_groups,m.equipment,
              m.duration_seconds,m.width,m.height,m.thumbnail_media_id,
              th.storage_key AS thumbnail_storage_key,
              ${ACTIVE_USAGE_COUNT_SQL},
              ${USED_BY_EXERCISES_SQL}
       FROM media_assets m
       LEFT JOIN media_assets th
         ON th.id=m.thumbnail_media_id AND th.status='READY' AND NOT th.library_archived
       WHERE ${whereSql}
       ORDER BY m.created_at DESC,m.id
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    if (q.paginated === 'true') {
      const [rows, countRows] = await Promise.all([
        rowsPromise,
        query(
          this.db,
          `SELECT count(*)::int AS total FROM media_assets m WHERE ${whereSql}`,
          params,
        ),
      ]);
      const items = await Promise.all(
        rows.map((row) => this.formatAssetRow(row)),
      );
      return {
        items,
        total: Number(countRows[0]?.total ?? 0),
        limit: q.limit,
        offset: q.offset,
      };
    }

    const rows = await rowsPromise;
    return Promise.all(rows.map((row) => this.formatAssetRow(row)));
  }

  @Get(':id')
  async get(@Req() req: ApiRequest, @Param('id') id: string) {
    id = parse(uuid, id);
    const [pending] = await query(
      this.db,
      `SELECT m.id,m.mime,m.size,m.status,m.created_at,
              m.title,m.description,m.muscle_groups,m.equipment,
              m.duration_seconds,m.width,m.height,m.thumbnail_media_id,
              th.storage_key AS thumbnail_storage_key,
              0 AS usage_count,
              '[]'::json AS used_by_exercises
       FROM media_assets m
       LEFT JOIN media_assets th
         ON th.id=m.thumbnail_media_id AND th.status='READY' AND NOT th.library_archived
       WHERE m.id=$1 AND m.library_asset AND NOT m.library_archived AND m.owner_user_id=$2`,
      [id, req.principal.userId],
    );
    if (pending) return this.formatAssetRow(pending);
    const asset = await this.media.get(null, id);
    const [usage] = await query(
      this.db,
      `SELECT ${ACTIVE_USAGE_COUNT_SQL},
       ${USED_BY_EXERCISES_SQL}
       FROM media_assets m WHERE m.id=$1`,
      [id],
    );
    return {
      ...asset,
      usage_count: Number(usage?.usage_count ?? 0),
      used_by_exercises: Array.isArray(usage?.used_by_exercises)
        ? usage.used_by_exercises
        : [],
    };
  }

  @Patch(':id')
  async update(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    id = parse(uuid, id);
    const rawMeta = parse(patchMetadataSchema, body);
    const meta = normalizeMetadata(rawMeta);
    await this.db.transaction(async (m) => {
      await this.ensureValidThumbnail(meta.thumbnailMediaId, id, m);
      const [existing] = await query(
        m,
        `SELECT id FROM media_assets
         WHERE id=$1 AND library_asset AND NOT library_archived
           AND (owner_user_id IS NULL OR owner_user_id=$2)
         FOR UPDATE`,
        [id, req.principal.userId],
      );
      if (!existing) throw new ApiError('NOT_FOUND', 404);
      await this.media.updateMetadata(id, meta, m);
    });
    return this.getAssetMetadataRow(id);
  }

  @Delete(':id')
  async archive(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    parse(empty, body);
    id = parse(uuid, id);
    const outcome = await this.db.transaction(async (m) => {
      const [asset] = await query(
        m,
        `SELECT id, status, owner_user_id, upload_key, storage_key, thumbnail_media_id
         FROM media_assets
         WHERE id=$1 AND library_asset AND NOT library_archived
           AND (owner_user_id IS NULL OR (owner_user_id=$2 AND status='PENDING'))
         FOR UPDATE`,
        [id, req.principal.userId],
      );
      if (!asset) throw new ApiError('NOT_FOUND', 404);
      const refs = await query(
        m,
        `SELECT er.id
         FROM exercise_revisions er
         JOIN exercises e ON e.id = er.exercise_id
         WHERE er.media_id=$1 AND er.deleted_at IS NULL AND e.deleted_at IS NULL
         UNION ALL
         SELECT fv.id
         FROM food_versions fv
         JOIN foods f ON f.id = fv.food_id
         WHERE fv.media_id=$1 AND fv.deleted_at IS NULL AND f.deleted_at IS NULL
         UNION ALL
         SELECT mv.id
         FROM meal_versions mv
         JOIN meals ml ON ml.id = mv.meal_id
         WHERE mv.media_id=$1 AND mv.deleted_at IS NULL AND ml.deleted_at IS NULL
         UNION ALL
         SELECT id FROM media_assets WHERE thumbnail_media_id=$1 AND NOT library_archived`,
        [id],
      );
      if (refs.length) throw new ApiError('MEDIA_IN_USE', 409);

      const isPending = asset.status === 'PENDING' && asset.owner_user_id;
      const eraseKeys: string[] = [];
      if (isPending) {
        await query(m, `DELETE FROM media_assets WHERE id=$1`, [id]);
        if (asset.upload_key) eraseKeys.push(String(asset.upload_key));
      } else {
        await query(
          m,
          `UPDATE media_assets SET library_archived=true WHERE id=$1`,
          [id],
        );
        const [physicalRef] = await query(
          m,
          `SELECT EXISTS(
             SELECT 1 FROM exercise_revisions WHERE media_id=$1
             UNION ALL
             SELECT 1 FROM food_versions WHERE media_id=$1
             UNION ALL
             SELECT 1 FROM meal_versions WHERE media_id=$1
           ) AS has_ref`,
          [id],
        );
        if (!physicalRef?.has_ref) {
          if (asset.storage_key) eraseKeys.push(String(asset.storage_key));
          if (asset.upload_key && asset.upload_key !== asset.storage_key) {
            eraseKeys.push(String(asset.upload_key));
          }
        }
      }

      let archivedThumbnailId: string | undefined;
      if (asset.thumbnail_media_id) {
        const thumbRefs = await query(
          m,
          `SELECT id FROM media_assets
           WHERE thumbnail_media_id=$1 AND id<>$2 AND NOT library_archived
           UNION ALL
           SELECT er.id
           FROM exercise_revisions er
           JOIN exercises e ON e.id = er.exercise_id
           WHERE er.media_id=$1 AND er.deleted_at IS NULL AND e.deleted_at IS NULL
           UNION ALL
           SELECT fv.id
           FROM food_versions fv
           JOIN foods f ON f.id = fv.food_id
           WHERE fv.media_id=$1 AND fv.deleted_at IS NULL AND f.deleted_at IS NULL
           UNION ALL
           SELECT mv.id
           FROM meal_versions mv
           JOIN meals ml ON ml.id = mv.meal_id
           WHERE mv.media_id=$1 AND mv.deleted_at IS NULL AND ml.deleted_at IS NULL`,
          [asset.thumbnail_media_id, id],
        );
        if (!thumbRefs.length) {
          const [archivedThumb] = await query(
            m,
            `UPDATE media_assets
             SET library_archived=true
             WHERE id=$1 AND library_asset AND owner_user_id IS NULL AND NOT library_archived
             RETURNING id, storage_key, upload_key`,
            [asset.thumbnail_media_id],
          );
          if (archivedThumb) {
            archivedThumbnailId = archivedThumb.id;
            const [thumbPhys] = await query(
              m,
              `SELECT EXISTS(
                 SELECT 1 FROM exercise_revisions WHERE media_id=$1
                 UNION ALL
                 SELECT 1 FROM food_versions WHERE media_id=$1
                 UNION ALL
                 SELECT 1 FROM meal_versions WHERE media_id=$1
               ) AS has_ref`,
              [archivedThumb.id],
            );
            if (!thumbPhys?.has_ref) {
              if (archivedThumb.storage_key)
                eraseKeys.push(String(archivedThumb.storage_key));
              if (
                archivedThumb.upload_key &&
                archivedThumb.upload_key !== archivedThumb.storage_key
              ) {
                eraseKeys.push(String(archivedThumb.upload_key));
              }
            }
          }
        }
      }
      return {
        response: {
          id,
          archived: true,
          ...(archivedThumbnailId ? { archivedThumbnailId } : {}),
        },
        eraseKeys,
      };
    });

    for (const key of outcome.eraseKeys) {
      await this.media.erase(key).catch(() => undefined);
    }
    return outcome.response;
  }
}
