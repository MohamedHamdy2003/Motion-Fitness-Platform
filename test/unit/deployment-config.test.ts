import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { MediaService } from '../../src/modules/media/media.service';
import { environment } from '../../src/config/environment';
import { databaseOptions } from '../../src/infrastructure/database/database.options';
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { estimateGeminiCostUsd } from '../../src/infrastructure/ai/ai-usage.service';

beforeEach(() => {
  for (const [key, value] of Object.entries({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://fixture:fixture@localhost/fixture_test',
    DATABASE_SSL: 'false',
    DATABASE_CA_CERT_PATH: '',
    JWT_SECRET: 'fixture-signing-key-at-least-32-characters',
    MAIL_MODE: 'disabled',
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'motion-media',
    S3_ENDPOINT: 'http://storage:9000',
    S3_PUBLIC_ENDPOINT: 'https://storage.motionkw.tech',
    S3_FORCE_PATH_STYLE: 'true',
    S3_ACCESS_KEY_ID: 'motionadmin',
    S3_SECRET_ACCESS_KEY: 'fixture-secret-key',
  }))
    vi.stubEnv(key, value);
});

afterEach(() => vi.unstubAllEnvs());

describe('Hostinger deployment configuration', () => {
  it('uses internal storage endpoint for server S3 calls and public HTTPS endpoint for presigned URLs', async () => {
    const service = new MediaService({} as DataSource);
    const internal = service.client();
    const publicClient = service.presignClient();
    try {
      const signed = await getSignedUrl(
        publicClient,
        new GetObjectCommand({ Bucket: 'motion-media', Key: 'avatars/a.webp' }),
        { expiresIn: 300 },
      );
      expect(
        signed.startsWith(
          'https://storage.motionkw.tech/motion-media/avatars/a.webp',
        ),
      ).toBe(true);
      expect((await internal.config.credentials()).accessKeyId).toBe(
        'motionadmin',
      );
      expect(internal.config.forcePathStyle).toBe(true);
    } finally {
      internal.destroy();
      publicClient.destroy();
    }
  });

  it('rejects incomplete S3 storage credentials for RustFS', () => {
    vi.stubEnv('S3_ACCESS_KEY_ID', '');
    vi.stubEnv('S3_SECRET_ACCESS_KEY', '');
    const service = new MediaService({} as DataSource);
    expect(() => service.client()).toThrow(
      expect.objectContaining({ code: 'STORAGE_NOT_CONFIGURED' }),
    );
  });

  it('rejects placeholder AI_SERVICE_TOKEN in production when AI is enabled', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DATABASE_SSL', 'false');
    vi.stubEnv(
      'DATABASE_URL',
      'postgres://motion:strongpass@postgres:5432/motion',
    );
    vi.stubEnv('AI_RETENTION_APPROVED', 'true');
    vi.stubEnv('AI_SERVICE_TOKEN', 'replace-with-at-least-32-random-hex-chars');
    expect(() => environment()).toThrow('Unsafe production configuration');
  });

  it('allows DATABASE_SSL=false in production only for internal Docker/local DB hosts', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DATABASE_SSL', 'false');
    vi.stubEnv(
      'DATABASE_URL',
      'postgres://motion:strongpass@postgres:5432/motion',
    );
    expect(environment().DATABASE_SSL).toBe('false');

    vi.stubEnv(
      'DATABASE_URL',
      'postgres://motion:strongpass@db.external-host.example:5432/motion',
    );
    expect(() => environment()).toThrow('Unsafe production configuration');
  });

  it('preserves verified TLS and custom CA even with conflicting URL SSL options', () => {
    const dir = mkdtempSync(join(tmpdir(), 'motion-ca-'));
    const file = join(dir, 'ca.pem');
    try {
      writeFileSync(file, 'fixture-ca');
      vi.stubEnv('DATABASE_SSL', 'true');
      vi.stubEnv('DATABASE_CA_CERT_PATH', file);
      vi.stubEnv(
        'DATABASE_URL',
        'postgres://fixture:fixture@localhost/fixture_test?sslmode=no-verify',
      );
      const options = databaseOptions() as { url: string; ssl: unknown };
      expect(options.ssl).toEqual({
        rejectUnauthorized: true,
        ca: 'fixture-ca',
      });
      expect(new URL(options.url).searchParams.has('sslmode')).toBe(false);
    } finally {
      unlinkSync(file);
      rmdirSync(dir);
    }
  });

  it('includes all required subscription, RevenueCat, and Swagger keys in hostinger.env.example', () => {
    const parseKeys = (filePath: string) =>
      new Set(
        readFileSync(filePath, 'utf8')
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line && !line.startsWith('#') && line.includes('='))
          .map((line) => line.split('=')[0].trim()),
      );

    const devKeys = parseKeys(join(__dirname, '../../.env.example'));
    const prodKeys = parseKeys(
      join(__dirname, '../../deployment/hostinger.env.example'),
    );
    const missingInHostinger = [...devKeys].filter((k) => !prodKeys.has(k));
    expect(missingInHostinger).toEqual([]);
  });

  it('prices gemini-2.5-flash-lite lower than gemini-2.5-flash accurately', () => {
    const liteCost = estimateGeminiCostUsd(
      'google/gemini-2.5-flash-lite',
      1_000_000,
      1_000_000,
    );
    const flashCost = estimateGeminiCostUsd(
      'google/gemini-2.5-flash',
      1_000_000,
      1_000_000,
    );
    expect(liteCost).toBeCloseTo(0.5, 5);
    expect(flashCost).toBeCloseTo(2.8, 5);
  });
});
