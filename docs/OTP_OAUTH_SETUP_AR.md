# إعداد OTP وGoogle / Apple OAuth

## 1. البريد وOTP

- التسجيل وإعادة الإرسال يولّدان كوداً من **6 أرقام** صالحاً **10 دقائق** (حد 5 محاولات، انتظار دقيقة لإعادة الإرسال، 6 طلبات / 15 دقيقة).
- `POST /auth/register` لا يرجّع توكنات؛ أكّد البريد عبر `POST /auth/verify-email` (`email`, `code` كنص)، ثم `POST /auth/login`. الحساب غير المؤكد يُرفض بـ `403 EMAIL_NOT_VERIFIED`.
- استعادة كلمة المرور: `POST /auth/forgot-password` ← `POST /auth/verify-reset-code` (يرجّع `resetToken` صالحاً 5 دقائق لمرة واحدة) ← `POST /auth/reset-password` (`token`, `newPassword`, `confirmPassword`).
- `MAIL_MODE=capture` للتطوير والاختبار فقط؛ `smtp` أو `resend` للإرسال الحقيقي.

## 2. Google Sign-In (Android / iOS)

راجع مسار الـ challenges والربط بالتفصيل في [AUTH_SOCIAL_FLOWS_AR.md](AUTH_SOCIAL_FLOWS_AR.md).

1. جهّز Android OAuth Client (باسم الـ package وبصمة SHA-1 للـ debug/release) وWeb OAuth Client في نفس المشروع (`serverClientId` في Credential Manager).
2. ضع Client IDs مفصولة بفواصل في `GOOGLE_CLIENT_IDS` (لا يلزم client secret).
3. التطبيق يطلب `POST /auth/challenges` (`provider: "GOOGLE"`, `purpose: "SIGN_IN"`), يمرر `nonce` كما هو لـ Google، ثم يرسل `idToken` و`challengeId` إلى `POST /auth/google`.

## 3. Apple Sign-In (iOS)

1. فعّل Sign in with Apple للـ App ID وأنشئ مفتاح `.p8` مع `Team ID` و`Key ID`.
2. اضبط في `.env.hostinger` فقط (لا ترفع `.p8`): `APPLE_CLIENT_IDS` (Bundle ID)، `APPLE_TEAM_ID`، `APPLE_KEY_ID`، `APPLE_PRIVATE_KEY`، و`APPLE_ENCRYPTION_KEY` (64 حرف hex لتشفير refresh token).
3. التطبيق يطلب challenge لـ `APPLE`، يمرر `nonce` المطابق، ثم يرسل `idToken` و`authorizationCode` و`challengeId` إلى `POST /auth/apple`.

## عنوان الـ API

- الإنتاج: `https://motionkw.tech/api/v1` (Swagger: `https://motionkw.tech/api/v1/docs`).
- محلياً: راجع [MOBILE_LOCAL_SETUP_AR.md](MOBILE_LOCAL_SETUP_AR.md).
