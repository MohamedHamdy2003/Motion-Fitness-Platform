export interface SeededFaqEntry {
  id: string;
  category: string;
  questionAr: string;
  answerAr: string;
  questionEn: string;
  answerEn: string;
  displayOrder: number;
}

export interface SeededLegalDocument {
  id: string;
  type: 'TERMS' | 'PRIVACY';
  version: string;
  locale: 'en' | 'ar';
  title: string;
  content: string;
}

export const SEEDED_FAQ_ENTRIES: SeededFaqEntry[] = [
  {
    id: '81000000-0000-4000-8000-000000000001',
    category: 'PROGRAMS',
    questionAr: 'كيف يتم اختيار برنامجي التدريبي والغذائي؟',
    answerAr:
      'يحلل تطبيق Motion هدفك الأساسي، ومستوى لياقتك، وأيام تمرينك الأسبوعية في الجيم، وقياسات جسمك (الطول والوزن والوزن المستهدف) لمطابقتها تلقائياً مع أنسب برنامج تدريبي وغذائي منشور متعدّد الأسابيع (4 إلى 8 أسابيع أو أكثر) باستخدام قواعد مطابقة معتمدة ومدعومة بالذكاء الاصطناعي.',
    questionEn: 'How is my training and nutrition program selected?',
    answerEn:
      'Motion evaluates your primary goal, fitness level, weekly gym training availability, and body metrics (height, current weight, and target weight) against published programs using an AI-assisted matching ruleset to assign the best-fitting multi-week (4 to 8+ week) training and nutrition program.',
    displayOrder: 1,
  },
  {
    id: '81000000-0000-4000-8000-000000000002',
    category: 'WORKOUTS',
    questionAr: 'كيف يتعامل التطبيق مع الإصابات المسجلة أثناء التمرين؟',
    answerAr:
      'قبل كل يوم تدريبي مستحق، يفحص النظام تمارين اليوم مقابل إصاباتك النشطة ويحجب تلقائياً أي تمرين قد يضغط على منطقة الإصابة. هذا الفحص إرشادي ولا يغني عن استشارة الطبيب أو أخصائي العلاج الطبيعي، ويجب التوقف فوراً عند الشعور بأي ألم.',
    questionEn: 'How does Motion handle my reported injuries during workouts?',
    answerEn:
      'Before each due training day, Motion checks scheduled exercises against your active injuries and automatically blocks movements that may stress injured body areas. This safety screening is guidance only and does not replace advice from a physician or physical therapist; stop immediately if you feel pain.',
    displayOrder: 2,
  },
  {
    id: '81000000-0000-4000-8000-000000000003',
    category: 'NUTRITION',
    questionAr: 'كيف تحافظ بدائل الوجبات والأطعمة على السعرات والماكروز؟',
    answerAr:
      'يعتمد Motion على نظام مجموعات التبادل الغذائي؛ عند استبدال أي طعام أو وجبة ببديل من نفس القسم، يعيد التطبيق حساب الحصة بالجرامات تلقائياً للحفاظ على السعرات الحرارية والبروتين والكربوهيدرات والدهون المستهدفة في يومك.',
    questionEn:
      'How do meal and food swaps keep my calories and macros balanced?',
    answerEn:
      'Motion uses food exchange groups so whenever you swap an individual food or an entire meal within the same section, portion grams are recalculated automatically to preserve your daily calorie, protein, carbohydrate, and fat targets.',
    displayOrder: 3,
  },
  {
    id: '81000000-0000-4000-8000-000000000005',
    category: 'NUTRITION',
    questionAr: 'كيف يحميني التطبيق من مسببات الحساسية والأطعمة غير المفضلة؟',
    answerAr:
      'تتم مطابقة مسببات الحساسية المسجلة في ملفك الشخصي بشكل حتمي ومباشر مع مكونات كل طعام لإظهار تحذير واضح واستبعاد الأطعمة المتعارضة أو غير المفضلة تلقائياً من قائمة البدائل. ومع ذلك، تبقى مسؤولاً عن مراجعة ملصقات ومكونات الطعام الفعلية قبل تناوله.',
    questionEn: 'How does Motion handle food allergies and disliked foods?',
    answerEn:
      'Your saved allergens are matched deterministically against every food’s ingredients to flag conflicts and automatically exclude allergens and disliked items from swap alternatives. You should still always inspect real product labels and ingredients before eating.',
    displayOrder: 4,
  },
  {
    id: '81000000-0000-4000-8000-000000000004',
    category: 'PROGRESS',
    questionAr: 'كل كم يوم يُفضّل إتمام المتابعة الدورية (Check-in)؟',
    answerAr:
      'تُجدول المتابعة الدورية كل 3 أيام لتسجيل وزنك الحالي، ومستوى صعوبة التمرين، ومدى التزامك بالتغذية، مع إنشاء ملخص تلقائي لمستوى تقدمك وتحديث سجل الوزن لديك.',
    questionEn: 'How often should I complete a progress check-in?',
    answerEn:
      'Progress check-ins are scheduled every 3 days to log your current weight, workout difficulty, and nutrition adherence, updating your weight history and generating an automated consistency summary.',
    displayOrder: 5,
  },
  {
    id: '81000000-0000-4000-8000-000000000006',
    category: 'ACCOUNT',
    questionAr: 'كيف يمكنني حذف حسابي وجميع بياناتي الشخصية؟',
    answerAr:
      'يمكنك طلب حذف حسابك مباشرةً من داخل التطبيق عبر الإعدادات ← حذف الحساب بعد تأكيد هويتك. يتم إبطال جميع الجلسات فوراً وتنفيذ عملية حذف نهائية لبيانات ملفك الشخصي وإصاباتك وتمارينك وتغذيتك وصورتك الشخصية. يُرجى ملاحظة أن حذف حساب Motion لا يلغي تلقائياً أي اشتراكات مدفوعة عبر App Store أو Google Play ويجب إلغاؤها من إعدادات المتجر.',
    questionEn: 'How do I delete my account and personal data?',
    answerEn:
      'You can delete your account directly inside the Motion app under Settings → Delete Account after verifying your identity. Active sessions are revoked immediately and an automated deletion workflow permanently removes your profile, health, injury, workout, nutrition, avatar, and push token data. Please note that deleting your Motion account does not cancel App Store or Google Play subscriptions, which must be managed in your store settings.',
    displayOrder: 6,
  },
  {
    id: '81000000-0000-4000-8000-000000000007',
    category: 'ACCOUNT',
    questionAr: 'كيف يتم حماية بياناتي الصحية والشخصية؟',
    answerAr:
      'تُشفّر جميع الاتصالات عبر HTTPS/TLS، وتُحفظ كلمات المرور بتشفير Argon2، وتُخزّن الصور في مساحة خاصة محمية الصلاحيات. لا نقوم أبداً ببيع بياناتك الشخصية أو الصحية أو مشاركتها مع شبكات الإعلانات الخارجية.',
    questionEn: 'How is my personal and health data protected?',
    answerEn:
      'All data in transit is encrypted with HTTPS/TLS, passwords are protected using Argon2 hashing, and profile images are stored in private access-controlled object storage. We never sell your personal or health data and never share it with third-party advertising networks or data brokers.',
    displayOrder: 7,
  },
  {
    id: '81000000-0000-4000-8000-000000000008',
    category: 'GENERAL',
    questionAr:
      'هل يُعد تطبيق Motion بديلاً عن الاستشارة الطبية أو أخصائي التغذية؟',
    answerAr:
      'لا. يقدم تطبيق Motion إرشادات عامة للياقة البدنية والتدريب في الجيم والتغذية لأغراض تعليمية وتنظيمية فقط، وليس خدمة طبية أو تشخيصية أو علاجية. يُرجى استشارة طبيب مختص قبل بدء أي برنامج تدريبي أو غذائي، خاصةً في حال وجود إصابات أو حالات صحية أو حمل.',
    questionEn: 'Is Motion a substitute for medical or clinical advice?',
    answerEn:
      'No. Motion provides general gym fitness and nutrition guidance for informational and educational purposes only. It is not a medical device, medical service, physician, physical therapist, or clinical dietitian, and does not diagnose, treat, cure, or prevent any medical condition. Always consult a qualified healthcare professional before starting any training or nutrition plan.',
    displayOrder: 8,
  },
];

const TERMS_EN = `Motion Terms & Conditions
Effective Date: December 2026 | Version 1.0.0

Welcome to Motion ("Motion", "we", "our", or "us"). These Terms & Conditions ("Terms") govern your access to and use of the Motion mobile applications, websites (including https://motionkw.tech), and related fitness and nutrition services (collectively, the "Service"). By creating an account or using the Service, you agree to be bound by these Terms and our Privacy Policy.

1. Eligibility & Age Requirement
You must be strictly older than 18 years of age (at least 18 years and 1 day old) and legally capable of entering into a binding agreement to register for or use Motion. By using the Service, you confirm that you meet this age requirement and that all registration and profile information you provide is accurate, current, and complete.

2. Important Health, Fitness & Medical Disclaimer
Motion provides general gym workout programs, nutrition planning tools, hydration and step tracking, and progress check-ins strictly for informational, educational, and self-management purposes.
• Motion is NOT a medical device, healthcare provider, physician, physical therapist, or licensed clinical dietitian.
• Nothing in the Service constitutes medical advice, diagnosis, treatment, cure, or prevention of any disease, injury, or medical condition.
• You should consult a qualified physician or healthcare professional before beginning any exercise or nutrition program, especially if you have any pre-existing medical condition, cardiovascular risk, musculoskeletal injury, metabolic disorder, eating disorder, or if you are pregnant or nursing.
• Stop exercising immediately and seek medical attention if you experience pain, dizziness, lightheadedness, chest discomfort, or shortness of breath.
• Participation in physical exercise carries inherent risks, and you assume full responsibility for your training decisions and execution.

3. AI-Assisted Features & Food Allergen Safety
Motion uses automated rules and artificial intelligence (including Google Gemini) to assist with rewriting injury notes for clarity, matching you to a suitable multi-week gym program, and screening daily exercises against reported injuries. Motion also uses deterministic ingredient-based matching to warn about reported food allergens and disliked foods.
• Safety screening and allergen flags rely strictly on the accuracy and completeness of the information you enter and on ingredient records in our catalog.
• You remain solely responsible for verifying actual food labels, cross-contamination risks, and preparation ingredients before consuming any food, and for judging whether an exercise is safe for your body.

4. User Account & Security
• You may sign in using email and password, Google Sign-In, or Sign in with Apple (where available).
• You are responsible for safeguarding your login credentials and all activity conducted under your account.
• Accounts are strictly personal and non-transferable. You must promptly notify us at support@motionkw.tech if you suspect unauthorized access.

5. Acceptable Use
You agree not to:
• Provide false health, age, or identity information;
• Misuse, scrape, reverse engineer, decompile, probe, or disrupt the Service or its APIs;
• Upload unlawful, infringing, abusive, or malicious files or content;
• Circumvent authentication, rate limits, or security controls.
We reserve the right to suspend or terminate accounts that violate these Terms or threaten the security or integrity of the platform.

6. Free Trial, Subscriptions, Payments & Third-Party App Stores
• 7-Day Free Trial: Eligible new Motion accounts receive a one-time 7-day free trial upon completing onboarding, with no payment card required during the trial period. Once the 7-day trial ends, continuing access to workouts, nutrition plans, and check-ins requires an active Motion Premium Monthly subscription. Each person/identity is eligible for only one free trial.
• Auto-Renewing Monthly Subscription: Motion Premium Monthly is billed through your Apple App Store or Google Play Store account at the price shown in the app at purchase. Your subscription automatically renews each month unless canceled at least 24 hours before the end of the current billing period. Your store account is charged for renewal within 24 hours prior to the end of the current period.
• Management, Cancellation & Refunds: You can manage or cancel your subscription at any time in your Apple ID or Google Play account settings. Billing, renewal, cancellation, and refund terms are governed by the respective store’s policies. Deleting your Motion account does not automatically cancel an active Apple App Store or Google Play subscription.

7. Account Deletion & Termination
You may stop using the Service and permanently delete your Motion account at any time from within the app (Settings → Delete Account). Account deletion immediately revokes active sessions and queues permanent erasure of your personal data as described in our Privacy Policy.

8. Intellectual Property
All software, workout programs, exercise videos, nutrition plans, text, graphics, logos, and trademarks provided through Motion are owned by or licensed to Motion and protected by applicable intellectual property laws. We grant you a limited, revocable, non-exclusive, non-transferable license to use the Service solely for your personal, non-commercial fitness use.

9. Disclaimer of Warranties & Limitation of Liability
The Service is provided on an "AS IS" and "AS AVAILABLE" basis without warranties of any kind, whether express or implied, including implied warranties of merchantability, fitness for a particular purpose, or uninterrupted availability. To the maximum extent permitted by applicable law, Motion and its affiliates, officers, and service providers shall not be liable for any indirect, incidental, special, consequential, or punitive damages, or for any injury, health outcome, or loss arising out of your use of or inability to use the Service. Nothing in these Terms limits liability where prohibited by applicable consumer protection law.

10. Changes to These Terms
We may update these Terms from time to time to reflect operational, legal, or regulatory changes. When material changes are made, we publish a new version in the app and may require you to review and accept the updated Terms before continuing to use certain features.

11. Governing Law & Contact Us
These Terms are governed by applicable laws in our operating jurisdiction, without prejudice to mandatory consumer protection rights in your country of residence.
If you have questions about these Terms, please contact us:
• Email: support@motionkw.tech
• Website: https://motionkw.tech`;

const PRIVACY_EN = `Motion Privacy Policy
Effective Date: December 2026 | Version 1.0.0

Motion ("Motion", "we", "our", or "us") respects your privacy and is committed to protecting your personal and health-related data. This Privacy Policy explains what information we collect, how we use and protect it, when we share it with trusted service providers, and the rights and controls you have when using the Motion mobile app and services (https://motionkw.tech).

1. Information We Collect
We collect only the data necessary to create your account, personalize your gym workout and nutrition plan, and track your progress:
• Account & Authentication Data: Email address, securely hashed password (never stored in plain text), email verification / password reset codes, third-party sign-in identifiers (Google Sign-In or Sign in with Apple, if you choose them), and active session metadata.
• Profile & Body Metrics: Full name, optional profile photo (avatar), phone number (optional), gender, date of birth (used to verify age eligibility over 18 and calculate fitness context), height, current weight, target weight, primary fitness goal, fitness level, weekly training days, preferred language, and timezone.
• Health, Injury & Nutrition Preferences: Self-reported injury descriptions, affected body areas and side, food allergies, and disliked foods/ingredients.
• Subscription & Entitlement Data: Free-trial status, subscription status, store platform (App Store or Google Play), renewal dates, and opaque store transaction identifiers synchronized through RevenueCat (we never receive or store your payment card number).
• Activity, Workout & Nutrition Logs: Enrolled program schedule, completed workouts and exercise sets/weights, meal and food completion status, food/meal swaps, daily water intake, daily step counts, and periodic check-ins (weight logs, workout difficulty, nutrition adherence, and notes).
• Device & Technical Data: Push notification device tokens (Firebase Cloud Messaging / Apple Push Notification service), device platform, app timezone header, and minimal security/request logs used to prevent abuse and diagnose technical errors.

2. How We Use Your Information
We use your information strictly to:
• Authenticate your account, secure your sessions, and send transactional emails (verification and password reset OTPs);
• Match you with a suitable multi-week training and nutrition program and personalize daily schedules to your local timezone;
• Run daily exercise safety fitting against your active injuries and rewrite injury notes into clear structured descriptions;
• Calculate scaled meal portions, show deterministic allergen and dislike warnings, and filter safe food/meal substitutions;
• Track your workouts, meals, hydration, steps, and check-ins, and send reminders or notifications you enable;
• Maintain platform security, prevent fraud/abuse, and comply with legal obligations.

3. Health Data Commitment — No Selling & No Third-Party Ads
• We NEVER sell, rent, or trade your personal, health, injury, or nutrition data.
• We NEVER share your health or fitness data with third-party advertising networks, ad trackers, or data brokers.

4. AI Processing & Trusted Service Providers
To operate the Service, we process limited data through carefully selected infrastructure and technology providers bound by confidentiality and data-protection obligations:
• AI Processing (Google Gemini): When you use injury rewriting, program matching, or daily exercise safety fitting, relevant fitness metrics, injury details, and candidate program/exercise context are sent securely from our backend to Google Gemini solely to generate your personalization or safety assessment.
• Cloud Infrastructure & Object Storage: Hosts our encrypted database and private access-controlled storage for profile avatars and exercise media.
• Subscription Management (RevenueCat): Processes your opaque Motion user ID, app store purchase receipts, and subscription status events from Apple App Store and Google Play solely to verify and synchronize your Motion Premium entitlement across devices.
• Push Notifications (Firebase Cloud Messaging / APNs): Delivers workout, trial-expiry, subscription, check-in, and hydration notifications to devices you register. You can disable push notifications at any time in your device OS settings or in-app settings.
• Authentication & Email Delivery: Google or Apple authentication (only if you choose social sign-in) and transactional SMTP email delivery for security codes.
• Legal Compliance: We may disclose information only if required by valid law, regulation, or binding legal process.

5. Data Security
We protect your data using industry-standard technical and organizational safeguards, including HTTPS/TLS encryption for all network traffic, Argon2 password hashing, encrypted transactional mail payloads, strict role-based access control, private access-controlled media storage, rate limiting, and immediate session revocation on password reset or account deletion.

6. Data Retention & In-App Account Deletion
• We retain your personal data only for as long as your account remains active or as needed to provide the Service.
• You can permanently delete your account and personal data directly inside the Motion app at any time via Settings → Delete Account.
• Upon confirmation, all active sessions are immediately revoked, your account is locked for deletion, and our automated deletion workflow permanently erases your profile, health/injury records, workouts, nutrition logs, weight history, push tokens, and uploaded avatar files.
• A temporary opaque deletion-status tracking record is kept for up to 30 days solely so you can verify completion, after which it is automatically purged. We also retain a minimal one-way cryptographic hash (non-reversible) of previously trialed email/social identifiers solely to prevent repeated free-trial abuse.
• Note on Store Subscriptions: Deleting your Motion account does not cancel paid subscriptions billed through the Apple App Store or Google Play; please cancel subscriptions directly in your Apple ID or Google Play account settings.

7. Your Privacy Rights & Choices
Depending on your jurisdiction, you have the right to:
• Access and review your personal, health, workout, and nutrition data directly inside the app;
• Correct or update your profile, body metrics, injuries, and food preferences at any time;
• Opt out of push notifications or water reminders in app or device settings;
• Request permanent deletion of your account and personal data in-app or by emailing support@motionkw.tech.

8. Age Restriction & Children’s Privacy
Motion is strictly intended for adults older than 18 years. We enforce age verification during onboarding and do not knowingly collect personal data from anyone 18 years old or younger. If you believe a minor has provided personal data to us, contact support@motionkw.tech and we will promptly delete it.

9. International Transfers & Policy Updates
Your data may be processed on secure servers located outside your country of residence with appropriate security safeguards in place. We may update this Privacy Policy periodically; material changes will be published in the app with an updated effective date and version number.

10. Contact Us
For privacy questions, data access requests, or account deletion assistance, contact:
• Email: support@motionkw.tech
• Website: https://motionkw.tech`;

const TERMS_AR = `الشروط والأحكام لتطبيق Motion
تاريخ السريان: ديسمبر 2026 | الإصدار 1.0.0

مرحباً بك في تطبيق Motion ("Motion" أو "نحن"). تحكم هذه الشروط والأحكام ("الشروط") وصولك واستخدامك لتطبيقات Motion وموقعنا الإلكتروني (https://motionkw.tech) وخدمات التدريب والتغذية المرتبطة بها ("الخدمة"). بإنشائك لحساب أو استخدامك للخدمة، فإنك توافق على الالتزام بهذه الشروط وبسياسة الخصوصية الخاصة بنا.

1. الأهلية والحد الأدنى للعمر
يجب أن يكون عمرك أكبر من 18 عاماً (18 عاماً ويوم واحد على الأقل) وأن تتمتع بالأهلية القانونية الكاملة للتسجيل في تطبيق Motion أو استخدامه. باستخدامك للخدمة، فإنك تقر باستيفائك لشرط العمر وبأن جميع بيانات التسجيل والملف الشخصي التي تقدمها دقيقة ومحدثة وكاملة.

2. إخلاء مسؤولية طبي وصحي مهم
يقدم تطبيق Motion برامج تدريبية عامة للجيم، وخططاً غذائية، وتتبعاً للخطوات وشرب المياه والمتابعات الدورية لأغراض معلوماتية وتعليمية وتنظيمية فقط.
• تطبيق Motion ليس جهازاً طبياً ولا مزود رعاية صحية ولا طبيباً ولا أخصائي علاج طبيعي ولا أخصائي تغذية علاجية مرخصاً.
• لا يُعد أي محتوى داخل التطبيق استشارة طبية أو تشخيصاً أو علاجاً أو وقاية من أي مرض أو إصابة أو حالة صحية.
• يجب عليك استشارة طبيب أو مختص رعاية صحية مؤهل قبل البدء بأي برنامج تدريبي أو غذائي، خاصةً إذا كنت تعاني من أي حالة طبية سابقة أو مخاطر قلبية أو إصابات عضلية أو مفصلية أو اضطرابات غذائية أو في حالة الحمل أو الرضاعة.
• توقف عن التمرين فوراً واطلب الرعاية الطبية إذا شعرت بألم حاد أو دوار أو دوخة أو ضيق في التنفس أو ألم في الصدر.
• تنطوي التمارين البدنية بطبيعتها على مخاطر، وتتحمل وحدك المسؤولية الكاملة عن قراراتك التدريبية وطريقة أدائك للتمارين.

3. الميزات المدعومة بالذكاء الاصطناعي وسلامة الحساسية الغذائية
يستخدم تطبيق Motion قواعد آلية وتقنيات الذكاء الاصطناعي (بما في ذلك Google Gemini) للمساعدة في إعادة صياغة وصف الإصابات بوضوح، وترشيح البرنامج التدريبي والغذائي المناسب متعدّد الأسابيع، وفحص التمارين اليومية مقابل الإصابات المسجلة. كما يعتمد التطبيق على مطابقة حتمية للمكونات لإظهار تحذيرات مسببات الحساسية والأطعمة غير المفضلة.
• تعتمد نتائج الفحص وتحذيرات الحساسية كلياً على دقة واكتمال البيانات التي تدخلها وعلى بيانات المكونات المسجلة في النظام.
• تبقى وحدك مسؤولاً عن مراجعة ملصقات ومكونات الأطعمة الفعلية واحتمالات التلوث المتبادل قبل تناول أي طعام، وعن تقييم مدى ملاءمة أي تمرين لحالتك الجسدية.

4. الحساب والأمان
• يمكنك تسجيل الدخول عبر البريد الإلكتروني وكلمة المرور، أو تسجيل الدخول عبر Google أو Apple (حيثما يتوفر ذلك).
• أنت مسؤول عن الحفاظ على سرية بيانات الدخول وعن جميع الأنشطة التي تتم عبر حسابك.
• الحساب شخصي وغير قابل للتحويل، ويجب إخطارنا فوراً عبر support@motionkw.tech عند الاشتباه بأي دخول غير مصرح به.

5. الاستخدام المقبول
تتعهد بعدم القيام بأي مما يلي:
• إدخال بيانات عمرية أو صحية أو تعريفية مضللة أو غير صحيحة؛
• إساءة استخدام الخدمة أو نسخها آلياً أو إجراء هندسة عكسية لها أو محاولة تعطيل الخوادم أو واجهات البرمجة؛
• رفع ملفات أو محتوى غير قانوني أو ضار أو منتهك لحقوق الغير؛
• محاولة تجاوز أنظمة الحماية أو حدود الاستخدام.
نحتفظ بالحق في إيقاف أو إنهاء أي حساب يخالف هذه الشروط أو يهدد أمن وسلامة المنصة.

6. التجربة المجانية والاشتراكات والمدفوعات ومتاجر التطبيقات
• التجربة المجانية لمدة 7 أيام: يحصل المستخدم الجديد المؤهل على فترة تجربة مجانية لمرة واحدة لمدة 7 أيام فور إتمام الإعداد الأولي دون الحاجة لبطاقة دفع. بعد انتهاء الـ 7 أيام، يتطلب الاستمرار في الوصول للتمارين والخطط الغذائية والمتابعات الدورية اشتراكاً نشطاً في باقة Motion Premium الشهرية. يُمنح كل مستخدم/هوية تجربة مجانية واحدة فقط.
• الاشتراك الشهري المتجدد تلقائياً: تُفرض رسوم اشتراك Motion Premium الشهري عبر حسابك في Apple App Store أو Google Play بالسعر المعروض داخل التطبيق وقت الشراء. يتجدد الاشتراك تلقائياً كل شهر ما لم يتم إلغاؤه قبل 24 ساعة على الأقل من نهاية فترة الفوترة الحالية، ويُخصم مبلغ التجديد خلال الـ 24 ساعة السابقة لنهاية الفترة الحالية.
• الإدارة والإلغاء والاسترداد: يمكنك إدارة اشتراكك أو إلغاؤه في أي وقت من إعدادات حساب Apple ID أو Google Play الخاص بك، وتخضع الفوترة والتجديد والإلغاء والاسترداد لسياسات المتجر المعني. يُرجى ملاحظة أن حذف حساب Motion لا يلغي تلقائياً أي اشتراك نشط عبر App Store أو Google Play.

7. حذف الحساب وإنهاء الاستخدام
يمكنك التوقف عن استخدام الخدمة وحذف حسابك نهائياً في أي وقت من داخل التطبيق (الإعدادات ← حذف الحساب). يؤدي طلب الحذف إلى إبطال جميع الجلسات النشطة فوراً وتنفيذ مسح نهائي لبياناتك وفقاً لما هو موضح في سياسة الخصوصية.

8. الملكية الفكرية
جميع البرمجيات والبرامج التدريبية وفيديوهات التمارين والخطط الغذائية والنصوص والعلامات التجارية داخل Motion مملوكة لـ Motion أو مرخصة لها ومحمية بموجب قوانين الملكية الفكرية. نمنحك ترخيصاً محدوداً وشخصياً وغير حصري وغير قابل للتحويل لاستخدام التطبيق لأغراضك الشخصية غير التجارية فقط.

9. إخلاء الضمانات وحدود المسؤولية
تُقدَّم الخدمة "كما هي" و"حسب التوفر" دون أي ضمانات صريحة أو ضمنية. وإلى أقصى حد يسمح به القانون المعمول به، لا تتحمل Motion أو مسؤولوها أو مزودو خدماتها أي مسؤولية عن أي أضرار غير مباشرة أو عرضية أو تبعية، أو عن أي إصابة أو نتيجة صحية ناشئة عن استخدامك للخدمة أو عدم القدرة على استخدامها، وذلك دون الإخلال بحقوق المستهلك القانونية الإلزامية.

10. التعديلات على الشروط
قد نقوم بتحديث هذه الشروط من وقت لآخر لمواكبة التطورات التشغيلية أو القانونية. عند إجراء تعديلات جوهرية، يتم نشر إصدار جديد داخل التطبيق وقد يُطلب منك مراجعته والموافقة عليه قبل متابعة الاستخدام.

11. القانون المعمول به والتواصل معنا
تخضع هذه الشروط للقوانين المعمول بها في نطاق عملنا دون المساس بحقوق حماية المستهلك الإلزامية في بلد إقامتك.
لأي استفسارات حول هذه الشروط، يمكنك التواصل معنا عبر:
• البريد الإلكتروني: support@motionkw.tech
• الموقع الإلكتروني: https://motionkw.tech`;

const PRIVACY_AR = `سياسة الخصوصية لتطبيق Motion
تاريخ السريان: ديسمبر 2026 | الإصدار 1.0.0

يحترم تطبيق Motion ("Motion" أو "نحن") خصوصيتك ويلتزم بحماية بياناتك الشخصية والصحية. توضح هذه السياسة أنواع البيانات التي نجمعها، وكيفية استخدامها وحمايتها، ومتى تتم معالجتها عبر مزودي خدمات موثوقين، وما هي حقوقك وخياراتك الكاملة عند استخدام تطبيق وخدمات Motion (https://motionkw.tech).

1. البيانات التي نجمعها
نجمع فقط البيانات اللازمة لإنشاء حسابك وتخصيص برنامجك التدريبي والغذائي ومتابعة تقدمك:
• بيانات الحساب والمصادقة: البريد الإلكتروني، وكلمة المرور المشفرة (ولا تُحفظ أبداً كنص عادي)، ورموز التحقق واستعادة كلمة المرور، ومعرّفات تسجيل الدخول عبر Google أو Apple (في حال اختيارك لها)، وبيانات الجلسات النشطة.
• بيانات الملف الشخصي وقياسات الجسم: الاسم، والصورة الشخصية (اختياري)، ورقم الهاتف (اختياري)، والنوع، وتاريخ الميلاد (للتحقق من الأهلية العمرية فوق 18 عاماً وضبط سياق البرنامج)، والطول، والوزن الحالي، والوزن المستهدف، والهدف الأساسي، ومستوى اللياقة، وأيام التدريب الأسبوعية، واللغة المفضلة، والمنطقة الزمنية.
• البيانات الصحية والإصابات والتفضيلات الغذائية: أوصاف الإصابات المسجلة ومناطق الجسم المتأثرة والجانب المصاب، ومسببات الحساسية الغذائية، والأطعمة والمكونات غير المفضلة.
• بيانات الاشتراك والصلاحيات: حالة التجربة المجانية، وحالة اشتراك Motion Premium، ومتجر الدفع (App Store أو Google Play)، وتواريخ التجديد والانتهاء، ومعرّفات المعاملات المجهّلة عبر RevenueCat (لا نستلم ولا نخزّن بيانات بطاقتك البنكية أبداً).
• سجلات النشاط والتدريب والتغذية: جدول البرنامج المسجل، والتمارين والمجموعات والأوزان المكتملة، وإتمام الوجبات وتبديلات الأطعمة والوجبات، وشرب المياه اليومي، وعدد الخطوات اليومية، والمتابعات الدورية (الوزن، صعوبة التمرين، الالتزام الغذائي، والملاحظات).
• البيانات التقنية وبيانات الجهاز: رموز إشعارات الجهاز (Firebase Cloud Messaging / APNs)، ومنصة الجهاز، والمنطقة الزمنية، وسجلات الأمان والتشخيص المحدودة لمنع إساءة الاستخدام وإصلاح الأعطال.

2. كيفية استخدام بياناتك
نستخدم بياناتك حصرياً للأغراض التالية:
• مصادقة حسابك وتأمين جلساتك وإرسال رسائل التحقق واستعادة كلمة المرور؛
• ترشيح برنامج تدريبي وغذائي مناسب متعدّد الأسابيع وتنظيم الجداول اليومية وفق منطقتك الزمنية؛
• تنفيذ الفحص اليومي لملاءمة التمارين مع إصاباتك النشطة وإعادة صياغة وصف الإصابة بوضوح؛
• حساب حصص الوجبات وبدائل التبادل الغذائي وإظهار تحذيرات الحساسية والأطعمة غير المفضلة بشكل حتمي؛
• تتبع تقدمك في التمارين والوجبات والمياه والخطوات والمتابعات الدورية، وإرسال الإشعارات والتذكيرات التي تفعّلها؛
• الحفاظ على أمن المنصة ومنع الاحتيال والامتثال للمتطلبات القانونية.

3. التزامنا تجاه البيانات الصحية — لا بيع للبيانات ولا إعلانات خارجية
• نحن لا نبيع ولا نؤجر ولا نتاجر أبداً ببياناتك الشخصية أو الصحية أو بيانات الإصابات أو التغذية.
• لا نشارك بياناتك الصحية أو الرياضية أبداً مع شبكات الإعلانات الخارجية أو وسطاء البيانات.

4. المعالجة بالذكاء الاصطناعي ومزودو الخدمات الموثوقون
لتشغيل الخدمة بكفاءة، نعالج بيانات محددة عبر مزودي بنية تحتية وتقنية موثوقين وملتزمين بمعايير السرية وحماية البيانات:
• المعالجة بالذكاء الاصطناعي (Google Gemini): عند استخدام إعادة صياغة الإصابة أو مطابقة البرنامج أو فحص أمان التمارين اليومية، تُرسل بيانات اللياقة والإصابة وسياق البرامج/التمارين بشكل مشفر من خادمنا إلى Google Gemini حصرياً لتوليد التخصيص أو تقييم الأمان المطلوب.
• الاستضافة والتخزين السحابي: لاستضافة قاعدة البيانات المشفرة ومساحة التخزين الخاصة المحمية لصورتك الشخصية ووسائط التمارين.
• إدارة الاشتراكات (RevenueCat): تعالج معرّف حسابك الداخلي في Motion وإيصالات الشراء وأحداث حالة الاشتراك من Apple App Store و Google Play حصرياً للتحقق من صلاحية اشتراك Motion Premium ومزامنتها عبر أجهزتك.
• الإشعارات الفورية (Firebase Cloud Messaging / APNs): لإرسال إشعارات التمارين وانتهاء التجربة المجانية والاشتراك والمتابعات وتذكيرات المياه إلى الأجهزة المسجلة. يمكنك إيقاف الإشعارات في أي وقت من إعدادات التطبيق أو إعدادات جهازك.
• المصادقة والبريد الإلكتروني: خدمات Google أو Apple للدخول الاجتماعي (فقط عند اختيارك لها) وخدمة إرسال رسائل البريد الإلكتروني لرموز التحقق.
• الامتثال القانوني: قد نفصح عن بيانات محددة فقط إذا تطلب ذلك قانون نافذ أو أمر قضائي ملزم.

5. أمن البيانات
نحمي بياناتك باستخدام معايير أمنية تقنية وتنظيمية حديثة تشمل: تشفير كافة الاتصالات عبر HTTPS/TLS، وتشفير كلمات المرور بخوارزمية Argon2، وتشفير رسائل التحقق، وضوابط صلاحيات صارمة، وتخزين وسائط خاص ومؤمّن، والحد من المحاولات المشبوهة، والإبطال الفوري للجلسات عند تغيير كلمة المرور أو حذف الحساب.

6. الاحتفاظ بالبيانات وحذف الحساب من داخل التطبيق
• نحتفظ ببياناتك الشخصية فقط طوال فترة نشاط حسابك أو بالقدر اللازم لتقديم الخدمة.
• يمكنك حذف حسابك وبياناتك الشخصية نهائياً في أي وقت مباشرةً من داخل تطبيق Motion عبر: الإعدادات ← حذف الحساب.
• بمجرد تأكيد الطلب، يتم إبطال جميع الجلسات النشطة فوراً وتنفيذ عملية حذف آلية دائمة تمسح بيانات ملفك الشخصي وإصاباتك وتمارينك وسجلات التغذية والوزن ورموز الإشعارات وصورتك الشخصية.
• يُحتفظ مؤقتاً برمز تتبع غير تعريفي لحالة الحذف لمدة أقصاها 30 يوماً لتمكينك من التحقق من اكتمال الحذف، ثم يُمسح تلقائياً بعد انتهاء المدة. كما نحتفظ ببصمة مشفّرة أحادية الاتجاه (غير قابلة للعكس) لمعرّفات الحسابات التي استخدمت التجربة المجانية حصرياً لمنع تكرار استغلال الفترة المجانية.
• ملاحظة حول اشتراكات المتاجر: حذف حسابك في Motion لا يلغي الاشتراكات المدفوعة عبر Apple App Store أو Google Play؛ يُرجى إلغاؤها مباشرةً من إعدادات حساب Apple ID أو Google Play.

7. حقوقك وخياراتك في الخصوصية
وفقاً للقوانين المطبقة في بلدك، يحق لك:
• الاطلاع على بياناتك الشخصية والصحية والتدريبية والغذائية من داخل التطبيق؛
• تعديل وتحديث ملفك الشخصي وقياساتك وإصاباتك وحساسياتك في أي وقت؛
• تعطيل الإشعارات أو تذكيرات المياه من إعدادات التطبيق أو الجهاز؛
• طلب الحذف النهائي لحسابك وبياناتك من داخل التطبيق أو بالتواصل عبر support@motionkw.tech.

8. قيود العمر وخصوصية الأطفال
تطبيق Motion مخصص حصرياً للبالغين الذين تزيد أعمارهم عن 18 عاماً. نتحقق من العمر أثناء إنشاء الملف الشخصي ولا نجمع عن قصد أي بيانات شخصية لمن أعمارهم 18 عاماً أو أقل. إذا علمت بأن قاصراً قدّم بيانات لنا، يُرجى مراسلتنا على support@motionkw.tech لحذفها فوراً.

9. النقل الدولي والتحديثات على السياسة
قد تتم معالجة بياناتك على خوادم آمنة خارج بلد إقامتك مع تطبيق ضمانات حماية مناسبة. قد نحدّث سياسة الخصوصية من وقت لآخر، وسيتم نشر أي تحديث جوهري داخل التطبيق مع تاريخ سريان ورقم إصدار جديدين.

10. التواصل معنا
للاستفسارات المتعلقة بالخصوصية أو طلبات الوصول إلى البيانات أو المساعدة في حذف الحساب، يُرجى التواصل معنا:
• البريد الإلكتروني: support@motionkw.tech
• الموقع الإلكتروني: https://motionkw.tech`;

export const SEEDED_LEGAL_DOCUMENTS: SeededLegalDocument[] = [
  {
    id: '82000000-0000-4000-8000-000000000001',
    type: 'TERMS',
    version: '1.0.0',
    locale: 'en',
    title: 'Motion Terms & Conditions',
    content: TERMS_EN,
  },
  {
    id: '82000000-0000-4000-8000-000000000002',
    type: 'PRIVACY',
    version: '1.0.0',
    locale: 'en',
    title: 'Motion Privacy Policy',
    content: PRIVACY_EN,
  },
  {
    id: '82000000-0000-4000-8000-000000000003',
    type: 'TERMS',
    version: '1.0.0',
    locale: 'ar',
    title: 'الشروط والأحكام لتطبيق Motion',
    content: TERMS_AR,
  },
  {
    id: '82000000-0000-4000-8000-000000000004',
    type: 'PRIVACY',
    version: '1.0.0',
    locale: 'ar',
    title: 'سياسة الخصوصية لتطبيق Motion',
    content: PRIVACY_AR,
  },
];
