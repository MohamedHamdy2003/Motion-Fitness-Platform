# Hostinger VPS Deployment

## Production Stack (`deployment/compose.hostinger.yaml`)

- **Reverse Proxy:** Caddy (`motionkw.tech` → Admin SPA + `/api/*` → NestJS API، و`storage.motionkw.tech` → RustFS).
- **Database:** PostgreSQL 17 على شبكة Docker خاصة (`DATABASE_SSL=false`).
- **Object Storage:** RustFS `1.0.7` (داخلي `http://storage:9000`، عام `https://storage.motionkw.tech`، bucket: `motion-media`، `S3_FORCE_PATH_STYLE=true`).
- **Hostinger Renewal Tracking (اختياري):** يمكن ضبط `HOSTINGER_API_TOKEN` (يجلب موعد التجديد تلقائياً من Hostinger Billing API) أو `HOSTINGER_RENEWAL_DATE` (`YYYY-MM-DD`) أو `HOSTINGER_BILLING_DAY` (`1..31`) داخل `.env.hostinger` لإظهار الأيام المتبقية على التجديد في صفحة «صحة النظام».
- **AI Sidecar:** `ai-service` (`http://ai:3001`) معزول تماماً بدون `DATABASE_URL`؛ يعمل عند ضبط `AI_RETENTION_APPROVED=true` و`AI_SERVICE_TOKEN` (32+ حرفاً).
- **Env File on VPS:** `/opt/motion/.env.hostinger` (بناءً على `deployment/hostinger.env.example`، غير متتبع في Git).

## CI/CD Auto-Deploy (`.github/workflows/ci.yml`)

1. أي PR إلى `dev` أو `main` يشغّل فحوصات الـ Backend و`ai-service` و`admin-dashboard`.
2. الدمج إلى `main` (عبر Merge Commit فقط — squash معطّل) يشغّل وظيفة **Deploy Hostinger** بعد نجاح الفحوصات.
3. GitHub Secrets المطلوبة في بيئة `production`:
   - `HOSTINGER_HOST` · `HOSTINGER_USER` (`deploy`) · `HOSTINGER_PROJECT_PATH` (`/opt/motion`) · `HOSTINGER_SSH_KEY` (مفتاح `ed25519` بدون passphrase وبنهاية أسطر LF).
4. خط النشر يستدعي `deployment/update-hostinger.sh` ← `deployment/deploy-hostinger.sh` لبناء الحاويات وتشغيل الـ migrations والـ seeds وتحديث `api`/`admin`/`ai` مع rollback تلقائي عند فشل الجاهزية.

## التشغيل والنسخ الاحتياطي يدوياً على السيرفر

```bash
# نشر آخر commit على main يدوياً
cd /opt/motion && bash deployment/deploy-hostinger.sh

# نسخة احتياطية فورية لقاعدة البيانات (تُحفظ في /opt/motion/.local/backups)
bash /opt/motion/deployment/backup-postgres.sh

# فحص صحة الخدمات
docker ps
curl -fsS https://motionkw.tech/api/v1/health/ready
```

> لا توجد بيئة Staging منفصلة حالياً؛ `bruno/environments/staging.bru` يستخدم `.invalid` كقيمة افتراضية حتى تجهيز بيئة Staging مستقلة.
