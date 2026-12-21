import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import helmet from 'helmet';
import express from 'express';
import { AppModule } from './app.module';
import { ApiError, ErrorFilter, ApiRequest } from './common/http';
import { hash } from './common/crypto';
import { environment } from './config/environment';
import {
  AdminEventsService,
  routeToRealtimeTopics,
} from './infrastructure/realtime/admin-events.service';
import { setupSwagger } from './infrastructure/swagger/setup-swagger';

interface EdgeBucket {
  count: number;
  resetAt: number;
}

export async function createApp() {
  const e = environment();
  const app = await NestFactory.create(AppModule, {
    logger: false,
    bodyParser: false,
  });
  const server = app.getHttpAdapter().getInstance();
  server.disable('x-powered-by');
  if (e.TRUST_PROXY === 'true') server.set('trust proxy', 1);

  const origins = e.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (origins.length)
    app.enableCors({
      origin: origins,
      allowedHeaders: [
        'Authorization',
        'Content-Type',
        'If-None-Match',
        'X-Deletion-Token',
        'X-Timezone',
      ],
      exposedHeaders: [
        'ETag',
        'X-Request-Id',
        'X-RateLimit-Limit',
        'X-RateLimit-Remaining',
        'X-RateLimit-Reset',
        'Retry-After',
      ],
    });

  const edgeBuckets = new Map<string, EdgeBucket>();
  const windowSeconds = 60;
  const maxRequestsPerWindow = e.API_RATE_LIMIT_PER_MINUTE;
  const maxEdgeBuckets = 10_000;

  app.use(
    (req: ApiRequest, res: express.Response, next: express.NextFunction) => {
      req.requestId = randomUUID();
      res.setHeader('x-request-id', req.requestId);
      if (req.method === 'OPTIONS') {
        next();
        return;
      }
      const isPublicCacheable =
        req.method === 'GET' &&
        (req.path.startsWith('/api/v1/references/') ||
          req.path === '/api/v1/faq' ||
          req.path === '/api/v1/legal/terms' ||
          req.path === '/api/v1/legal/privacy');
      if (isPublicCacheable) {
        res.setHeader(
          'Cache-Control',
          'public, max-age=60, stale-while-revalidate=300',
        );
      } else if (!req.path.startsWith('/api/v1/docs/assets/')) {
        res.setHeader('Cache-Control', 'no-store');
      }

      const nowSeconds = Math.floor(Date.now() / 1000);
      if (edgeBuckets.size >= maxEdgeBuckets) {
        for (const [key, b] of edgeBuckets) {
          if (b.resetAt <= nowSeconds) edgeBuckets.delete(key);
        }
        // Hard cap: evict oldest entries if an attack floods unique IPs within a single window.
        while (edgeBuckets.size >= maxEdgeBuckets) {
          const oldestKey = edgeBuckets.keys().next().value;
          if (!oldestKey) break;
          edgeBuckets.delete(oldestKey);
        }
      }
      const clientKey = hash(`ip:${req.ip || 'local'}`);
      let bucket = edgeBuckets.get(clientKey);
      if (!bucket || bucket.resetAt <= nowSeconds) {
        bucket = { count: 0, resetAt: nowSeconds + windowSeconds };
        edgeBuckets.delete(clientKey);
        edgeBuckets.set(clientKey, bucket);
      }
      bucket.count += 1;
      const remaining = Math.max(0, maxRequestsPerWindow - bucket.count);
      res.setHeader('X-RateLimit-Limit', String(maxRequestsPerWindow));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Reset', String(bucket.resetAt));

      if (bucket.count > maxRequestsPerWindow) {
        const retryAfter = Math.max(1, bucket.resetAt - nowSeconds);
        res.setHeader('Retry-After', String(retryAfter));
        next(
          new ApiError('RATE_LIMITED', 429, undefined, null, {
            limit: maxRequestsPerWindow,
            remaining: 0,
            resetAt: bucket.resetAt,
            retryAfterSeconds: retryAfter,
          }),
        );
        return;
      }
      next();
    },
  );
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
        },
      },
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(
    (req: ApiRequest, res: express.Response, next: express.NextFunction) => {
      const topics = routeToRealtimeTopics(
        req.method,
        req.originalUrl || req.url,
      );
      if (topics.length > 0) {
        res.on('finish', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            app.get(AdminEventsService).emit(topics);
          }
        });
      }
      next();
    },
  );
  app.useGlobalFilters(new ErrorFilter());
  app.setGlobalPrefix('api/v1');
  if (e.SWAGGER_ENABLED === 'true') setupSwagger(app);
  app.enableShutdownHooks();
  await app.init();
  app.get(AdminEventsService).attachToHttpServer(app.getHttpServer());
  return app;
}
