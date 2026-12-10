# Motion Fitness Platform

منصة لياقة متكاملة: NestJS API، وبوابة إدارة (`admin-dashboard`)، وخدمة ذكاء اصطناعي خاصة (`ai-service` / Mastra + Gemini)، وPostgreSQL 17، وتخزين وسائط متوافق مع S3 (`RustFS`)، مع HTTPS تلقائي عبر Caddy على Hostinger VPS.

- **الإنتاج (Admin + API):** `https://motionkw.tech` · `https://motionkw.tech/api/v1`
- **توثيق Swagger التفاعلي:** `https://motionkw.tech/api/v1/docs`
- **تخزين الوسائط (RustFS S3):** `https://storage.motionkw.tech`

## التشغيل المحلي

المتطلبات: Node.js 24 وnpm وDocker Desktop.

```powershell
npm ci
node scripts/setup-local.cjs
docker compose up -d --wait postgres
npm run migration:run
npm run seed:lookups
npm run seed:content
npm run seed:exercises
npm run seed:programs
npm run dev
```

- الـ API المحلي: `http://localhost:3100/api/v1` (Swagger: `/api/v1/docs`).
- ترقية حساب مسجّل محلياً لصلاحية `ADMIN`: `npm run dev:grant-admin -- user@example.com` (أو في الإنتاج داخل حاوية الـ API: `node dist/infrastructure/database/bootstrap-admin.js user@example.com`).
- الإعداد المحلي يضع `MAIL_MODE=capture`؛ لقراءة آخر كود OTP: `npx tsx scripts/read-mail.ts user@example.com`.

## الفحوصات والاختبارات

```powershell
npm run format:check
npm run lint
npm run typecheck
npm run bruno:check
npm test
npm run build
npm run test:integration    # يتطلب قاعدة postgres تنتهي بـ _test
npm run bruno               # يتطلب تشغيل الـ API محلياً
npm --prefix admin-dashboard run build
npm --prefix ai-service run typecheck && npm --prefix ai-service test && npm --prefix ai-service run build
```

## الهيكل

```text
src/                NestJS API (Auth, Profile, Activity, Workouts, Nutrition, Matching, Fitting, Notifications/FCM, Media, Admin)
admin-dashboard/    React + Vite Admin Portal SPA
ai-service/         Private Mastra AI sidecar (Gemini — بلا اتصال بقاعدة البيانات)
bruno/              مجموعة طلبات Bruno (172 مساراً مقسّمة إلى Customer وAdmin + smoke tests)
deployment/         Hostinger Docker Compose, Caddyfile, deploy & backup scripts
docs/               الأدلة المختصرة فقط
test/               اختبارات الوحدة والتكامل
```

> **ملاحظة بيانات التغذية:** عناصر الطعام المرجعية الأولية مستوردة من **USDA FoodData Central (SR Legacy, CC0)** وتُنشأ كمسودات (`DRAFT`) للمراجعة.

## الوثائق

- [دليل تسليم وتشغيل المشروع للعميل (Client Handoff)](docs/CLIENT_HANDOFF.md)
- [دليل النشر على Hostinger](docs/DEPLOYMENT.md)
- [مخطط قاعدة البيانات ERD (DBML)](docs/DATABASE_ERD.dbml) · [مرجع العلاقات (SQL)](docs/DATABASE_RELATIONSHIPS.sql)
- [خريطة Customer Endpoints مقابل Figma](docs/FIGMA_CUSTOMER_ENDPOINTS_MAP.md)
- [حالات مطابقة البرنامج (Matching Statuses)](docs/MATCHING_STATUSES.md)
- [تشغيل الموبايل محلياً](docs/MOBILE_LOCAL_SETUP_AR.md)
- [إعداد OTP وGoogle / Apple OAuth](docs/OTP_OAUTH_SETUP_AR.md)
- [مسار تسجيل الدخول وربط Google](docs/AUTH_SOCIAL_FLOWS_AR.md)
- [حدود التكامل مع الخدمات الخارجية](docs/PROVIDER_INTEGRATION.md)
