# دليل تسليم وتشغيل منصة Motion للعميل (Client Handoff & Operations Runbook)

هذا الدليل يوضّح كل الخطوات التشغيلية والأمنية اللازمة لنقل ملكية منصة **Motion Fitness Platform** وتشغيلها بكامل طاقتها على بيئة الإنتاج.

---

## 1. نظرة عامة على البنية الإنتاجية (Production Architecture)

تعمل المنصة بالكامل على خادم **Hostinger KVM VPS** عبر Docker Compose (`deployment/compose.hostinger.yaml`) مع 6 حاويات معزولة:

| الخدمة     | الوظيفة                                                                    | الرابط / المنفذ الداخلي                                           |
| ---------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `caddy`    | Reverse Proxy + HTTPS تلقائي عبر Let's Encrypt                             | `https://motionkw.tech` · `https://storage.motionkw.tech`         |
| `admin`    | بوابة إدارة المدربين والمحتوى (React + Vite SPA)                           | `https://motionkw.tech/`                                          |
| `api`      | الخادم الرئيسي (NestJS REST API — 172 مساراً)                              | `https://motionkw.tech/api/v1`                                    |
| `ai`       | خدمة الذكاء الاصطناعي الخاصة (Mastra + Gemini، بدون اتصال بقاعدة البيانات) | داخلي: `http://ai:3001`                                           |
| `postgres` | قاعدة البيانات PostgreSQL 17 (شبكة داخلية فقط بدون منفذ عام)               | داخلي: `postgres:5432`                                            |
| `storage`  | تخزين الوسائط المتوافق مع S3 (RustFS) للصور والفيديوهات                    | داخلي `http://storage:9000` · عام `https://storage.motionkw.tech` |

- **توثيق الـ API التفاعلي (Swagger):** `https://motionkw.tech/api/v1/docs` (يُقسّم الواجهات إلى `Customer / Mobile API` و`Admin Portal API`).
- **مجموعة طلبات Bruno:** متاحة داخل مجلد `bruno/` (مفصولة إلى `bruno/reference/Customer/` و`bruno/reference/Admin/`).

---

## 2. قائمة الإعدادات المطلوب استكمالها قبل الإطلاق العام (Client Credentials Checklist)

تُخزّن جميع مفاتيح الإنتاج في ملف `.env.hostinger` داخل مسار المشروع على الخادم (`/opt/motion/.env.hostinger`) ولا تُرفع أبداً إلى Git. راجع القالب [deployment/hostinger.env.example](../deployment/hostinger.env.example).

| التكامل                            | المتغيرات المطلوبة في `.env.hostinger`                                                                                | الملاحظات                                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **البريد الإلكتروني الرسمي (OTP)** | `MAIL_MODE=resend` + `RESEND_API_KEY` + `MAIL_FROM="Motion <noreply@motionkw.tech>"` (أو إعدادات `SMTP_*` ببريد رسمي) | استبدل بريد التجربة الشخصي ببريد رسمي على دومين `motionkw.tech` مع تفعيل سجلات DNS (`SPF` / `DKIM` / `DMARC`). |
| **Apple Sign-In (iOS)**            | `APPLE_CLIENT_IDS` · `APPLE_TEAM_ID` · `APPLE_KEY_ID` · `APPLE_PRIVATE_KEY` · `APPLE_ENCRYPTION_KEY` (64 hex)         | إلزامي لقبول التطبيق على Apple App Store بجانب Google Sign-In.                                                 |
| **Google Sign-In**                 | `GOOGLE_CLIENT_IDS` (معرّفات Web + iOS + Android مفصولة بفاصلة)                                                       | تأكد من نقل مشروع Google Cloud لحساب العميل وإضافة معرّفات الإصدار الإنتاجي.                                   |
| **إشعارات الموبايل (FCM)**         | `FCM_SERVICE_ACCOUNT_BASE64` (أو `FCM_PROJECT_ID` + `FCM_CLIENT_EMAIL` + `FCM_PRIVATE_KEY`)                           | لتفعيل الإشعارات الفورية (Push Notifications) عبر Firebase Cloud Messaging HTTP v1.                            |
| **الذكاء الاصطناعي (Gemini)**      | `GEMINI_API_KEY` · `AI_MODEL=google/gemini-3.5-flash-lite` · `AI_RETENTION_APPROVED=true`                             | اربط مفتاح Google AI Studio بحساب الفوترة الخاص بالعميل.                                                       |
| **مراقبة تجديد Hostinger**         | `HOSTINGER_API_TOKEN` (أو `HOSTINGER_RENEWAL_DATE=YYYY-MM-DD` أو `HOSTINGER_BILLING_DAY`)                             | لإظهار العد التنازلي والتنبيهات في لوحة «صحة النظام».                                                          |
| **إخفاء Swagger بعد التسليم**      | `SWAGGER_ENABLED=false`                                                                                               | يُوصى بإبقائه `true` أثناء ربط الموبايل فقط ثم تحويله إلى `false` قبل الإطلاق العام.                           |

بعد تعديل `.env.hostinger` على الخادم، أعد تطبيق التغييرات بأمر واحد:

```bash
cd /opt/motion
bash deployment/deploy-hostinger.sh
```

---

## 3. نقل الملكية وتدوير الأسرار (Ownership Transfer & Secret Rotation)

1. **نقل المستودع (GitHub Repository):**
   - انقل المستودع إلى منظمة/حساب العميل على GitHub.
   - على الخادم (`/opt/motion`) حدّث عنوان `origin` فقط:
     ```bash
     cd /opt/motion
     git remote set-url origin https://github.com/<CLIENT_ORG>/<REPO_NAME>.git
     ```
     > سكربت النشر `deployment/update-hostinger.sh` يستخدم `origin` تلقائياً (أو المتغير `MOTION_GIT_REMOTE`).
2. **تدوير مفتاح النشر التلقائي (CI/CD SSH Key):**
   - أنشئ مفتاح SSH جديد (Ed25519) لحساب `deploy` وأضف المفتاح العام إلى `/home/deploy/.ssh/authorized_keys` واحذف المفتاح القديم.
   - حدّث أسرار GitHub Actions (`Settings → Secrets and variables → Actions`):
     - `HOSTINGER_HOST`
     - `HOSTINGER_USER`
     - `HOSTINGER_SSH_KEY`
     - `HOSTINGER_SSH_PORT`
     - `HOSTINGER_APP_DIR` (`/opt/motion`)
     - `HOSTINGER_KNOWN_HOSTS`
3. **إنشاء / تدوير حساب مدير النظام (Admin Account):**
   - لتغيير كلمة مرور الأدمن الحالي: من الشريط العلوي داخل بوابة الإدارة اضغط زر **«كلمة المرور»** (أو عبر «نسيت كلمة المرور؟» من شاشة تسجيل الدخول).
   - لترقية حساب بريد جديد خاص بالعميل إلى مدير نظام (`ADMIN`) بعد تسجيله وتأكيد بريده:
     ```bash
     cd /opt/motion
     docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml \
       exec -T api node dist/infrastructure/database/bootstrap-admin.js admin@motionkw.tech
     ```
4. **تدوير أسرار الإنتاج الداخلية (عند الحاجة):**
   - يمكنك توليد قيم عشوائية آمنة (64 حرفاً hex) عبر `openssl rand -hex 32` لمتغيرات `JWT_SECRET` و`AI_SERVICE_TOKEN` و`MAIL_ENCRYPTION_KEY` و`APPLE_ENCRYPTION_KEY`.
   - **تنبيه:** تغيير `POSTGRES_PASSWORD` أو `S3_SECRET_ACCESS_KEY` على قاعدة/تخزين قائمين يتطلب تحديث كلمة المرور داخل PostgreSQL/RustFS أولاً قبل إعادة تشغيل الحاويات.

---

## 4. جاهزية المحتوى قبل فتح التطبيق للجمهور (Content Launch Checklist)

- **فيديوهات التمارين (مهم جداً):** القاعدة تحتوي حالياً على 34 تمريناً منشوراً بدون فيديوهات مرفوعة بعد. افتح **مكتبة الفيديوهات** في لوحة الإدارة لرفع مقاطع `MP4` (حتى 50 MB / 10 دقائق) ثم اربطها بكل تمرين في **مكتبة التمارين**.
- **الوثائق القانونية والأسئلة الشائعة:** راجع نصوص **الشروط والأحكام** و**سياسة الخصوصية** باللغتين العربية والإنجليزية في قسم **الأسئلة الشائعة والوثائق** وانشر النسخ المعتمدة قانونياً من العميل.
- **قواعد المطابقة الذكية:** اختبر سيناريوهات المتدربين عبر **محاكي المطابقة** في قسم **قواعد المطابقة والمحاكي** بعد أي تعديل على البرامج المنشورة.

---

## 5. النسخ الاحتياطي والاستعادة (Backups & Disaster Recovery)

### النسخ الاحتياطي اليومي لقاعدة البيانات (`PostgreSQL`)

- يعمل السكربت [deployment/backup-postgres.sh](../deployment/backup-postgres.sh) يومياً عبر Cron (الساعة `03:00 UTC`) ويحفظ آخر 7 نسخ مضغوطة ومفحوصة داخل `/opt/motion/.local/backups/motion-*.sql.gz`.
- بالإضافة إلى ذلك، يأخذ سكربت النشر [deployment/deploy-hostinger.sh](../deployment/deploy-hostinger.sh) نسخة احتياطية تلقائية قبل تشغيل أي Migration جديد على الإنتاج.

### النسخ الاحتياطي لوسائط التخزين (`RustFS`)

- يتوفر السكربت [deployment/backup-storage.sh](../deployment/backup-storage.sh) لأخذ نسخة مضغوطة من مجلد التخزين (`storage_data`) داخل `/opt/motion/.local/backups/storage-*.tar.gz` مع الاحتفاظ بآخر 7 نسخ.
- يُنصح بتفعيله في Cron على الخادم (مثلاً يومياً الساعة `03:30 UTC`):
  ```bash
  (crontab -l 2>/dev/null; echo "30 3 * * * /bin/bash /opt/motion/deployment/backup-storage.sh >> /opt/motion/.local/storage-backup.log 2>&1") | crontab -
  ```
- **نسخ خارج الخادم (Off-VPS):** يُوصى بمزامنة مجلد `/opt/motion/.local/backups/` دورياً إلى مساحة تخزين خارجية (مثل Cloudflare R2 أو AWS S3 أو Backblaze B2 عبر `rclone`).

### استعادة نسخة قاعدة البيانات (Restore Drill)

```bash
cd /opt/motion
gunzip -c .local/backups/motion-<TIMESTAMP>.sql.gz | \
  docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml \
  exec -T postgres psql -U motion -d motion
```

---

## 6. ملاحظات مهمة لفريق تطبيق الموبايل (Mobile Integration Notes)

1. **التوقيت المحلي (`X-Timezone`):** أرسل هيدر `X-Timezone` بتوقيت IANA للجهاز (مثل `Asia/Kuwait` أو `Africa/Cairo` — بدون صيغة `+03:00`) في جميع طلبات الجدول، التدريبات، النشاط اليومي، التغذية، الداشبورد، التقدم، والمتابعة الدورية، وحدّث `timezone` في `PATCH /me` عند تغيّر المنطقة الزمنية للمستخدم.
2. **تصفير الخطوات اليومية:** خطوات اليوم مخزنة لكل `(user_id, local_date)` وتبدأ من `0` تلقائياً عند منتصف الليل (`nextResetAt` في استجابة `GET /me/activity/daily`). أرسل إجمالي خطوات اليوم فقط في `PUT /me/activity/steps` (وليس عدّاد الجهاز التراكمي منذ التشغيل).
3. **حالة أيام التدريب:** استخدم `displayStatus` لعرض الشارة (`UPCOMING`, `DUE_TODAY`, `IN_PROGRESS`, `COMPLETED`, `EXEMPT`, `MISSED`, `REST_*`) و`canStartWorkout` لتفعيل زر بدء/استئناف التمرين.
4. **تذكيرات شرب الماء:** يحفظ الباك-إند تفضيلات التذكير عبر `GET/PUT /me/water-reminders` (`enabled`, `intervalMinutes`, `startTime`, `endTime`)، بينما **جدولة الإشعارات المحلية (Local Notifications)** بين `startTime` و`endTime` مسؤولية تطبيق الموبايل (iOS/Android).
5. **دورة التغذية والبدائل:** ابدأ بـ `GET /me/nutrition/assignment` ثم `GET /me/nutrition/days/:date`، واستخدم `GET /me/meals/:mealId/alternatives` + `POST /me/meals/:mealId/substitutions` لاستبدال وجبة كاملة، و`GET /me/meal-items/:itemId/alternatives` + `POST /me/meal-items/:itemId/substitutions` لاستبدال عنصر داخل وجبة مع إعادة حساب الجرامات والماكروز تلقائياً.

---

## 7. أوامر الفحص والتشغيل السريع على الخادم

```bash
cd /opt/motion
# حالة الحاويات واستهلاك الموارد
docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml ps
# عرض سجلات الـ API أو الذكاء الاصطناعي
docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml logs --tail=100 api
docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml logs --tail=100 ai
# فحص الجاهزية
curl -fsS https://motionkw.tech/api/v1/health/ready
```
