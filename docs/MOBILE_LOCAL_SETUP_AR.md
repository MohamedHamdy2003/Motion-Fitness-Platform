# تشغيل Motion محلياً لفريق الموبايل

المتطلبات: Node.js 24، Git، Docker Desktop (Linux containers)، وBruno Desktop.

```powershell
git clone https://github.com/MohamedHamdy2003/Motion-Fitness-Platform.git
cd Motion-Fitness-Platform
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

- افحص الجاهزية: `http://localhost:3100/api/v1/health/ready` وSwagger: `http://localhost:3100/api/v1/docs`.
- **Android Emulator:** `http://10.0.2.2:3100/api/v1` · **موبايل على نفس الشبكة:** `http://<COMPUTER_IP>:3100/api/v1` (اعرف الـ IP بـ `ipconfig`).
- **الإنتاج المباشر (للاختبار السريع بدون تشغيل محلي):** `https://motionkw.tech/api/v1`.

## أوامر مساعدة

```powershell
# قراءة آخر كود OTP مُلتقط محلياً (MAIL_MODE=capture)
npx tsx scripts/read-mail.ts athlete@example.test

# منح حساب محلي صلاحية ADMIN
npm run dev:grant-admin -- athlete@example.test

# تشغيل Bruno smoke tests ضد السيرفر المحلي
npm run bruno
```

- افتح مجلد `bruno/` في Bruno Desktop واختر بيئة `local` أو `production`.
- لتجربة Google OAuth راجع [OTP_OAUTH_SETUP_AR.md](OTP_OAUTH_SETUP_AR.md) و[AUTH_SOCIAL_FLOWS_AR.md](AUTH_SOCIAL_FLOWS_AR.md).
