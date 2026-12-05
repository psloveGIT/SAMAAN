export interface AppReleaseNote {
  version: string;
  buildId: string;
  releasedAt: string;
  titleFa: string;
  titleEn: string;
  changesFa: string[];
  changesEn: string[];
}

export interface RemoteVersionPayload {
  version: string;
  buildId: string;
  releasedAt: string;
  latestRelease: AppReleaseNote;
  changelog: AppReleaseNote[];
}

export const APP_VERSION = '2.29.0';
export const APP_BUILD_ID = '2026.06.21-1';
export const APP_RELEASED_AT = '2026-06-21';

export const APP_CHANGELOG: AppReleaseNote[] = [
  {
    version: '2.29.0',
    buildId: '2026.06.21-1',
    releasedAt: '2026-06-21',
    titleFa: 'تکمیل ممیزی متغیرهای محیطی، یکپارچه‌سازی DEVELOPER_NOTIFY_EMAIL با SMTP، مقاوم‌سازی امنیتی RBAC و ارتقای کنترل‌های پنل مدیریت',
    titleEn: 'Stage 5: Full Environment Completeness Audit, SMTP Developer Notifications, AI/Admin RBAC Hardening & Enhanced Admin Security Controls',
    changesFa: [
      'ممیزی کامل تمام متغیرهای محیطی سمت سرور (process.env) و انتقال شفاف همه متغیرهای الزامی و اختیاری — از جمله DEVELOPER_NOTIFY_EMAIL، SMTP_FROM_EMAIL، SMTP_FROM_NAME و متغیرهای Z.AI/PostgreSQL — به docker-compose.yml با مقادیر پیش‌فرض ایمن (بدون خطای راه‌اندازی در صورت خالی بودن متغیرهای اختیاری) و مستندسازی کامل در .env.example',
      'یکپارچه‌سازی تمیز و اختیاری DEVELOPER_NOTIFY_EMAIL با سرویس SMTP موجود در سرور (emailService) و حذف کامل ایمیل پیش‌فرض هاردکدشده، بدون افشای رمز عبور یا مشخصات SMTP و با حفظ صف داخلی گزارش‌ها در حالت عدم تنظیم',
      'مقاوم‌سازی کامل مسیرهای /api/ai/*، /api/admin/*، گزارش خطاها (/api/error-reports) و درخواست کارفرما (/api/employer-requests) با بررسی نشست احراز هویت‌شده، کنترل دسترسی مبتنی بر نقش (RBAC)، ایزوله‌سازی پروژه، محدودساز نرخ درخواست هوش مصنوعی (aiIpLimiter) و سقف دقیق اندازه ورودی‌ها',
      'افزودن لایه سانسور خودکار اسرار سمت سرور (securityGuard) برای جلوگیری قطعی از نشت ZAI_API_KEY، SMTP_PASS، JWT_SECRET، DATABASE_URL و کلیدهای رمزنگاری در لاگ‌ها، پاسخ‌های API و باندل سمت کلاینت',
      'ارتقای کنترل‌های امنیتی پنل مدیریت (UsersAuditView): نمایش هشدار و دکمه فعال‌سازی فوری تایید دو مرحله‌ای (2FA) برای مدیر ارشد، نمایش صریح وضعیت 2FA روی کارت تمام کاربران، نمایش وضعیت DEVELOPER_NOTIFY_EMAIL در کارت SMTP، نمایش برچسب تغییرات ذخیره‌نشده پروژه‌ها و خواناسازی دوزبانه دفترچه ثبت وقایع (Audit Log) بدون هیچ تغییر مخرب در PostgreSQL',
    ],
    changesEn: [
      'Audited every server-side process.env variable and forwarded all required and optional operational keys — including DEVELOPER_NOTIFY_EMAIL, SMTP_FROM_EMAIL, SMTP_FROM_NAME, Z.AI, and PostgreSQL settings — in docker-compose.yml with safe empty defaults and complete .env.example documentation',
      'Integrated optional DEVELOPER_NOTIFY_EMAIL cleanly with the existing Nodemailer SMTP pipeline (removing the hardcoded fallback address) without exposing SMTP credentials, gracefully queuing to the internal outbox when unset',
      'Hardened all /api/ai/*, /api/admin/*, /api/error-reports, and /api/employer-requests routes with authenticated session checks, APPROVED status verification, RBAC role enforcement, project-level isolation, per-IP AI/report rate limiting, and strict input length bounds',
      'Added server-side secret redaction (securityGuard) ensuring ZAI_API_KEY, SMTP_PASS, JWT_SECRET, DATABASE_URL, and encryption keys can never leak into logs, API responses, or client bundles',
      'Enhanced Admin Panel security controls: added an administrator 2FA activation prompt and quick-enable button, explicit 2FA status badges across all user cards, a DEVELOPER_NOTIFY_EMAIL status tile in the SMTP card, unsaved project-assignment indicators, and human-readable bilingual Audit Log action labels with zero destructive PostgreSQL schema changes',
    ],
  },
  {
    version: '2.28.2',
    buildId: '2026.06.20-1',
    releasedAt: '2026-06-20',
    titleFa: 'افزودن جستجوی تصویری هوشمند (تک‌تصویر و دسته‌ای تا ۵ عکس) با مدل رایگان Z.AI Vision و فیلتر فوری آفلاین',
    titleEn: 'Visual / Image Search (Single & Batch up to 5 Photos) via Free Z.AI Vision with Bounded Verification & Offline Fallback',
    changesFa: [
      'افزودن تب «جستجوی تصویری (تک / دسته‌ای)» در صفحه جستجوی سراسری با پشتیبانی از بارگذاری تصویر از دسکتاپ، انتخاب از گالری و عکس‌برداری مستقیم با دوربین آیفون (Safari/PWA) همراه با فشرده‌سازی خودکار سمت کلاینت (حداکثر ۱۰۲۴ پیکسل و کیفیت JPEG 0.75)',
      'پیاده‌سازی معماری دومرحله‌ای ایمن و سریع در مسیر احراز هویت‌شده POST /api/ai/visual-search: استخراج JSON ساختاریافته (کد قطعه، سریال، متن چاپی، دسته تجهیز، جنس، رنگ و کلیدواژه دوزبانه) با مدل رایگان Z.AI Vision (glm-4.6v-flash) و تطبیق دقیق در پروژه فعال با اولویت ردیف‌های دارای تصویر و تأیید بصری اختیاری روی ۲ تا ۳ گزینه برتر',
      'اجرای جستجوی دسته‌ای (تا ۵ تصویر) با صف ترتیبی ایمن (Concurrency = 1)، فاصله زمانی میان درخواست‌ها و تلاش مجدد خودکار در خطای ۴۲۹/۱۳۰۵ جهت جلوگیری از محدودیت همزمانی سرویس رایگان Z.AI',
      'نمایش ردیف‌های منطبق با درصد اطمینان، توضیح فارسی دلیل تطابق، پیش‌نمایش تصویر بندانگشتی و دکمه پرش تک‌کلیکی به ردیف مورد نظر در تجهیزات کلی یا جزئیات تجهیزات',
      'پشتیبانی کامل از حالت آفلاین یا نبود کلید ZAI_API_KEY در موتور محلی (browserEngine) با نمایش اعلان شفاف فارسی و امکان فیلتر فوری کلیدواژه/تگ روی ردیف‌های دارای تصویر بدون هیچ تغییر در جداول PostgreSQL',
    ],
    changesEn: [
      'Added a Visual / Image Search tab (Single & Batch modes) inside Global Search supporting desktop drag-and-drop, photo library selection, and iPhone Safari/PWA camera capture with client-side compression (max 1024px longest edge, JPEG quality 0.75)',
      'Implemented the 2-step authenticated RBAC endpoint POST /api/ai/visual-search: extracts structured equipment metadata (part/tag numbers, serials, printed text, category, material, color, bilingual keywords) via free Z.AI Vision (glm-4.6v-flash), ranks active-project records prioritizing image-bearing rows, and supports optional bounded visual verification on top 2–3 close candidates',
      'Enforced strict concurrency = 1 serial batch processing (up to 5 photos) with inter-request spacing and HTTP 429/1305 backoff retry to respect Z.AI free-tier concurrency limits',
      'Rendered ranked matches with confidence badges, Persian match explanations, stored thumbnail previews, and one-click navigation directly to the matched General or Detailed item',
      'Added resilient offline/unconfigured fallback in browserEngine with a clear Persian notice and instant local keyword/tag filtering across image-bearing rows with zero PostgreSQL schema changes',
    ],
  },
  {
    version: '2.28.1',
    buildId: '2026.06.19-1',
    releasedAt: '2026-06-19',
    titleFa: 'مهاجرت هوش مصنوعی به مدل‌های رایگان Z.AI، حذف کامل بخش صوتی، خوانش PDF اسکن‌شده با Vision رایگان و مقاوم‌سازی شبکه داکر',
    titleEn: 'Z.AI Free-Tier AI Migration, Complete Voice/Audio Removal, Client-Rendered Scanned PDF Vision Flow & Docker IPv4 Networking Hardening',
    changesFa: [
      'جایگزینی کامل سرویس هوش مصنوعی سمت سرور با مدل‌های رایگان Z.AI (سازگار با OpenAI: glm-4.6v-flash و چرخش خودکار روی مدل‌های پشتیبان glm-4.7-flash و glm-4.5-flash) با غیرفعال‌سازی همیشگی حالت thinking برای دریافت پاسخ مستقیم، پاک‌سازی ایمن خروجی JSON از کادرهای Markdown، تلاش مجدد خودکار در خطای 429/1305 و بازگشت بی‌دردسر به موتور محلی آفلاین در صورت خطا یا نبود کلید',
      'حذف کامل تمام قابلیت‌ها و مسیرهای صوتی/گفتاری (POST /api/ai/voice-to-fields، ضبط صدا و دیکته مرورگر) با حفظ کامل و پایدار فرمان متنی طبیعی فارسی (Text-to-Fields) همراه با هایلایت فیلدها و دکمه بازگردانی (Undo) در فرم پکینگ و پنجره ورود هوشمند',
      'حذف کامل OCR پولی و پیاده‌سازی تبدیل سمت کلاینت صفحات PDF اسکن‌شده به تصاویر JPEG فشرده (حداکثر ۵ صفحه، سقف ۱۴۰۰ پیکسل و ۸ مگابایت) جهت استخراج مستقیم با مدل رایگان Z.AI Vision در همان جدول پیش‌نمایش و ویرایش اجباری RTL',
      'ارتقای کارت وضعیت هوش مصنوعی ویژه مدیر ارشد (Superuser) به مشخصات Z.AI (نشانی سرور، مدل گفتگو، مدل بینایی و مدل‌های پشتیبان) همراه با آزمون واقعی POST /chat/completions با max_tokens: 15 و نمایش دقیق تاخیر (ms) و خطاهای شفاف فارسی',
      'افزودن تنظیمات مقاوم‌سازی DNS/IPv4 در docker-compose.yml (NODE_OPTIONS با ipv4first و no-network-family-autoselection) برای جلوگیری از تایم‌اوت اتصال Node.js 20 به api.z.ai بدون هیچ‌گونه تغییر در جداول PostgreSQL',
    ],
    changesEn: [
      'Migrated server-side AI completely to Z.AI free-tier OpenAI-compatible models (glm-4.6v-flash with automatic fallback rotation across glm-4.7-flash and glm-4.5-flash), enforcing thinking: { type: "disabled" }, resilient markdown-fence JSON parsing, HTTP 429/1305 retry backoff, and seamless local offline engine fallback',
      'Completely removed all Voice/Audio endpoints, MediaRecorder capture, browser speech dictation, and audio tabs while keeping Persian natural-language Text-to-Fields (highlight rings + one-click Undo) working cleanly with Z.AI and local fallback',
      'Removed paid OCR calls and implemented client-side scanned PDF-to-JPEG conversion via bundled pdfjs-dist (strict max 5 pages, 1400px longest side, 8 MB total cap) routed to free Z.AI Vision into the mandatory editable RTL preview table',
      'Updated the Superuser AI diagnostics card to Z.AI configuration (Base URL, Chat Model, Vision Model, Fallback Models; Audio row removed) and upgraded the live connection test to a real POST /chat/completions probe (max_tokens: 15) reporting latency and sanitized Persian errors',
      'Hardened Docker Node.js 20 networking via NODE_OPTIONS (--dns-result-order=ipv4first --no-network-family-autoselection) in docker-compose.yml and updated .env.example to ZAI_* variables with zero PostgreSQL schema changes',
    ],
  },
  {
    version: '2.28.0',
    buildId: '2026.06.18-1',
    releasedAt: '2026-06-18',
    titleFa: 'جایگزینی کامل هوش مصنوعی با Mistral AI، دستیار هوشمند با اجرای ابزارهای پایگاه‌داده، ورود هوشمند پکینگ لیست (Excel/OCR/Vision) و فرمان صوتی دولایه فارسی',
    titleEn: 'Full Mistral AI Migration, Tool-Calling Warehouse Assistant, Universal Smart Packing/OCR/Vision Intake & Dual-Layer Persian Voice-to-Form',
    changesFa: [
      'حذف کامل ادغام ناسازگار Google Gemini و پیاده‌سازی سرویس یکپارچه سمت سرور Mistral AI (بدون وابستگی SDK شکننده) با پشتیبانی از MISTRAL_API_KEY، MISTRAL_BASE_URL و مدل‌های Chat، Vision، Audio و OCR همراه با تایم‌اوت امن و خطایابی شفاف فارسی',
      'ارتقای دستیار هوشمند انبار (AiAssistantDrawer) به حلقه فراخوانی ابزارهای پایگاه‌داده در Mistral AI (با سقف ایمن ۴ مرحله) برای پاسخ‌گویی دقیق بر اساس داده‌های واقعی انبار، نشانگر زنده موتور فعال («Mistral AI» در برابر «موتور محلی») و دکمه «تلاش مجدد» هنگام خطا',
      'افزودن کارت «وضعیت و آزمون اتصال Mistral AI» ویژه مدیر ارشد (Superuser) در صفحه کاربران و حسابرسی با نمایش مدل‌های فعال، نشانی سرور و دکمه تست زنده اتصال به همراه زمان پاسخ‌گویی',
      'بازطراحی کامل ورود هوشمند اسناد و پکینگ لیست (SmartIntakeModal): راهبرد هیبریدی برای فایل‌های اکسل/CSV با سرستون‌های دلخواه تامین‌کنندگان (استخراج ۱۰۰٪ ردیف‌ها بدون محدودیت توکن)، تفکیک ایمن PDF اسکن‌شده از طریق Mistral OCR در برابر تصاویر رستر با Mistral Vision، و جدول پیش‌نمایش و ویرایش اجباری RTL با نشانگرهای اطمینان پیش از ثبت',
      'پیاده‌سازی فرمان صوتی و متنی دولایه فارسی در فرم ثبت پکینگ و پنجره ورود هوشمند: لایه ۱ (ضبط صدای سازگار با آیفون Safari و دسکتاپ با تایمر ۶۰ ثانیه‌ای و تبدیل گفتار سرور) و لایه ۲ (دیکته سریع مرورگر و کادر دستور متنی طبیعی فارسی) همراه با نمایش متن تشخیص‌داده‌شده، هایلایت رنگی فیلدهای تکمیل‌شده و دکمه «بازگردانی» (Undo)',
      'پاک‌سازی وابستگی بلااستفاده @google/genai از package.json و حفظ کامل سازگاری موتور محلی/آفلاین بدون هیچ‌گونه تغییر در ساختار جداول PostgreSQL',
    ],
    changesEn: [
      'Replaced the broken Google Gemini integration with a unified zero-SDK server-side Mistral AI REST client configured via MISTRAL_API_KEY, MISTRAL_BASE_URL, and Chat/Vision/Audio/OCR models with strict timeouts and sanitized bilingual errors',
      'Upgraded the AI Warehouse Assistant (AiAssistantDrawer) with Mistral tool-calling over live warehouse query tools (4-step cap), live engine badge ("Mistral AI" vs. "Local Engine"), and inline Retry on errors',
      'Added a Superuser-only Mistral AI Status & Live Connection Test card in Users & Audit mirroring SMTP diagnostics with latency and active model visibility',
      'Rebuilt Universal Smart Packing & Document Intake: hybrid column-mapping strategy for arbitrary supplier Excel/CSV files (100% deterministic row extraction without token truncation), strict Scanned-PDF Mistral OCR vs. raster image Mistral Vision routing, and mandatory editable RTL Preview & Validation Table with confidence badges before applying',
      'Implemented Dual-Layer Persian Voice-to-Form in Packing Wizard & Smart Intake: Layer A cross-device MediaRecorder (iPhone Safari & desktop, 60s timer) routed to /api/ai/voice-to-fields and Layer B browser dictation + natural-language command box routed to /api/ai/text-to-fields, with recognized transcript display, highlighted auto-filled fields, and one-click Undo',
      'Removed unused @google/genai dependency from package.json and maintained full offline local engine parity with zero PostgreSQL schema changes',
    ],
  },
  {
    version: '2.27.1',
    buildId: '2026.06.17-1',
    releasedAt: '2026-06-17',
    titleFa: 'بهینه‌سازی کامل فرم‌های عملیاتی و جستجو (+۲۵٬۰۰۰ رکورد)، رفع گیرکردن بارگذاری، حذف سقف انبارگردانی، محافظ ۵۰۰ برچسب و هم‌ترازی آمار داشبورد/در راه',
    titleEn: 'Operational Forms & Search 25k+ Optimization, Zero Stuck Loading States, Uncapped Stocktake, 500-Label Batch Guard & Reconciled Dashboard/Transit Counters',
    changesFa: [
      'رفع کامل گیرکردن حالت «در حال بارگذاری...» در برآورد تجهیزات (MTO)، فرم جایگزینی (مرحله ۲ / بخش B) و سایر فرم‌های عملیاتی با ترکیب AbortSignal و تایم‌اوت در کلاینت API، نمایش خطای شفاف با دکمه «تلاش مجدد» و جداسازی کامل چرخه حیات انتخابگرها',
      'حذف کامل ارسال ۲۱٬۷۷۵ ردیف جزئیات و تصاویر Base64 در بارگذاری اولیه فرم‌های MTO، جایگزینی، بالانس (BMR)، رسید مصرف (GCV)، حواله انبار (MIV)، ارجاع مازاد (SMR)، دعوتنامه OPI، صورتجلسه ورود به کارگاه و صورتجلسه OPI/MER همراه با بازیابی هدفمند ردیف‌های مرتبط هنگام ویرایش و پیش‌نمایش چاپ A4',
      'ارتقای انتخابگر تجهیزات کلی (OpiGeneralPicker) به صفحه‌بندی و فیلتر واقعی سمت سرور با پشتیبانی از فیلترهای واجدشرایط‌بودن OPI و صورتجلسه ورود، و ارتقای جستجوی سراسری به صفحه‌بندی مستقل سمت سرور برای هر بخش (کلی، جزئیات و در راه) بدون سقف ۲۰۰ ردیفی',
      'حذف کامل سقف مصنوعی ۱٬۰۰۰ ردیفی در انبارگردانی (Stocktake): صفحه‌بندی و فیلتر وضعیت سمت سرور روی تمام ۲۱٬۷۷۵+ قلم، نمایش دقیق پیشرفت کل پایگاه‌داده و ثبت گروهی اتمیک بر اساس فیلتر فعال در سرور و موتور آفلاین',
      'بهینه‌سازی برچسب انبارش کالا (Storage Labels): جایگزینی دریافت تمام ردیف‌ها با انتخاب سبک صرفاً شناسه‌ها (allIds=true) و افزودن محافظ ایمنی چاپ A4 حداکثر ۵۰۰ برچسب در هر بخش همراه با انتخابگر بخش‌های متوالی و بازیابی هدفمند هر بخش',
      'کش هوشمند مسیر تحلیلی /api/analytics بر اساس نسخه داده و یکسان‌سازی کامل شمارنده‌های محموله‌های در راه بین داشبورد و صفحه «در راه» با تفکیک شفاف «ردیف‌های رسیده»، «پکینگ‌های یکتای رسیده» و تعداد ردیف‌های فاقد شماره پکینگ',
    ],
    changesEn: [
      'Eliminated stuck "Loading..." states in Material Estimation (MTO), Substitution (Step 2 / Section B), and all operational views via composed AbortSignal + timeout handling in the API transport, try/catch/finally guarantees, and inline Retry cards',
      'Stopped embedding 21,775 Detailed rows, full General arrays, and Base64 thumbnails on mount across MTO, Substitution, BMR, GCV, MIV, SMR, OPI Invitation, Site Entry Minutes, and OPI Minutes/MER, backed by on-demand operational hydration for editing and A4 print preview',
      'Upgraded OpiGeneralPicker to server-paginated GET /api/general with OPI/Site-Entry eligibility filters and upgraded Global Search from a hard 200-row cap to true per-scope server-side pagination with accurate totals',
      'Removed the artificial 1,000-row Stocktake cap with full-dataset server pagination, server-side status filtering, accurate total progress summary, and atomic filter-based bulk status assignment across server and offline engines',
      'Upgraded Storage Labels to lightweight allIds=true selection and added a 500-label-per-pass A4 batch print guard with sequential batch range selector and on-demand batch hydration',
      'Added data-versioned /api/analytics caching and reconciled Dashboard vs. Transit counters transparently across arrived rows, unique non-empty packing lists, and rows missing packing numbers',
    ],
  },
  {
    version: '2.27.0',
    buildId: '2026.06.16-1',
    releasedAt: '2026-06-16',
    titleFa: 'ارتقای بنیادی سرعت (+۲۵٬۰۰۰ رکورد)، رفع کامل هنگ‌ها و باگ دسته‌بندی‌ها، همگام‌سازی هوشمند با ادغام تعارض و احراز هویت یکپارچه ایمیلی',
    titleEn: '25,000+ Record Performance Overhaul, Zero UI Freezes, Atomic Category Manager, Smart Conflict-Resolving Sync & Unified Email OTP Auth',
    changesFa: [
      'حذف کامل سامانه پیامکی و جایگزینی یکپارچه با احراز هویت ایمیلی SMTP (با اولویت دامنه samaanapp.ir و ارسال کد تایید ایمیلی OTP) همراه با پاک‌سازی کامل عبارت‌های پیامکی از صفحه ورود و راهنماهای سامانه',
      'همگام‌سازی هوشمند دوطرفه و بی‌صدا با ادغام خودکار فیلدهای غیرهمپوشان، پنجره مقایسه و رفع تعارض فیلدبه‌فیلد (با امکان بستن موقت و بازگشت از نشانگر گوشه صفحه)، ثبت کاربر و زمان آخرین ویرایش با مهاجرت امن PostgreSQL (004_sync_attribution.sql) و تلاش مجدد خودکار با تاخیر نمایی',
      'افزایش چشمگیر سرعت بارگذاری در نشست جدید (Incognito) و پایگاه‌داده‌های بالای ۲۵٬۰۰۰ رکورد: افزودن ایندکس‌های غیرمخرب PostgreSQL (005_performance_indexes.sql)، فشرده‌سازی Gzip در Express و Nginx، کش هوشمند محاسبات تفصیلی و شمارش دسته‌بندی‌ها و جلوگیری از دانلود کل اسنپ‌شات در شروع و پس از هر ویرایش',
      'حذف کامل هنگ رابط کاربری (UI_FREEZE) و پشتیبان‌های حجیم تکراری: اعمال فاصله حداقل ۱۵ دقیقه‌ای و مقایسه هش داده‌ها برای پشتیبان‌های خودکار و پیش‌ازهمگام‌سازی، سقف دقیق ۵ نسخه پشتیبان محلی، انتقال آینه‌سازی رمزنگاری‌شده OPFS به زمان بیکاری مرورگر، اصلاح شمارش رکوردهای «در راه» در خلاصه پشتیبان‌ها و افزودن دکمه امن «پاک‌سازی صف همگام‌سازی تکراری (پس از تطبیق با سرور)»',
      'رفع کامل باگ ریست و محو شدن کلمات هنگام تغییر نام یا حذف در «مدیریت دسته‌بندی‌ها» با مسیرهای اتمیک سرور (POST /api/categories/rename و delete)، بروزرسانی گروهی بسته‌بندی‌شده Chunked UNNEST در PostgreSQL و نمایش نشانگر ذخیره‌سازی بدون حذف پیش‌ازموعد در رابط کاربری',
      'اصلاح فیلد «شماره صورتجلسه ورود انبار» در تجهیزات کلی: حذف از فرم ثبت پکینگ جدید، ثبت خودکار شماره رسمی هنگام صدور صورتجلسه ورود انبار، و نمایش کادر ویرایش در فرم ویرایش ردیف صرفاً برای ردیف‌های فاقد صورتجلسه (نمایش فقط‌خواندنی پس از صدور)',
    ],
    changesEn: [
      'Replaced legacy SMS verification completely with unified SMTP Email OTP authentication (prioritizing samaanapp.ir) and removed all leftover SMS wording from the login landing screen',
      'Added silent bidirectional auto-sync with automatic non-overlapping field merge, field-by-field Conflict Diff Modal (with defer/reopen badge), safe idempotent PostgreSQL attribution migration (004_sync_attribution.sql), and exponential-backoff online retry',
      'Eliminated fresh-session slowness on 25,000+ record datasets via non-destructive PostgreSQL indexes (005_performance_indexes.sql), Express & Nginx gzip compression, cached detailed/category calculations, and removing eager full-snapshot downloads on boot and edits',
      'Eliminated main-thread UI freezes and repeated 20MB+ backups by enforcing a 15-minute cooldown + hash deduplication, strict 5-backup rolling cap, idle-deferred OPFS AES-GCM mirroring, fixing transit count summaries, and adding a safe duplicate sync-queue recovery tool',
      'Fixed Category Manager bulk-edit resets and disappearing labels via atomic server endpoints (POST /api/categories/rename & delete) backed by chunked PostgreSQL UNNEST transactions and inline saving spinners without optimistic removal',
      'Updated General Equipment Site Entry Minutes field behavior: excluded from new packing creation, automatically written back upon issuing Site Entry Minutes, and shown as editable in row edit only when empty (read-only badge once assigned)',
    ],
  },
  {
    version: '2.26.3',
    buildId: '2026.06.15-4',
    releasedAt: '2026-06-15',
    titleFa: 'رفع کامل هنگ اکسل‌های حجیم (+۲۰٬۰۰۰ ردیف) با پردازش پس‌زمینه و رفع خطای همگام‌سازی بسته‌ای با سرور',
    titleEn: 'Non-Blocking Web Worker Excel Parsing (20,000+ Rows), Chunked Imports & Auto-Retrying Batched Server Sync',
    changesFa: [
      'انتقال کامل خواندن فایل‌های اکسل حجیم به پس‌زمینه مرورگر (Web Worker) همراه با اسکن سریع و خلوت فرمول‌ها و نمایش وضعیت استخراج هر شیت برای حذف کامل هنگ و ریست شدن صفحه',
      'نمونه‌برداری هوشمند در مرحله پیش‌نمایش ستون‌ها (زیر ۱ ثانیه) و ارسال خودکار بسته‌بندی‌شده هنگام ثبت نهایی اکسل‌های بالای ۱٬۰۰۰ ردیف با نوار پیشرفت زنده و تلاش مجدد خودکار',
      'بسته‌بندی هوشمند همگام‌سازی صف آفلاین (حداکثر ۴۰۰ تغییر و ۱.۴ مگابایت در هر بسته) با پاک‌سازی فوری هر بسته موفق از صف محلی، نوار پیشرفت زنده، تلاش مجدد خودکار و رفع خطای Invalid non-JSON response from sync endpoint',
      'بهینه‌سازی چشمگیر تراکنش همگام‌سازی PostgreSQL به پرس‌وجوهای گروهی پارامتری و بهینه‌سازی صف IndexedDB (حذف کلیدها و شمارش آنی بدون بازنویسی کل صف) و جلوگیری از سقوط خاموش خطاهای پروکسی به حالت آفلاین',
    ],
    changesEn: [
      'Offloaded large Excel workbook parsing to a dedicated Web Worker with fast sparse formula extraction and live sheet-by-sheet status to eliminate UI freezes and tab resets on 20,000+ row files',
      'Added fast sampled Step 3 preview (< 1s) and automatic size/row-bounded chunked commits with exponential-backoff retry and live progress bars for massive spreadsheets',
      'Upgraded offline sync to push size-and-count bounded batches (<= 400 mutations & <= 1.4 MB) with immediate per-batch queue persistence, auto-retry, live progress bar, and localized proxy error reporting',
      'Refactored PostgreSQL sync transactions into bulk parameterized UNNEST queries, optimized IndexedDB queue operations from O(N^2) to O(N)/O(batch), and stopped non-JSON HTTP proxy errors from silently triggering offline fallback',
    ],
  },
  {
    version: '2.26.2',
    buildId: '2026.06.15-3',
    releasedAt: '2026-06-15',
    titleFa: 'یکسان‌سازی نام رسمی «سمان | سامانه مدیریت انبارهای نیروگاهی» در سراسر برنامه و تاریخچه نسخه‌ها',
    titleEn: 'Standardized Official Branding «سمان | سامانه مدیریت انبارهای نیروگاهی» Across App UI, Metadata, Print Headers & Release History',
    changesFa: [
      'اصلاح عنوان HTML و متادیتای OpenGraph صفحه به قالب رسمی «سمان | سامانه مدیریت انبارهای نیروگاهی» و بازنویسی توضیحات متا بر مبنای نام دقیق سامانه',
      'یکسان‌سازی تیتر و معرفی عمومی صفحه ورود و سربرگ گزارش‌های چاپی با عبارت رسمی «سمان — سامانه مدیریت انبارهای نیروگاهی» و حذف عبارت‌های جایگزین',
      'اصلاح عبارت‌های غیرهمسان قدیمی در تاریخچه تغییرات نسخه‌های پیشین به نام رسمی «سامانه مدیریت انبارهای نیروگاهی»',
    ],
    changesEn: [
      'Standardized HTML document title and OpenGraph metadata to "سمان | سامانه مدیریت انبارهای نیروگاهی"',
      'Aligned the public sign-in landing introduction and printable report header with the official "سمان — سامانه مدیریت انبارهای نیروگاهی" title',
      'Corrected legacy naming variations across previous changelog entries for full consistency',
    ],
  },
  {
    version: '2.26.1',
    buildId: '2026.06.15-2',
    releasedAt: '2026-06-15',
    titleFa: 'ساده‌سازی غیرفنی بخش «پشتیبان‌گیری و بازیابی» برای کاربران عادی و حفظ جزئیات فنی ویژه مدیر ارشد',
    titleEn: 'Role-Aware Simplification of Backup & Restore Storage Status (Plain Copy for Regular Users, Technical Diagnostics for Superuser)',
    changesFa: [
      'بازنویسی تیتر و توضیحات بخش «حفاظت خودکار از اطلاعات پروژه و ذخیره‌سازی امن روی دستگاه» به زبان ساده فارسی و حذف نام‌های داخلی و اصطلاحات فنی (مانند samaan_project_<id>، IndexedDB، OPFS، AES-GCM و localStorage) برای خوانایی بهتر',
      'تفکیک نمایش وضعیت لایه‌های ذخیره‌سازی، توضیحات پشتیبان‌گیری ۱۵ دقیقه‌ای و فهرست نسخه‌های ذخیره‌شده بر اساس نقش کاربر: نمایش ساده و شفاف برای کاربران عادی، و حفظ جزئیات فنی لایه‌ها، نام فایل‌های رمزنگاری‌شده و دکمه بازیابی مستقیم از آینه OPFS به‌صورت اختصاصی برای مدیر ارشد سامانه',
    ],
    changesEn: [
      'Rewrote the Project Data Protection heading and description in Backup & Restore into clear, non-technical language without internal database or browser API identifiers',
      'Applied role-aware visibility across storage status tiles, 15-minute backup descriptions, and local snapshot rows: plain human-readable labels for regular users, while keeping technical storage diagnostics, encrypted mirror filenames, and OPFS recovery exclusively for the Superuser',
    ],
  },
  {
    version: '2.26.0',
    buildId: '2026.06.15-1',
    releasedAt: '2026-06-15',
    titleFa: 'معرفی عمومی سامانه سمان در صفحه ورود، پارامتر پویا TYPE در پیامک OTP سامانه sms.ir و حذف پروژه‌های پیش‌فرض نمونه MD1، MD2 و MD3',
    titleEn: 'Public Platform Overview on Landing/Login Page, Dynamic sms.ir Verify API TYPE Parameter & Removal of Legacy Default Placeholder Projects',
    changesFa: [
      'به‌روزرسانی عنوان HTML صفحه به «سمان | سامانه مدیریت انبارهای نیروگاهی» و افزودن بخش معرفی رسمی و عمومی «سمان» در کنار فرم ورود (قابل مشاهده بدون نیاز به ورود به حساب کاربری) شامل معرفی خدمات واقعی سامانه بدون هیچ عبارت آزمایشی یا در حال ساخت',
      'افزودن Enum و نگاشت دقیق پارامتر پویا TYPE برای ارسال پیامک الگوی sms.ir (POST https://api.sms.ir/v1/send/verify) همراه با پارامتر CODE برای ۷ عملیات استاندارد (ثبتنام، ورود، تغییر رمز، بازیابی رمز، تغییر شماره، عملیات حساس و دعوتنامه) جهت حفظ پیامک در یک صفحه استاندارد ۷۰ کاراکتری فارسی',
      'حذف کامل ۳ پروژه پیش‌فرض نمونه (MD1-DEFAULT، MD2-DEFAULT و MD3-DEFAULT) از بذرگذاری سرور، پایگاه‌داده، موتور آفلاین کلاینت و فهرست ثبت‌نام، و حفظ پروژه نکا به‌عنوان پروژه پیش‌فرض فعال',
    ],
    changesEn: [
      'Updated the HTML page title to "سمان | سامانه مدیریت انبارهای نیروگاهی" and added a formal, publicly visible introduction and real services overview alongside the sign-in panel without requiring authentication',
      'Added a strict SmsOtpActionType enum and short Persian TYPE label mapping for the sms.ir Verify API (sending both TYPE and CODE parameters across all 7 OTP action types to stay within a single 70-character Persian SMS page)',
      'Removed the 3 legacy placeholder default projects from MD1, MD2, and MD3 across PostgreSQL seeding, JSON registry, offline client storage, and registration catalog while retaining the built-in Neka project',
    ],
  },
  {
    version: '2.25.0',
    buildId: '2026.06.14-1',
    releasedAt: '2026-06-14',
    titleFa: 'پروژه پیش‌فرض نکا با ۶ فرم اختصاصی ایزوله، فیلدهای شماره ابتدا و انتهای کابل در جزئیات تجهیزات و رفع باگ‌های داشبورد و کسری',
    titleEn: 'Built-in Neka Project with 6 Isolated Official Forms, Cable Start/End Fields in Detailed Equipment & Dashboard/Shortage Bug Fixes',
    changesFa: [
      'رفع باگ‌های داشبورد و جزئیات تجهیزات: حذف کارت تکراری «اقلام آسیب‌دیده ثبت‌شده» از داشبورد تحلیلی و اصلاح عبارت «دارای کسری و یا آسیب» در نوار خلاصه ثبت جزئیات تجهیزات به «دارای کسری:»',
      'افزودن فیلدهای اختیاری «شماره ابتدا» و «شماره انتها» در پنجره‌های ثبت و ویرایش جزئیات تجهیزات (با ذخیره‌سازی کامل سرور و آفلاین) که به‌محض تشخیص خودکار یا تایپ عبارت «Cable» یا «کابل» در کادر «شرح کلی» به‌طور خودکار نمایان می‌شوند',
      'افزودن پروژه پیش‌فرض «نکا» (کد NEKA، شماره قرارداد 1401-430-1-027، مخفف نیروگاه NK به‌صورت پیشوند) زیرمجموعه کارفرمای مپنا توسعه یک (MD1) به‌طور یکپارچه در سرور PostgreSQL و موتور آفلاین کلاینت',
      'پیاده‌سازی ۶ فرم رسمی اختصاصی پروژه نکا با ایزوله‌سازی ۱۰۰ درصدی (بدون هیچ‌گونه نمایش یا اثرگذاری در سایر پروژه‌ها و کارفرماها): برچسب انبارش کالا (MD1EX-FQP02/16-01 با ردیف‌های Quantity، (FOR CABLE)START و END)، دعوتنامه OPI (MD1EX-FQP02/02-03-NK با دو لوگو و ۵ ستون امضای تفکیک‌شده)، رسید مصرف مستقیم کالا (MD1EX-FQP02/11-04-NK)، صورتجلسه ورود به کارگاه (MD1EX-FQP02/15-01-02-NK با شماره مجوز حراست، حذف کاربرد کالا و بخش امضاهای نکا)، صورتجلسه OPI (MD1EX-FQP02/06-03-NK) و گزارش مغایرت MER (MD1EX-FQP02/12-04-NK)',
    ],
    changesEn: [
      'Fixed Dashboard and Detailed Equipment bugs: removed the duplicate "Recorded Damaged Items" card from Dashboard and renamed the Detailed Equipment summary label from "With Shortage / Damage" to "With Shortage:" ("دارای کسری:")',
      'Added optional Cable Start No. ("شماره ابتدا") and Cable End No. ("شماره انتها") inputs in both Create and Edit Detailed Equipment modals (persisted on server and offline engine), automatically shown whenever General Description is inferred or entered as "Cable" or "کابل"',
      'Seeded the built-in Neka ("نکا") default project under MAPNA MD1 (contractRef 1401-430-1-027, prefix plant abbreviation NK, code NEKA) across both PostgreSQL/JSON server and client offline engine',
      'Implemented 6 strictly isolated Neka-only official forms (never exposed in any other project or employer): Storage Label (MD1EX-FQP02/16-01 with Quantity, (FOR CABLE)START & END), OPI Invitation (MD1EX-FQP02/02-03-NK with dual logos & 5 separated signature columns), Direct Consumption Receipt (MD1EX-FQP02/11-04-NK), Site Entry Minutes (MD1EX-FQP02/15-01-02-NK with Security Permit No., no Goods Usage & Neka signatory block), OPI Minutes (MD1EX-FQP02/06-03-NK), and Material Exceptions Report (MD1EX-FQP02/12-04-NK)',
    ],
  },
  {
    version: '2.24.0',
    buildId: '2026.06.13-1',
    releasedAt: '2026-06-13',
    titleFa: 'بسته استقرار تولیدی داکر (Docker) ویژه سرور ایرانی اوبونتو برای دامنه samaanapp.ir با پشتیبان‌گیری ساعتی رمزنگاری‌شده',
    titleEn: 'Production Ubuntu VPS Docker Deployment Package for https://samaanapp.ir with Nginx TLS & Hourly Encrypted Backups',
    changesFa: [
      'آماده‌سازی کامل سرور Express و بیلد Vite PWA برای استقرار روی دامنه اصلی https://samaanapp.ir با فعال‌سازی trust proxy، هدرهای امنیتی تولیدی، خاموش‌سازی ایمن کانتینر (SIGTERM/SIGINT)، جداسازی کامل Vite در محیط تولید و خودمیزبان‌سازی ۱۰۰ درصدی Workbox، فونت‌های @fontsource و آیکون‌ها بدون هیچ آدرس خارجی (و عدم کش مسیرهای /api/* و app-version.json)',
      'ساخت Dockerfile چندمرحله‌ای بر پایه Node 20 Alpine (بدون Prisma و بدون دانلود باینری خارجی) برای کامپایل همزمان React PWA و باندل سرور Express با esbuild، اجرا با کاربر غیرریشه (non-root)، پوشه قابل‌نوشتن /app/uploads و HEALTHCHECK داخلی روی /api/health همراه با فایل .dockerignore بهینه',
      'ایجاد docker-compose.yml چهارسرویسی روی شبکه خصوصی samaan_internal شامل postgres:16-alpine بدون بازکردن پورت عمومی ۵۴۳۲، سرویس app متصل به حجم پایدار samaan_uploads، سرویس nginx:1.27-alpine با پیکربندی‌های samaanapp-http-init.conf (تایید Certbot) و samaanapp-https.conf (TLS، HSTS، محدودیت آپلود ۲۵ مگابایت، ریدایرکت ۳۰۱ از www و حذف کش پروکسی روی API و نسخه)',
      'افزودن سرویس پشتیبان‌گیری ساعتی (Dockerfile.backup و scripts/backup-hourly.sh) با اجرای کران رأس هر ساعت برای pg_dump و آرشیو /app/uploads با رمزنگاری AES-256-CBC PBKDF2 و نگهداری ۷ روزه ساعتی و ۳۰ روزه روزانه، همراه با اسکریپت تعاملی بازیابی ایمن scripts/restore-backup.sh و فایل کامل .env.example',
    ],
    changesEn: [
      'Prepared Express server.ts and Vite PWA build for root domain https://samaanapp.ir with trust proxy, production security headers, graceful SIGTERM/SIGINT shutdown, dev-only lazy Vite import, and 100% self-hosted Workbox, @fontsource fonts, and icons with strict NetworkOnly rules for /api/* and app-version.json',
      'Added multi-stage Node 20 Alpine Dockerfile (zero Prisma or external binary downloads) building both Vite React PWA and esbuild Express server bundle, running as a dedicated non-root user with writable /app/uploads, built-in /api/health HEALTHCHECK, and hardened .dockerignore',
      'Created 4-service docker-compose.yml on private samaan_internal network: internal-only postgres:16-alpine (port 5432 never exposed), app with persistent samaan_uploads volume, nginx:1.27-alpine with samaanapp-http-init.conf (Certbot ACME bootstrap) and samaanapp-https.conf (TLS 1.2/1.3, HSTS, 25M upload limit, www->apex 301 redirect, no proxy caching on /api/* and /app-version.json)',
      'Added hourly encrypted backup container (Dockerfile.backup + scripts/backup-hourly.sh) running every hour on minute 0 to dump PostgreSQL + /app/uploads, encrypt with OpenSSL AES-256-CBC PBKDF2, and enforce 7-day hourly / 30-day daily retention, plus interactive scripts/restore-backup.sh and complete .env.example',
    ],
  },
  {
    version: '2.23.0',
    buildId: '2026.06.12-1',
    releasedAt: '2026-06-12',
    titleFa: 'ارتقای موتور آفلاین کلاینت: پایگاه‌داده ایزوله هر پروژه، ذخیره‌سازی سه‌لایه رمزنگاری‌شده، پشتیبان ۱۵ دقیقه‌ای و حل تعارض دستی',
    titleEn: 'Client Offline Engine Upgrade: Per-Project Isolated DBs, 3-Layer Encrypted Multi-Storage, 15-Min Backups & Manual Conflict Diff Modal',
    changesFa: [
      'جایگزینی پایگاه‌داده مشترک قدیمی با پایگاه‌داده کاملاً ایزوله به ازای هر پروژه (samaan_project_<projectId> شامل کلکسیون‌ها، پیوست‌های باینری attachments_blobs، صف همگام‌سازی sync_queue و متادیتا) همراه با رجیستری سبک samaan_registry_db و مهاجرت خودکار داده‌های قبلی',
      'پیاده‌سازی موتور ذخیره‌سازی همزمان سه‌لایه (Multi-Method Storage) با درخواست حافظه ماندگار مرورگر (navigator.storage.persist): لایه اول IndexedDB ایزوله پروژه، لایه دوم آینه رمزنگاری‌شده AES-GCM روی فایل‌سیستم خصوصی OPFS (با کلید PBKDF2 مشتق از نشست کاربر و شناسه پروژه) و لایه سوم خلاصه متنی رمزنگاری‌شده زیر ۱.۵ مگابایت در localStorage به‌همراه Cache API اختصاصی پیوست‌ها و روال بازیابی خودکار از OPFS در صورت خرابی یا خالی شدن IndexedDB',
      'ارتقای پشتیبان‌گیری خودکار کلاینت به بازه ۱۵ دقیقه‌ای هوشمند (فقط در صورت تغییر داده‌ها پس از آخرین پشتیبان) با نگهداری تا ۲۴ نسخه چرخشی (۶ ساعت) به‌طور همزمان در IndexedDB و پوشه رمزنگاری‌شده OPFS همراه با پنل پایش سلامت سه‌لایه و بازیابی/دانلود تک‌کلیکی در صفحه پشتیبان‌گیری',
      'راه‌اندازی همگام‌سازی ایمن بدون بازنویسی خودکار هنگام اتصال مجدد به سرور: ایجاد اجباری نسخه پشتیبان امن پیش‌ازهمگام‌سازی (pre_sync) در OPFS و IndexedDB، نمایش پنجره تایید فارسی برای ارسال تغییرات، بارگذاری ابتدا‌یی پیوست‌های باینری آفلاین (POST /api/files/:projectId) و پنجره مقایسه کنارهم تعارض‌ها (ConflictDiffModal) با انتخاب نسخه سرور، نسخه من یا ترکیب دستی فیلدها',
    ],
    changesEn: [
      'Replaced the shared legacy bucket with per-project isolated IndexedDB databases (samaan_project_<projectId> with collections, attachments_blobs, sync_queue, and meta stores) paired with a lightweight samaan_registry_db and automatic legacy migration',
      'Implemented the simultaneous 3-layer MultiStorageManager with navigator.storage.persist(): Layer 1 project-isolated IndexedDB, Layer 2 AES-GCM encrypted OPFS mirror (PBKDF2 key derived from session secret + projectId), Layer 3 capped (< 1.5 MB) binary-free encrypted localStorage summary + per-project Cache API, and automatic integrity recovery from OPFS when IndexedDB is empty or corrupted',
      'Upgraded automated client-side backups to a dirty-checked 15-minute schedule retaining up to 24 rolling 6-hour encrypted snapshots across both IndexedDB and OPFS, displayed alongside a live 3-Layer Multi-Storage Health Panel with one-click download, restore, and OPFS mirror recovery in BackupView',
      'Implemented fail-safe reconnect sync without silent overwrites: creates a mandatory Pre-Sync Backup (pre_sync_<ts>.enc) in OPFS and IndexedDB, prompts for explicit confirmation before syncing, uploads queued offline binary attachments first (POST /api/files/:projectId), and opens the RTL side-by-side ConflictDiffModal for per-record or per-field conflict resolution',
    ],
  },
  {
    version: '2.22.0',
    buildId: '2026.06.11-1',
    releasedAt: '2026-06-11',
    titleFa: 'بازطراحی کامل احراز هویت، سطح دسترسی چندپروژه‌ای (RBAC)، کپچای آفلاین، پیامک OTP ایرانی و تایید دو مرحله‌ای TOTP',
    titleEn: 'Complete Auth, Multi-Project RBAC, Offline SVG CAPTCHA, Iranian Pattern SMS OTP & Offline TOTP 2FA Overhaul',
    changesFa: [
      'ایجاد جداول امنیتی app_users، user_project_access (رابطه چندبه‌چند با کلید اصلی ترکیبی و ایندکس‌های کاربری/پروژه‌ای)، sms_otps و auth_sessions در PostgreSQL همراه با پشتیبانی کامل از حالت JSON fallback و بذرگذاری مدیر ارشد سامانه (SUPERUSER) از متغیرهای محیطی بدون هیچ رمز ثابت در کد',
      'اعمال کنترل دسترسی اکید در سرور و رابط کاربری: فقط مدیر ارشد سامانه مجاز به ایجاد/ویرایش/حذف پروژه و کارفرما و تایید یا تخصیص پروژه به کاربران است؛ دسترسی کاربران عادی در تمام مسیرهای پروژه، فایل‌های پیوست و همگام‌سازی آفلاین به پروژه‌های مجاز محدود شده (خطای 403 برای پروژه‌های غیرمجاز) و در رابط کاربری برای کاربران تک‌پروژه‌ای بدون سوییچر (قفل‌شده) و برای کاربران چندپروژه‌ای به‌صورت سوییچر فقط‌خواندنی نمایش داده می‌شود',
      'راه‌اندازی کپچای تصویری آفلاین و خودمیزبان (svg-captcha) بدون نیاز به اینترنت بین‌الملل، سرویس پیامک الگو (Pattern SMS) سازگار با SMS.ir، کاوه‌نگار و حالت شبیه‌ساز توسعه (mock)، محدودسازی نرخ درخواست (بر اساس IP و شماره موبایل)، سرصفحه‌های امنیتی Helmet، CORS محدود به دامنه رسمی و کوکی نشست HttpOnly و SameSite=Strict',
      'افزودن احراز هویت دو مرحله‌ای آفلاین (Google Authenticator / Aegis) با تولید بارکد محلی و رمزنگاری کلید مخفی با AES-256-GCM، بازطراحی کامل صفحه ورود و ثبت‌نام دو زبانه‌/راست‌به‌چپ (ورود با رمز یا پیامک OTP + فرم ثبت‌نام با انتخاب کارفرما و چک‌باکس چندپروژه‌ای) و افزودن پنل تایید اشتراک و تخصیص چندپروژه‌ای در صفحه کاربران ویژه مدیر ارشد',
    ],
    changesEn: [
      'Added PostgreSQL security tables (app_users, M:N user_project_access with composite PK and indexes, sms_otps, auth_sessions) with full JSON fallback compatibility and env-driven SUPERUSER seeding with zero hardcoded passwords',
      'Enforced strict Superuser vs User multi-project RBAC across backend and UI: only Superusers can manage projects, employers, and user approvals; every project-scoped API, attachment download, and offline sync checks user_project_access (403 on unauthorized projects); regular users see a locked project badge when assigned 1 project and a read-only switcher when assigned 2+ projects',
      'Added self-hosted offline-proof SVG CAPTCHA (svg-captcha), Iranian Pattern SMS OTP adapter (mock, SMS.ir, Kavenegar), per-IP and per-phone rate limiting, Helmet security headers, strict CORS, and HttpOnly SameSite=Strict hashed session cookies',
      'Added offline TOTP 2FA (Google Authenticator / Aegis) with local QR generation and AES-256-GCM secret encryption, overhauled the RTL Persian Login & Registration AuthGate (Password/SMS OTP + dependent Employer/multi-project selection), and built the Superuser Subscription Approval & Multi-Project Access panel in UsersAuditView',
    ],
  },
  {
    version: '2.21.0',
    buildId: '2026.06.10-1',
    releasedAt: '2026-06-10',
    titleFa: 'مهاجرت سرور به پایگاه داده PostgreSQL، استخراج خودکار فایل‌های پیوست و همگام‌سازی ضدتعارض آفلاین',
    titleEn: 'PostgreSQL Persistence Migration (node-postgres), Disk Binary Attachment Extraction & Conflict-Aware Offline Sync',
    changesFa: [
      'مهاجرت کامل لایه ذخیره‌سازی سرور از فایل‌های محلی JSON به PostgreSQL با استفاده مستقیم از کتابخانه pg (بدون وابستگی به Prisma برای ساخت مطمئن Docker در داخل ایران) همراه با حفظ سازگاری کامل با تمام ۱۹ کلکسیون پروژه و جداسازی دقیق X-Samaan-Project و حالت جایگزین SAMAAN_STORAGE_MODE=postgres|json',
      'ایجاد جداول employers، projects (با رابطه اکید یک‌به‌چند و قید ON DELETE RESTRICT)، project_records (با قفل خوش‌بینانه version و ایندکس‌های بهینه) و global_logs، به‌همراه بذرگذاری خودکار ۳ کارفرمای پیش‌فرض و ۳ پروژه پیش‌فرض (یک پروژه به ازای هر کارفرمای پیش‌فرض مپنا) و ابزار مهاجرت یک‌باره و تکرارپذیر داده‌های JSON قدیمی با ثبت نشانگر دائمی json_migration_completed',
      'استخراج خودکار تصاویر اقلام، تصاویر نگله‌ها و فایل‌های اسکن امضاشده PDF/تصویر (تا سقف ۱۰ مگابایت) از Base64 درون دیتابیس به مسیر ایمن /app/uploads/<projectId>/<uuid>.<ext> و سرو آن‌ها از طریق مسیر احراز هویت‌شده GET /api/files/:projectId/:filename همراه با نمایشگرهای فرانت‌اند مبتنی بر fetch احراز هویت‌شده و مدیریت حافظه Blob URL',
      'افزودن مسیرهای تراکنشی همگام‌سازی آفلاین با تشخیص و حل تعارض نسخه (POST /api/sync/:projectId و POST /api/sync/:projectId/resolve) همراه با ثبت خودکار لاگ حسابرسی و تضمین انتظار کامل برای Commit پایگاه داده پیش از ارسال پاسخ موفق HTTP',
    ],
    changesEn: [
      'Migrated server persistence from local JSON files to PostgreSQL using node-postgres (pg) with zero Prisma binary downloads for Iran-ready Docker builds, preserving 100% compatibility across all 19 collections, X-Samaan-Project scoping, and SAMAAN_STORAGE_MODE=postgres|json fallback',
      'Added auto-migrated PostgreSQL schema (employers, strict 1:N projects with ON DELETE RESTRICT, versioned project_records JSONB with indexes, and global_logs), seeded default projects per built-in MAPNA employer, and added a one-time idempotent JSON-to-PostgreSQL importer guarded by a permanent json_migration_completed flag',
      'Added automatic Base64 binary attachment extraction (JPEG, PNG, WebP, PDF up to 10 MB) to /app/uploads/<projectId>/<uuid>.<ext>, authenticated project-scoped GET /api/files/:projectId/:filename with path-traversal confinement, and authenticated Blob URL media/scan viewers with URL.revokeObjectURL cleanup',
      'Implemented atomic transactional offline sync endpoints (POST /api/sync/:projectId and POST /api/sync/:projectId/resolve) with optimistic version conflict detection, audit logging, and awaited database commit guarantees before HTTP 2xx responses',
    ],
  },
  {
    version: '2.20.1',
    buildId: '2026.06.09-1',
    releasedAt: '2026-06-09',
    titleFa: 'رفع جامع باگ‌های دعوتنامه و صورتجلسه OPI، گزارش مغایرت MER، صورتجلسه ورود کالا، رسید مصرف مستقیم، حواله انبار و فیلتر محافظت چشم',
    titleEn: 'Comprehensive Bug Fixes Across OPI Invitation, Site Entry Minutes, OPI Minutes & MER, GCV, MIV & Light-Mode Eye Protection',
    changesFa: [
      'دعوتنامه گشایش بسته‌ها: مرتب‌سازی جدول انتخاب از جدیدترین به قدیمی‌ترین تاریخ ورود، پنهان‌سازی ستون‌های «شماره بسته خرید»، «جزیره» و «نوع بسته‌بندی»، و افزودن امکان تایپ دلخواه در کنار انتخاب‌های پیش‌فرض برای فیلد «مکان OPI»',
      'صورتجلسه ورود کالا (MD1EX-FQP02/15-01): مرتب‌سازی جدول از جدیدترین به قدیمی‌ترین تاریخ ورود، نمایش صرفاً ردیف‌های فاقد صورتجلسه ورود و حذف دکمه‌های فیلتر اضافی بالای صفحه، وسط‌چینی کامل سربرگ فرم و افزودن خطوط جداکننده دقیق میان Release Note/Arrival Notice، ردیف‌های اطلاعات سربرگ (با راست‌چینی کاربرد کالا، واحد، سیستم و جزیره) و کادر امضای انباردار، مدیر پروژه و توضیحات',
      'صورتجلسه گشایش و گزارش مغایرت (MD1EX-FQP02/06-03 و MER): حذف نقطه‌چین‌های بخش مغایرت و قرارگیری مرتب شماره MER کنار متن، رفع کامل باگ نمایش ردیف‌های سابقه صورتجلسه و MER در حالت پیش‌فرض، حذف فوری ردیف‌های صادرشده از مرحله اول بدون نیاز به جابه‌جایی صفحه، افزودن دکمه ویرایش به سابقه گزارش مغایرت و اصلاح محاسبه «مقدار دریافتی» در حالت «مغایرت / آسیب‌دیدگی» برابر با «تعداد مغایرت/کسری»',
      'رسید مصرف مستقیم (GCV)، حواله انبار (MIV) و محافظت چشم: حذف ستون MER از جدول انتخاب رسید مصرف و حذف قید یکسان‌بودن «ساب سیستم»، تثبیت شماره‌گذاری پیمانکاری حواله انبار صرفاً بر اساس «تحویل گیرنده» و افزودن کادر سفید استاندارد در پیش‌نمایش چاپ حواله (مشابه رسید مصرف)، و رفع کارکرد فیلتر نور آبی محافظت چشم در حالت روز',
    ],
    changesEn: [
      'OPI Invitation: Sorted picker table newest-to-oldest by arrival date, hid Purchase Package No., Island, and Package Type columns, and allowed free-text custom entry alongside default presets in OPI Location',
      'Site Entry Minutes (MD1EX-FQP02/15-01): Sorted picker newest-to-oldest, restricted picker strictly to rows without Site Entry Minutes while removing redundant top filter buttons, horizontally centered the sheet header block, and added crisp vertical/horizontal dividers across Release Note / Arrival Notice, right-aligned Goods Usage / Unit / System / Island cells, and the bottom Storekeeper / Contractor PM / Notes strip',
      'OPI Minutes & MER (MD1EX-FQP02/06-03 & MER): Removed dotted lines in the discrepancy clause and placed MER No. cleanly inline, fixed invisible default History rows for both OPI Minutes and MER tables, ensured issued invitations disappear immediately from Step 1 without navigating away, added an Edit button and edit workflow to MER History, and fixed Damaged MER Received Qty to equal Discrepant Qty instead of 0',
      'GCV, MIV & Eye Protection: Hid the MER column and removed the identical Sub-System constraint in GCV, hardened MIV contractor-coded numbering strictly from Receiver and wrapped MIV Print Preview in the standard white card frame matching GCV, and fixed the blue-light Eye Protection filter in Light Mode',
    ],
  },
  {
    version: '2.20.0',
    buildId: '2026.06.08-1',
    releasedAt: '2026-06-08',
    titleFa: 'فعال‌سازی و بازطراحی کامل نهمین و آخرین فرم رسمی مپنا توسعه یک: گزارش موازنه و کنترل مصرف مواد (MD1EX-FQP02/09-03)',
    titleEn: 'Activated & Redesigned Final 9th Built-in MD1 Form: Balance of Material Report (MD1EX-FQP02/09-03)',
    changesFa: [
      'فعال‌سازی کامل فرم رسمی «گزارش موازنه و کنترل مصرف مواد (MD1EX-FQP02/09-03)» به‌عنوان نهمین فرم پیش‌فرض مپنا توسعه یک (تکمیل ۹ از ۹ فرم عملیاتی)',
      'فیلتر و انتخاب پیشرفته اقلام از جزئیات تجهیزات، شماره‌گذاری خودکار اختصاصی پیمانکار (<نیروگاه>-<پیمانکار>-BMR-####)، فراخوانی خودکار Total MTO Qty از برآورد تجهیزات و قابلیت ورود دستی MTO و Total Erected Qty برای هر ردیف',
      'محاسبه خودکار بالانس مهندسی (Delivered − Returned − Erected/MTO) و همگام‌سازی خودکار ستون‌های «شماره بالانس متریال» و «وضعیت بالانس متریال» («اتمام» برای بالانس صفر و «بدهکار» برای مقادیر مثبت یا منفی) در جدول جزئیات تجهیزات',
      'چاپ رسمی A4 افقی منطبق با قالب MD1EX-FQP02/09-03 همراه با دکمه‌های Undo/Redo زنده پس از چاپ، آرشیو قابل ویرایش و حذف با آیکون‌های استاندارد، و ثبت اسکن امضاشده',
    ],
    changesEn: [
      'Activated and redesigned the 9th and final built-in MD1 form: Balance of Material Report (MD1EX-FQP02/09-03), completing 9 of 9 operational forms',
      'Added full Detailed Equipment filtering/selection, contractor-aware <PLANT>-<CONTRACTOR>-BMR-#### auto-numbering, automatic Total MTO Qty lookup from Material Estimation, and optional per-row MTO / Total Erected Qty inputs',
      'Implemented EPC material balance reconciliation (Delivered − Returned − Erected/MTO) with automatic Detailed Equipment sync for Material Balance No. and Balance Status ("اتمام" for zero, "بدهکار" for positive or negative)',
      'Added Landscape A4 official MD1EX-FQP02/09-03 print preview with post-print Undo/Redo, editable/deletable History archive with icon-only actions, and Signed Scan attachment manager',
    ],
  },
  {
    version: '2.19.0',
    buildId: '2026.06.07-1',
    releasedAt: '2026-06-07',
    titleFa: 'فرم‌های رسمی صورتجلسه ورود به کارگاه (MD1EX-FQP02/15-01) و ارجاع مازاد (MD1EX-FQP02/08-03)، ثبت تصویر و دوربین در کلی و جزئیات، پلاک راست‌به‌چپ و حذف دوطرفه با تأییدیه',
    titleEn: 'Official MD1 Site Entry Minutes (MD1EX-FQP02/15-01) & SMR (MD1EX-FQP02/08-03), Dual Photos + Live Camera, RTL Plate Entry & Bidirectional Cascade Delete',
    changesFa: [
      'فعال‌سازی و بازطراحی کامل هفتمین فرم پیش‌فرض مپنا توسعه یک: «صورتجلسه ورود کالا و تجهیزات به کارگاه (MD1EX-FQP02/15-01)» با فیلتر و انتخاب ردیف‌های ثبت کلی، انتخاب کاربرد کالا (کالای پروژه / تجهیز کارگاه / مصرف عمومی)، توضیحات اختیاری هر ردیف، همگام‌سازی خودکار «شماره صورتجلسه ورود انبار» و نشانگر وضعیت در جدول کلی تجهیزات، چاپ، Undo/Redo پس از چاپ و اسکن امضاشده',
      'فعال‌سازی و بازطراحی کامل هشتمین فرم پیش‌فرض مپنا توسعه یک: «فرم ارجاع قطعات، کالا و تجهیزات مازاد (MD1EX-FQP02/08-03)» با انتخاب انبار مقصد (کارفرما یا پیمانکار)، فیلتر پیشرفته جزئیات، اعتبارسنجی سقف مقدار واقعی، انتخاب دلیل عودت مشترک یا جداگانه برای هر ردیف، شماره‌گذاری خودکار پیمانکار (<نیروگاه>-<پیمانکار>-SMR-####)، چاپ رسمی، Undo/Redo پس از چاپ و اسکن امضاشده',
      'ارتقای ثبت کلی تجهیزات و ثبت پکینگ جدید: حذف ورودی دستی «شماره صورتجلسه ورود انبار»، افزودن ستون‌ها و فیلدهای «درخواست کننده»، «مدل وسیله نقلیه» (با لیست پیش‌فرض مرتب‌شده به ترتیب حروف الفبا) و «تعداد بسته»، اصلاح جهت تایپ و پرش خودکار پلاک خودرو از راست به چپ، و افزودن بارگذاری حداکثر ۲ تصویر همراه با دوربین برای هر پکینگ/نگله',
      'افزودن قابلیت گرفتن عکس مستقیم با دوربین دستگاه در هر دو بخش کلی و جزئیات تجهیزات، تأییدیه حذف دوطرفه بین کلی و جزئیات تجهیزات، و تکمیل خودکار مطمئن «Realised Note No.» از ستون Release Note در فرم رسید مصرف مستقیم کالا (GCV)',
    ],
    changesEn: [
      'Activated and redesigned the seventh built-in MD1 form: Site Entry Minutes (MD1EX-FQP02/15-01) with General Equipment filtering, goods usage selection, per-row remarks, automatic Warehouse Entry Minutes No. sync & row status badges in General Equipment, printing, post-print Undo/Redo, and signed scan archive',
      'Activated and redesigned the eighth built-in MD1 form: Surplus Material Return (MD1EX-FQP02/08-03) with Employer/Contractor warehouse selector, Detailed Equipment filtering, actualQty ceiling validation, shared or per-row return reason mode, automatic <PLANT>-<CONTRACTOR>-SMR-#### numbering, printing, post-print Undo/Redo, and signed scan archive',
      'Upgraded General Equipment & New Packing modal: removed manual Warehouse Entry Minutes No. input, added Requester, Vehicle Model (alphabetically sorted Persian presets), and Package Count fields/columns, refactored Iranian License Plate input to right-to-left typing/focus order, and added up to 2 photos + live camera capture per package',
      'Added live device camera capture to Detailed & General Equipment photo uploaders, bidirectional General ↔ Detailed cascade delete confirmations, and hardened GCV Realised Note No. auto-fill from General Equipment Release Note',
    ],
  },
  {
    version: '2.18.0',
    buildId: '2026.06.06-1',
    releasedAt: '2026-06-06',
    titleFa: 'رفع جامع ۱۸ باگ و بهینه‌سازی دقیق فرم‌های چاپی، ثبت جزئیات، دعوتنامه و صورتجلسه OPI، گزارش MER، رسید مصرف، حواله انبار و جایگزینی',
    titleEn: 'Comprehensive 18-Point Bug Fix & Print Form Precision Upgrade Across Detailed Equipment, OPI, MER, GCV, MIV & Substitution',
    changesFa: [
      'ثبت جزئیات تجهیزات: تغییر نام به «ثبت جزئیات آیتم»، نمایش پیش‌فرض ستون «کد کالا»، حذف کادر سبز فراخوانی خودکار و دکمه «تکمیل/جبران کسری»، کنترل هوشمند تعداد آیتم‌های اعلامی هر نگله (در حالت کم‌تر یا بیش‌تر)، و رفع کامل برچسب «دارای کسری» پس از تأمین مجدد همراه با ثبت خودکار «تأمین کسری پکینگ ...»',
      'دعوتنامه و صورتجلسه OPI و گزارش MER: محدودسازی «مکان OPI» به ۹ مکان استاندارد فارسی، هم‌راستایی دقیق ستون‌های زمان‌بندی و خطوط جداکننده در چاپ، اصلاح چک‌باکس‌ها و شماره‌گذاری مستقل MER از 0001، فارسی‌سازی جدول انتخاب اقلام MER و همگام‌سازی خودکار مغایرت، و تطبیق دعوتنامه‌های باز داشبورد با صورتجلسه‌های ثبت‌شده',
      'رسید مصرف مستقیم کالا (GCV): اعمال قید یکسان بودن ۷ فیلد کلیدی ردیف‌های انتخابی، اصلاح خطوط جداکننده و راست‌چینی سربرگ، و تصحیح ستون‌های PL/Package No.، Package Item و Tag No.',
      'حواله انبار (MIV) و فرم جایگزینی: افزودن دکمه‌های سریع «کل کارفرما» و «کل پیمانکار» در حواله، تک‌خطی کردن برچسب‌های سربرگ حواله، فیلتر بخش الف جایگزینی صرفاً برای اقلام حواله‌شده، نمایش واحد واقعی شمارش، گزینه‌های پیش‌فرض هزینه تأمین مجدد، ثبت مرحله‌ای حواله خروج پیش از تکمیل جایگزینی، یکسان‌سازی آیکون‌های سابقه در تمام فرم‌ها و تبدیل سراسری حروف «ي/ك» به «ی/ک»',
    ],
    changesEn: [
      'Detailed Equipment: Renamed to "ثبت جزئیات آیتم", exposed Item Code column by default, removed redundant auto-sync banner and shortage backfill button, enforced General package itemCount on both under-count and over-count, and cleanly cleared shortage badges upon reprocuration without double-counting',
      'OPI Invitation, OPI Minutes & MER: Restricted OPI Location to 9 standard Persian locations, aligned schedule dividers and full-height logo/meta borders, placed RTL checkboxes at line start, started MER numbering independently from 0001 with Persian picker headers and auto-synced Discrepancy, and synced Dashboard Open OPI Invitations against recorded OPI Minutes',
      'Direct Consumption Voucher (GCV): Enforced 7-field identical group constraint, aligned seamless header dividers, right-aligned metadata labels, and corrected PL/Package No., Package Item, and Tag No. bindings',
      'MIV & Substitution: Added one-click Full Employer / Full Contractor quantity buttons and single-line header labels in MIV, filtered Substitution Section A strictly to MIV-issued items, showed actual per-row counting units, added default cost bearer presets, required explicit Auto-MIV registration before completing Substitution, standardized icon-only History actions across all forms, and normalized all Persian ی/ک characters',
    ],
  },
  {
    version: '2.17.0',
    buildId: '2026.06.05-1',
    releasedAt: '2026-06-05',
    titleFa: 'فرم رسمی رسید مصرف مستقیم کالا (MD1EX-FQP02/11-03)، صورتجلسه گشایش و گزارش مغایرت MER هم‌زمان (MD1EX-FQP02/06-03 و MD1EX-FQP02/12-03) و رفع باگ‌های ثبت جزئیات',
    titleEn: 'Official MD1 Direct Consumption Voucher (GCV), OPI Minutes + Simultaneous Linked MER Forms & Detailed Equipment Fixes',
    changesFa: [
      'فعال‌سازی و بازطراحی کامل پنجمین فرم پیش‌فرض مپنا توسعه یک (MD1): «رسید مصرف مستقیم کالا (MD1EX-FQP02/11-03)» با فیلتر اقلام فاقد شماره رسید مصرف، دریافت اطلاعات خرید، تکمیل خودکار فیلدها از جزئیات و ثبت کلی، همگام‌سازی خودکار شماره و تعداد رسید مصرف، چاپ A4 افقی، Undo/Redo پس از چاپ و آرشیو اسکن امضاشده',
      'فعال‌سازی و بازطراحی کامل ششمین فرم پیش‌فرض مپنا توسعه یک (MD1): «صورتجلسه گشایش و بازرسی بسته‌ها (MD1EX-FQP02/06-03)» متصل به دعوتنامه‌های باز OPI با صدور و چاپ هم‌زمان «گزارش مغایرت، کسری و آسیب‌دیدگی (MD1EX-FQP02/12-03)» در صورت وجود کسری یا آسیب‌دیدگی و همگام‌سازی خودکار جدول جزئیات تجهیزات',
      'رفع باگ ثبت قلم جدید در جزئیات تجهیزات: استخراج خودکار «اندازه» از «شرح» با قابلیت ویرایش دستی و حذف هایلایت/متن نمونه فیلد «شرح کلی»',
      'رفع باگ مقدار اولیه اقلام جدید در جزئیات تجهیزات: ثبت خودکار «مقدار واقعی» و «موجودی کارفرما» برابر «مقدار پکینگ» و «موجودی پیمانکار» برابر صفر از لحظه ثبت',
    ],
    changesEn: [
      'Activated and redesigned the fifth built-in MAPNA MD1 default form: Not-Stored Goods Consumption Voucher (MD1EX-FQP02/11-03) with no-GCV filtering, procurement inputs, auto-filled header/items, Detailed table sync, Landscape A4 print, post-print Undo/Redo, and signed scan archive',
      'Activated and redesigned the sixth built-in MAPNA MD1 default form: OPI Minutes of Meeting (MD1EX-FQP02/06-03) linked to open OPI invitations with simultaneous conditional Material Exceptions Report (MD1EX-FQP02/12-03) issuance, mixed Portrait+Landscape printing, and full Detailed Equipment sync',
      'Fixed Detailed Equipment new-item modal: automatically infers Size from Description while keeping it editable, and removed placeholder highlight from General Description',
      'Fixed initial quantities for newly registered Detailed Equipment rows: Actual Qty and Employer Inventory immediately equal Packing Qty and Contractor Inventory equals 0',
    ],
  },
  {
    version: '2.16.2',
    buildId: '2026.06.04-1',
    releasedAt: '2026-06-04',
    titleFa: 'رفع باگ دعوتنامه‌های باز چندخطی، اصلاح دقیق فرم چاپی و مکان OPI، حذف بخش اضافی نتایج بازرسی، راست‌چین متن QA در تمام فرم‌ها و نمایش پیام اختیاری آپدیت پس از بازگشایی برنامه',
    titleEn: 'Multiline Open OPI Fix, Exact MD1 OPI Form Copy & Persian Locations, Removed Redundant OPI Results Tab, Universal Right-Aligned QA Notices & User-Confirmed Cold-Launch Updates',
    changesFa: [
      'رفع باگ بخش «دعوتنامه‌های باز» در داشبورد تحلیلی: پشتیبانی کامل از ردیف‌های جزئیات دارای چند شماره دعوتنامه زیرهم (چندخطی) و جلوگیری از نمایش اشتباه آن‌ها به‌عنوان دعوتنامه باز',
      'اصلاح لیست «مکان OPI» در بخش صدور دعوتنامه گشایش بسته‌ها جهت نمایش معادل فارسی نام انبارها بر اساس ۲۰ شرط استاندارد برچسب انبارش کالا (به‌جای کدهای خام محل نگهداری)',
      'اصلاح دقیق عبارات و چیدمان فرم چاپی دعوتنامه گشایش و بازرسی بسته‌ها مطابق فرم اصلی MD1: انتقال «OPI Invitation» به مرکز سربرگ و حذف «OPI Inspection Invitation»، بازگردانی عنوان دقیق «دعوتنامه گشایش و بازرسی بسته ها»، بازگردانی عبارت امضاء «تامین تجهیزات توسعه یک» و تکمیل خودکار ستون «Item No.» هنگام چاپ مجدد از سابقه فرم‌ها',
      'حذف کامل بخش اضافی «ثبت نتایج بازرسی (مقدار واقعی و آسیب‌دیده)» و موارد مرتبط با آن از بخش دعوتنامه گشایش بسته‌ها',
      'راست‌چین کردن قطعی عبارت «توجه: این فرم تحت کنترل واحد QA می‌باشد...» در تمام فرم‌های چاپی سامانه',
      'اصلاح مکانیزم بروزرسانی هنگام بسته بودن برنامه: باز شدن ابتدا با همان نسخه نصب‌شده روی سیستم کاربر، بررسی فوری نسخه جدید و نمایش پیغام بروزرسانی تا کاربر در صورت تمایل آن را آپدیت کند',
    ],
    changesEn: [
      'Fixed Dashboard "Open OPI Invitations" so Detailed rows containing multiple stacked (multiline) invitation numbers are properly matched and never falsely flagged as open',
      'Updated the "OPI Location" options in OPI Invitation issuance to strictly show Persian Warehouse equivalents mapped from the 20 Storage Label warehouse rules instead of raw storage location codes',
      'Restored exact official MD1EX-FQP02/02-03 wording and header layout: moved "OPI Invitation" to the center header (removing "OPI Inspection Invitation"), restored exact title "دعوتنامه گشایش و بازرسی بسته ها" and signatory label "تامین تجهیزات توسعه یک", and fixed blank "Item No." on History re-prints',
      'Removed the redundant "Record Inspection Results (Actual & Damaged)" tab and related handlers from OPI Invitation',
      'Enforced right-aligned RTL layout for the QA control notice across every printable form in the application',
      'Refined closed-app reopen updates: opens the currently installed version first without forced reload, immediately checks for updates, and prompts the user to update only if they choose to',
    ],
  },
  {
    version: '2.16.1',
    buildId: '2026.06.03-1',
    releasedAt: '2026-06-03',
    titleFa: 'رفع کامل حاشیه خاکستری چاپ، اصلاح خطوط و کادر فرم حواله، یکتایی سراسری شماره فرم‌ها، آرشیو اسکن امضاشده فرم‌ها و حذف ایمیل شخصی از رابط کاربری',
    titleEn: 'Eliminated Gray Print Borders & Tightened Margins, Fixed MIV Dividers/Footer/QA Alignment, Global Unique Form Numbering, Signed Form Scan Archive & Hidden Developer Email',
    changesFa: [
      'حذف کامل حاشیه خاکستری دور صفحه در چاپ تمامی فرم‌های فعلی و آینده (در هر دو حالت روشن و تاریک) و تنظیم حاشیه سفید استاندارد و متعادل ۸ میلی‌متری روی کاغذ',
      'اصلاح دقیق ساختار فرم حواله انبار (در هر دو بخش درخواست کالا و حواله خودکار جایگزینی): افزودن خطوط عمودی جداکننده میان «درخواست‌کننده» و «تحویل‌گیرنده» و میان فیلدهای سربرگ (شماره قرارداد، پیمانکار، سیستم/جزیره، واحد و شماره رسید)، افزودن کادر کامل دور بخش «رونوشت» و کد فرم پایین صفحه، و انتقال متن کنترل واحد QA به سمت راست',
      'اعمال یکتایی سراسری و قطعی شماره تمام فرم‌ها در سراسر پروژه به‌طوری که هیچ شماره فرمی در هیچ بخشی تکرار یا مجدداً استفاده نشود',
      'افزودن امکان اسکن مستقیم یا بارگذاری فایل اسکن امضاشده (PDF و تصویر) در سابقه تمام فرم‌های سامانه (به‌جز برچسب انبارش کالا) همراه با مشاهده فوری فایل با کلیک بر روی ردیف سابقه',
      'حذف کامل نمایش آدرس ایمیل شخصی از تمام بخش‌های رابط کاربری و ارسال خودکار و داخلی درخواست‌های فرم و گزارش خطا از طریق سرور برنامه',
    ],
    changesEn: [
      'Completely eliminated gray printed borders across all current and future forms (in both Light and Dark themes) and tightened safe print margins to a crisp 8mm pure-white frame',
      'Refined the official MIV sheet (shared by both MIV Issuance and Substitution Auto-MIV): added vertical dividers between Requester/Receiver and all 5 metadata strip cells, enclosed the bottom Copy/Form-Code footer in a solid black border, and right-aligned the QA control notice',
      'Enforced project-wide unique form document numbering across all form collections and Trash so assigned numbers can never be duplicated',
      'Added signed scan capture/upload (PDF/images up to 10 MB) and row-click viewer across Form History in every operational form section (except Storage Labels)',
      'Removed personal email visibility from all client UI screens and routed form requests and error reports internally via the backend',
    ],
  },
  {
    version: '2.16.0',
    buildId: '2026.06.02-1',
    releasedAt: '2026-06-02',
    titleFa: 'فرم رسمی دعوتنامه گشایش و بازرسی بسته‌ها (MD1EX-FQP02/02-03)، شماره بسته خرید در ثبت کلی و بخش دعوتنامه‌های باز در داشبورد',
    titleEn: 'Official MD1 OPI Invitation Form (MD1EX-FQP02/02-03), Purchase Package No. in General Equipment & Dashboard Open OPI Invitations',
    changesFa: [
      'فعال‌سازی و بازطراحی کامل چهارمین فرم پیش‌فرض کارفرمای مپنا توسعه یک (MD1): «دعوتنامه گشایش و بازرسی بسته‌ها (MD1EX-FQP02/02-03)» با قفل سایر کارفرماها تا زمان تعریف فرم',
      'گردش‌کار دو مرحله‌ای با فیلترهای پیشرفته مشابه جزئیات تجهیزات: انتخاب صرفاً ردیف‌های فاقد «شماره دعوتنامه OPI» از جدول ثبت کلی، تعیین زمان، تاریخ و مکان OPI و ثبت توضیحات اختیاری برای هر ردیف',
      'شماره‌گذاری خودکار دعوتنامه بر اساس مخفف نیروگاه و کد تأمین‌کننده (TU/ME/PS و اختصار دوحرفی)، تکمیل خودکار تمام ۲۰ فیلد فرم و ستون واحد (UOM) از نوع بسته‌بندی، همگام‌سازی خودکار شماره و تاریخ دعوتنامه در ثبت کلی، و فعال ماندن Undo/Redo حتی پس از چاپ',
      'افزودن ستون و فیلد «شماره بسته خرید» در جدول، ثبت، ویرایش، ویرایش گروهی و ورود اکسل بخش ثبت کلی تجهیزات',
      'افزودن بخش «دعوتنامه‌های باز» زیر «وضعیت محموله‌های در راه» در داشبورد جهت نمایش خودکار شماره و تاریخ دعوتنامه‌هایی که تمام ردیف‌های جزئیات پکینگ آن‌ها هنوز شماره دعوتنامه نگرفته‌اند',
    ],
    changesEn: [
      'Activated and redesigned the fourth built-in MAPNA MD1 default form: Package Opening & Inspection Invitation (MD1EX-FQP02/02-03), keeping other employers gated',
      'Built a 2-step workflow with Detailed-Equipment-grade filtering over General Equipment rows lacking an OPI Invitation No., schedule inputs (date, time, location), and optional per-row remarks',
      'Added automatic plant + supplier-coded numbering (TU/ME/PS or deterministic 2-letter code), full 20-rule auto-fill with UOM mapped from Package Type, automatic General Equipment syncing, and post-print Undo/Redo',
      'Added Purchase Package No. across General Equipment table, creation wizard, single/bulk edit, filters, and CSV/Excel import',
      'Added the "Open OPI Invitations" card directly beneath "In-Transit Pipeline" in Dashboard listing invitation numbers and dates whenever Detailed rows for a packing are not yet fully linked',
    ],
  },
  {
    version: '2.15.1',
    buildId: '2026.06.01-1',
    releasedAt: '2026-06-01',
    titleFa: 'حاشیه استاندارد چاپ در تمام فرم‌ها، رفع چاپ جایگزینی، یکپارچه‌سازی دکمه سابقه فرم‌ها، پاکسازی فرم حواله و یکسان‌سازی حواله خودکار جایگزینی',
    titleEn: 'Standard Print Safe Margins Across All Forms, Fixed Substitution Printing, Unified Form History Toggle, Cleaner MIV Step 2 & Auto-MIV Parity',
    changesFa: [
      'اعمال حاشیه خالی استاندارد (۱۲ میلی‌متر) در هنگام پرینت برای تمام فرم‌های فعلی و فرم‌های آینده سامانه جهت جلوگیری از لب‌به‌لب شدن فرم با لبه کاغذ در چاپ',
      'رفع کامل باگ چاپ در بخش جایگزینی: حذف چاپ اسکرین‌شات برنامه و چاپ تمیز و مجزای فرم جایگزینی (عمودی) و حواله خروج خودکار (افقی) با حاشیه استاندارد',
      'پاکسازی بخش اقلام حواله انبار: ساده شدن راهنمای کادر توضیحات به «توضیحات» و جایگزینی کادرهای شلوغ سربرگ (شماره رسید، واحد، سیستم/جزیره و...) با نوار خلاصه خودکار و بخش اختیاری جمع‌شونده',
      'افزودن دکمه یکپارچه «سابقه فرم‌ها» مشابه بخش جایگزینی در تمام فرم‌های عملیاتی فعلی و آینده جهت جابه‌جایی سریع میان ثبت فرم و سوابق ثبت‌شده',
      'اعمال دقیق قوانین شماره‌گذاری (<نیروگاه>-<پیمانکار>-MIV-####) و تمام ۱۳ ستون رسمی حواله انبار (شامل Tag No، Code No، شماره رسید و توضیحات چندخطی) برای حواله‌های خودکار صادرشده در بخش جایگزینی',
    ],
    changesEn: [
      'Applied standard 12mm safe print margins across all current and future forms so printed sheets never clip against paper edges',
      'Fixed Substitution printing: completely eliminated app-UI screenshot capture and isolated clean Portrait Substitution + Landscape auto-issued MIV sheets',
      'Cleaned up MIV Step 2: simplified Remark placeholder to "Remark" and replaced bulky always-visible header boxes with a compact auto-filled summary and collapsible optional overrides',
      'Added unified "Form History" mode toggle button matching Substitution across all current and future operational forms',
      'Applied exact MD1 MIV numbering (<PLANT>-<CONTRACTOR>-MIV-####) and all 13 official column rules (including Tag No., Code No., Receipt No., and stacked Remarks) to auto-issued MIVs in Substitution',
    ],
  },
  {
    version: '2.15.0',
    buildId: '2026.05.31-1',
    releasedAt: '2026-05-31',
    titleFa: 'فرم رسمی حواله انبار MD1 (MD1EX-FQP02/05-03)، قفل هوشمند فرم‌های تعریف‌نشده با سامانه درخواست توسعه‌دهنده و تنظیم خودکار ابعاد جداول چاپی',
    titleEn: 'Official MD1 MIV Form (MD1EX-FQP02/05-03), Strict Form Gating with Developer Request System & Auto-Fit Print Tables',
    changesFa: [
      'راه‌اندازی فرم رسمی «درخواست کالا از انبار و حواله انبار (MD1EX-FQP02/05-03)» به‌عنوان سومین فرم پیش‌فرض کارفرمای مپنا توسعه یک با فیلتر اقلام دارای موجودی (کارفرما و پیمانکار)، ورود صرفاً عددی تعداد با کنترل سقف موجودی، درج چندخطی توضیحات زیر توضیحات تجهیز، شماره‌گذاری خودکار پیمانکار (<نیروگاه>-<پیمانکار>-MIV-####)، صفحه‌بندی هوشمند «صفحه X از Y»، و فعال ماندن Undo/Redo حتی پس از چاپ',
      'اعمال قفل قطعی دسترسی فرم «جایگزینی» و «حواله انبار» برای کارفرماهایی که فرم آن‌ها در سامانه تعریف نشده است (مانند توسعه دو و توسعه سه)',
      'حذف کامل گزینه‌های «تعریف کارفرمای جدید» و «آپلود فرم» از سراسر نرم‌افزار و جایگزینی آن‌ها با سامانه رسمی ارسال درخواست و فایل فرم به توسعه‌دهنده (با قابلیت پیوست فایل، ذخیره، دانلود بسته درخواست و ارسال ایمیل)',
      'تنظیم خودکار عرض ستون‌ها و ارتفاع سطرها بر اساس محتوای واقعی در تمام فرم‌ها و گزارش‌های چاپی سامانه برای جلوگیری از بریدگی متن یا نمایش ناقص هنگام چاپ',
    ],
    changesEn: [
      'Launched the official MD1 Material Issue Voucher (MD1EX-FQP02/05-03) with combined Employer/Contractor in-stock filtering, strictly numeric quantity validation, stacked multiline Remarks beneath existing Equipment Notes, automatic contractor-coded numbering (<PLANT>-<CONTRACTOR>-MIV-####), multi-page "Page X of Y" pagination, and post-print Undo/Redo',
      'Enforced strict access locking for Substitution and MIV sections when not defined for the active employer (e.g. MD2 and MD3)',
      'Removed "Define New Employer" and "Upload Forms" across the entire application and replaced them with the official Developer Contact & Form Request workflow supporting file attachments, submission history, JSON bundle download, and email fallback',
      'Implemented dynamic content-proportional column widths and auto-fit row heights across all printable forms and reports',
    ],
  },
  {
    version: '2.14.0',
    buildId: '2026.05.30-1',
    releasedAt: '2026-05-30',
    titleFa: 'رفع چاپ PWA آیفون و تم سامسونگ، سامانه گزارش خطا و هنگ، مخفف نیروگاه، ویرایش/حذف کامل جایگزینی و تطبیق تأمین مجدد در جزئیات تجهیزات',
    titleEn: 'iOS PWA Printing & Samsung Theme Fix, Crash/Bug Reporting, Plant Abbreviation Numbering, Full Substitution Edit/Delete & Detailed Re-procurement Matching',
    changesFa: [
      'رفع کامل کار نکردن دکمه‌های چاپ در اپلیکیشن نصب‌شده روی آیفون (iOS Standalone PWA) با پیاده‌سازی موتور چاپ یکپارچه در تمام ۱۴ بخش چاپی برنامه و رفع مشکل سبز/تیره شدن حالت روز و شب در گوشی‌های اندرویدی سامسونگ (S21FE)',
      'افزودن مکانیزم جامع گزارش خطا و تشخیص خودکار هنگ/فریز و خطاهای اجرایی با ثبت محلی در حافظه، امکان دانلود فایل لاگ، ارسال مستقیم به سرور و فرم گزارش باگ توسط کاربر',
      'اصلاح دقیق مشخصات تماس، آدرس، کدپستی، تلفن و فکس کارفرماهای پیش‌فرض مپنا توسعه ۱، ۲ و ۳ با نمایش دوزبانه ارقام (فارسی در زبان فارسی و انگلیسی در انگلیسی)، قفل فقط‌خواندنی مشخصات کارفرماهای پیش‌فرض، یکسان‌سازی قوانین ورودی تماس و کش کامل لوگوها در حالت آفلاین',
      'افزودن فیلد اختیاری «مخفف نیروگاه» (۲ تا ۳ حرف انگلیسی) در راه‌اندازی اولیه و تنظیمات پروژه با قابلیت درج خودکار در ابتدای شماره فرم یا قبل از شماره عددی در سراسر فرم‌های عملیاتی و جایگزینی',
      'ارتقای بخش جایگزینی: رفع نمایش سابقه فرم بلافاصله پس از ثبت، افزودن Undo/Redo، ریست و بازگشت در مراحل انتخاب، افزودن ویرایش و حذف کامل با بازگردانی خودکار حواله و موجودی، اصلاح دقیق تیترهای واحد بخش الف و ب و همگام‌سازی هر دو بخش در جدول جزئیات',
      'حفظ نمایش چندخطی (زیرهم) متون در برچسب انبارش کالا، جداول و بازیابی فایل‌ها، انتقال «توضیحات تجهیز» به گروه مشخصات تجهیزات، افزودن «توضیحات کسری/مغایرت» پس از «وضعیت کسری/مغایرت»، محدودسازی وضعیت جایگزینی به «باز/بسته» و افزودن پنجره هوشمند تطبیق تأمین مجدد جایگزینی و کسری در ثبت جزئیات تجهیزات',
    ],
    changesEn: [
      'Fixed broken printing across all 14 print portals in iOS Standalone PWA and eliminated Android/Samsung S21FE light-mode forced-dark green tinting',
      'Added automatic crash, freeze, and runtime error diagnostic logging with local ring buffer, log file download, server upload, and user bug report modal',
      'Updated built-in MAPNA MD1/MD2/MD3 contact data with bilingual digits, strict read-only profile locks for built-in employers, unified Iranian phone rules, and offline logo caching',
      'Added optional 2–3 letter Power Plant Abbreviation in onboarding and Project Settings with configurable placement (prefix or before sequence number) across operational forms',
      'Upgraded Substitution workflow: immediate history display, Step 1 & Step 2 selection Undo/Redo/Reset/Back controls, full Edit & full-reversal Delete, exact Section A/B unit headings, and dual-section Detailed sync',
      'Preserved multiline line breaks across Storage Labels, tables, and imports; moved Equipment Notes to Specs group, added Shortage/Discrepancy Notes after MER Status, locked Substitution Status to Open/Closed, and added smart Re-procurement matching in Detailed Equipment',
    ],
  },
  {
    version: '2.13.0',
    buildId: '2026.05.29-1',
    releasedAt: '2026-05-29',
    titleFa: 'رفع فوری باگ قفل فرم‌ها هنگام تغییر کارفرما و بازطراحی کامل فرم جایگزینی (MD1EX-FQP02/10-03) با صدور خودکار حواله و چاپ هم‌زمان',
    titleEn: 'Fixed Immediate Form-Locking on Employer Switch & Redesigned MD1 Substitution Form (MD1EX-FQP02/10-03) with Automatic MIV Issuance and Simultaneous Printing',
    changesFa: [
      'رفع کامل باگ باز ماندن قفل فرم‌ها پس از تغییر کارفرمای پروژه در داخل نرم‌افزار؛ اعمال فوری قفل و دسترسی تمام ۹ بخش فرم‌ها در منوی کناری و صفحه فعال بلافاصله پس از تغییر کارفرما در هر دو حالت آنلاین و آفلاین',
      'فعال‌سازی و بازطراحی کامل دومین فرم پیش‌فرض کارفرمای «مپنا توسعه یک (MD1)» با عنوان «فرم درخواست تعویض و جایگزینی قطعات / تجهیزات (MD1EX-FQP02/10-03)» با حفظ قفل سایر کارفرماها تا زمان آپلود فرم اختصاصی',
      'طراحی گردش‌کار دو مرحله‌ای با فیلترهای پیشرفته مشابه جزئیات تجهیزات: مرحله ۱ انتخاب یک یا چند قلم نیازمند تعویض با تعداد صرفاً عددی، توضیحات اختصاصی هر ردیف، دلیل تعویض، تأمین‌کننده مجدد، هزینه، توضیحات اختیاری تأمین‌کننده و فوریت تأمین (پیش‌فرض عادی / اضطراری)',
      'مرحله ۲ فیلتر هوشمند صرفاً اقلام دارای موجودی (کارفرما یا پیمانکار)، کسر خودکار موجودی و صدور خودکار حواله خروج از انبار (MIV) با شماره‌گذاری استاندارد و شماره‌گذاری خودکار فرم جایگزینی بر اساس پیشوند تأمین‌کننده (TU/ME/PS و اختصار دوحرفی)',
      'پیاده‌سازی دقیق تمام ۲۹ فیلد رسمی فرم MD1EX-FQP02/10-03 و پنجره پیش‌نمایش و چاپ هم‌زمان فرم جایگزینی به همراه حواله خروج خودکار صادرشده در صفحات مجزا',
    ],
    changesEn: [
      'Fixed form locks staying open after switching the active project employer inside the app; sidebar and active operational views now immediately lock or unlock in both online and offline modes',
      'Activated and redesigned the second built-in MAPNA MD1 default form: Equipment/Parts Replacement & Substitution Request (MD1EX-FQP02/10-03), while keeping MD2/MD3/custom employers gated until upload',
      'Built a 2-step Detailed-Equipment-grade workflow: Step 1 selects original rows needing replacement with strictly numeric quantities, per-row notes, replacement reason, reprocurement party, cost, optional supplier notes, and urgency (default Normal / Urgent)',
      'Step 2 filters strictly to rows with available Employer or Contractor stock, automatically issues linked MIV warehouse issue voucher(s) with automatic stock deduction, and generates supplier-prefixed substitution numbers (TU/ME/PS or deterministic 2-letter prefix)',
      'Implemented all 29 official MD1EX-FQP02/10-03 fields and a simultaneous print preview & print portal outputting both the Substitution form and auto-issued MIV voucher(s) together',
    ],
  },
  {
    version: '2.12.0',
    buildId: '2026.05.28-1',
    releasedAt: '2026-05-28',
    titleFa: 'بازطراحی کامل بخش برچسب انبارش کالا (MD1EX-FQP02/14-01) برای مپنا توسعه یک، چاپ ۴عددی A4 و تغییر نام ستون توضیحات تجهیز',
    titleEn: 'Redesigned MD1 Storage Label (MD1EX-FQP02/14-01) with 4-Up A4 Printing, Smart 20-Rule Warehouse Detection & Equipment Notes Rename',
    changesFa: [
      'تغییر نام بخش «تعریف و آپلود فرم‌ها» به «آپلود و تعریف فرم‌ها» در سراسر سامانه و تغییر نام ستون «توضیحات کسری/مغایرت» به «توضیحات تجهیز» در جدول ثبت جزئیات تجهیزات',
      'فعال‌سازی فرم رسمی «برچسب انبارش کالا (MD1EX-FQP02/14-01)» به‌عنوان اولین فرم پیش‌فرض کارفرمای «مپنا توسعه یک (MD1)» با حفظ قفل سایر کارفرماها تا زمان آپلود فرم اختصاصی',
      'بازطراحی کامل بخش برچسب انبارش کالا با فیلترهای پیشرفته مشابه جزئیات تجهیزات (جستجو، انتخاب چند پکینگ، فیلتر شرطی و فیلتر ستونی اکسل) و امکان انتخاب ۱ تا هزاران ردیف',
      'چیدمان دقیق و استاندارد چاپ ۴ عدد برچسب با فاصله برش در هر برگه A4 برای هر تعداد ردیف انتخاب‌شده (از ۱ ردیف تا ۱۰۰۰ ردیف)',
      'تشخیص هوشمند فارسی نام انبار (Warehouse) بر اساس ۲۰ کد محل نگهداری (W1..W3، CA..CH، CR، Mapna، PR، S، Meco، Tuga، WNNC، SITE، WNNE) و پرکردن خودکار تمام فیلدهای رسمی فرم از داده‌های پروژه و جدول جزئیات',
    ],
    changesEn: [
      'Renamed "Define & Upload Forms" to "Upload & Define Forms" across the UI and renamed "Discrepancy/Shortage Notes" to "Equipment Notes" in Detailed Equipment',
      'Activated the official Storage Label (MD1EX-FQP02/14-01) as the first built-in default form for MAPNA MD1 while keeping other employers gated until upload',
      'Redesigned Storage Labels with Detailed-Equipment-grade filtering (search, multi-packing, custom AND/OR filters, Excel column filters) and multi-row / all-filtered selection',
      'Enforced strict 4-up A4 sheet printing (2×2 grid with cutting spacing) whether 1 row or 1,000 rows are selected',
      'Added automatic 20-rule Persian Warehouse detection from Storage Location and exact field binding for Project, Tag No., Description, SYSTEM (Sub-System), Package No. (Shipment/Package), Item No., Location, VENDOR, and Drum number',
    ],
  },
  {
    version: '2.11.0',
    buildId: '2026.05.27-3',
    releasedAt: '2026-05-27',
    titleFa: 'حذف فرم‌های پیش‌فرض قبلی و فعال‌سازی سیستم کنترل دسترسی ۹ بخش فرم‌ها بر اساس کارفرما و آپلود فرم',
    titleEn: 'Removed Legacy Default Forms & Added Per-Employer 9-Section Form Access Control and Upload-to-Unlock Flow',
    changesFa: [
      'حذف کامل فرم‌های پیش‌فرض قدیمی از سامانه و آماده‌سازی ساختار تمیز برای جایگزینی بخش‌به‌بخش فرم‌های جدید کارفرمای «مپنا توسعه یک (MD1)»',
      'اعمال قفل هوشمند روی هر ۹ بخش فرم‌های عملیاتی برای کارفرماهای «مپنا توسعه دو (MD2)»، «مپنا توسعه سه (MD3)»، کارفرماهای جدید و بخش‌های بدون فرم پیش‌فرض، همراه با نمایش پیام راهنما و لینک مستقیم به بخش «تعریف و آپلود فرم»',
      'افزودن جدول وضعیت ۹ بخش فرم‌ها در تب «تعریف و آپلود فرم‌ها» با امکان آپلود مستقیم فایل فرم برای هر بخش و فعال‌سازی فوری دسترسی آن بخش بلافاصله پس از بارگذاری',
      'اصلاح ذخیره‌سازی پایدار اتصال فرم‌های آپلودی به بخش‌های عملیاتی سامانه در سمت سرور و حالت آفلاین',
    ],
    changesEn: [
      'Purged all legacy built-in default forms and prepared a clean per-section registry for replacing MD1 default forms section by section',
      'Added per-employer access gating across all 9 operational form sections for MD2, MD3, custom employers, and unconfigured sections with guided prompts to Define & Upload Forms',
      'Added a 9-section status and direct upload matrix inside the Define & Upload Forms tab that immediately unlocks each section once its form is uploaded',
      'Fixed server and offline persistence of target section bindings and data sources for uploaded employer forms',
    ],
  },
  {
    version: '2.10.1',
    buildId: '2026.05.27-2',
    releasedAt: '2026-05-27',
    titleFa: 'بازطراحی جمع‌وجور صفحه اول برای موبایل، نمایش ورژن در پایین صفحه و قوانین اعتبارسنجی دقیق تعریف کارفرمای جدید',
    titleEn: 'Compact Mobile-First Onboarding, Footer Version Display & Strict New Employer Field Validation',
    changesFa: [
      'بازطراحی مدرن، جمع‌وجور و سازگار با نمایشگرهای کوچک برای بخش انتخاب کارفرما در صفحه اول با حذف آیکون‌های بزرگ اضافی',
      'نمایش ورژن فعلی نصب‌شده روی دستگاه در پایین صفحه اول به قالب «سمان — سامانه مدیریت انبارهای نیروگاهی ورژن #.#.#»',
      'اعمال قوانین دقیق اعتبارسنجی در فرم تعریف کارفرمای جدید: تلفن و فکس تک‌کادره با پیش‌شماره ثابت 98+، کد استان ۲ رقمی بدون صفر و شماره ۸ رقمی (پشتیبانی از اعداد فارسی و انگلیسی)، کدپستی دقیقاً ۱۰ رقمی، اعتبارسنجی استاندارد ایمیل، و بررسی فرمت رسمی نام کاربری اینستاگرام و لینکدین',
      'پاکسازی فرم تعریف کارفرما: حذف متن‌های نمونه (Placeholder)، حذف فیلد «نام لاتین کارفرما»، تغییر عنوان «عنوان کامل شرکت» به «عنوان کامل فارسی»، حذف توضیح قرارداد مرجع و خالی‌شدن مقدار پیش‌فرض زیرعنوان سیستم مدیریت',
    ],
    changesEn: [
      'Redesigned the first-screen employer picker into a sleek, compact, mobile-friendly layout without oversized icons',
      'Added active device version display in the first-screen footer',
      'Added strict optional validation in Define New Employer: unified +98 / ## / ######## single-box inputs for Phone and Fax (Persian & English digits, no leading zero in province code), 10-digit Postal Code, valid Email domain/TLD check, and official Instagram & LinkedIn username enforcement',
      'Cleaned up Employer Profile form: removed example placeholders, removed Latin Name field, renamed Full Company Title to Full Persian Title, removed contract-ref helper box, and cleared default Management System Subtitle',
    ],
  },
  {
    version: '2.10.0',
    buildId: '2026.05.27-1',
    releasedAt: '2026-05-27',
    titleFa: 'بازطراحی کامل بخش کارفرمایان با کارفرماهای پیش‌فرض مپنا، انتخاب کارفرما و پروژه در صفحه ورود و حذف بخش طراحی فرم',
    titleEn: 'Rebuilt Employers System with Built-in MAPNA Presets (MD1/MD2/MD3), Redesigned Onboarding & Form Designer Removal',
    changesFa: [
      'افزودن سه کارفرمای پیش‌فرض «مپنا توسعه یک (MD1)»، «مپنا توسعه دو (MD2)» و «مپنا توسعه سه (MD3)» با مشخصات کامل، کدپستی، فکس، پست الکترونیکی، شبکه‌های اجتماعی و لوگوی اختصاصی هر شرکت',
      'بازطراحی صفحه ورود و راه‌اندازی اولیه نرم‌افزار برای انتخاب مستقیم کارفرما از بین سه کارفرمای پیش‌فرض، ثبت نام پروژه (مثلاً «نیروگاه نکا») و کد / شماره قرارداد مرجع (اختیاری)',
      'افزودن گزینه «تعریف کارفرمای جدید» در صفحه ورود و بخش مدیریت پروژه‌ها با امکان بارگذاری لوگو و آپلود فرم اختصاصی برای کارفرمای جدید',
      'حذف کامل بخش اضافی «طراحی فرم» از سراسر نرم‌افزار با حفظ کامل قابلیت آپلود و پرکردن خودکار فرم‌های کارفرما',
    ],
    changesEn: [
      'Added three built-in default MAPNA employers (MD1, MD2, MD3) with full corporate metadata, contact details, social handles, and official PNG logos',
      'Redesigned initial setup and login flow to pick among the 3 built-in MAPNA employers, enter Project Name (e.g. Neka Power Plant), and set an optional Reference Contract Code',
      'Added "Define New Employer" workflow in both onboarding and Project Manager supporting custom logo upload and company form file upload',
      'Removed the redundant Form Designer across the entire application while keeping uploaded form auto-fill and printing intact',
    ],
  },
  {
    version: '2.9.2',
    buildId: '2026.05.26-1',
    releasedAt: '2026-05-26',
    titleFa: 'اصلاح کامل حالت روز و شب در اندروید و ارتقای سازگاری نصب در نسخه‌های جدید اندروید',
    titleEn: 'Fixed Android Light/Dark Mode Auto-Darkening & Modern Android PWA Compatibility',
    changesFa: [
      'رفع کامل مشکل سبز و سرمه‌ای ماندن صفحه در گوشی‌های اندرویدی هنگام تغییر حالت روز و شب؛ جلوگیری از وارونه‌سازی اجباری رنگ‌ها توسط مرورگر و سیستم‌عامل اندروید و همگام‌سازی لحظه‌ای رنگ نوار وضعیت با حالت روشن، تاریک و محافظ چشم',
      'به‌روزرسانی استاندارد فایل مانیفست وب‌اپلیکیشن (شناسه، محدوده اجرا، آیکون‌ها و هدرهای امنیتی) برای سازگاری کامل با نصب مستقیم مرورگر در نسخه‌های جدید اندروید و افزودن راهنمای نصب امن در اندروید',
    ],
    changesEn: [
      'Fixed Android Light/Dark mode turning green and navy instead of crisp white by enforcing only light / only dark color-scheme, forced-color-adjust: none, explicit body backgrounds, and dynamic theme-color meta syncing',
      'Upgraded Web App Manifest (scope-aligned id/start_url, prefer_related_applications: false, display_override, security headers) and added safe browser install guidance for modern Android devices',
    ],
  },
  {
    version: '2.9.1',
    buildId: '2026.05.25-1',
    releasedAt: '2026-05-25',
    titleFa: 'رفع مشکل ثابت ماندن آیکون وضعیت اینترنت و اصلاح پنجره راهنمای نصب در مرورگر سافاری',
    titleEn: 'Fixed Live Online/Offline Connectivity Indicator & Safari Install Guide Modal Positioning',
    changesFa: [
      'رفع کامل مشکل ثابت ماندن آیکون وضعیت اتصال روی حالت آفلاین؛ تفکیک تشخیص اتصال زنده اینترنت و میزبان برنامه از حالت اجرای محلی، افزایش پایداری بررسی خودکار اتصال و تغییر لحظه‌ای آیکون بین آنلاین و آفلاین',
      'اصلاح کامل موقعیت پنجره راهنمای نصب برنامه در مرورگر سافاری آیفون و آیپد با انتقال پنجره به لایه اصلی صفحه تا کل متن راهنما و دکمه «متوجه شدم» به‌صورت کامل و در مرکز صفحه نمایش داده شود',
    ],
    changesEn: [
      'Fixed connectivity status icon getting stuck in offline mode by separating live internet/host reachability from static API fallback and adding resilient automatic online/offline probing',
      'Fixed the iOS Safari installation guide modal rendering off-screen under the blurred top header by rendering it through a document.body portal centered within the full viewport',
    ],
  },
  {
    version: '2.9.0',
    buildId: '2026.05.24-1',
    releasedAt: '2026-05-24',
    titleFa: 'تشخیص خودکار وضعیت اتصال، ارتقای دستیار هوشمند، رفع هنگ بازیابی فایل و تاریخچه کامل نسخه‌ها از نسخه 1.0.0',
    titleEn: 'Automatic Connectivity Status, Upgraded Smart Assistant, Zero-Hang Import & Full Release History from v1.0.0',
    changesFa: [
      'تبدیل وضعیت آنلاین و آفلاین در نوار پایین به نشانگر کاملاً خودکار و غیرتعاملی با تشخیص لحظه‌ای اتصال اینترنت و سرور برنامه و تغییر خودکار آیکون',
      'ارتقای دستیار و تحلیل‌گر هوشمند انبار: اتصال آنلاین به هوش مصنوعی گوگل در سرور، عملکرد کامل و بدون خطای نشست در حالت آفلاین، و اصلاح دقیق پاسخ‌دهی پرسش مواد شیمیایی در آستانه انقضا',
      'رفع کامل هنگ و کندی هنگام تحلیل فایل‌های حجیم در مرحله تشخیص بخش‌های مقصد پشتیبان‌گیری و بازیابی با نمونه‌برداری هوشمند و کش الگوی ستون‌ها',
      'تضمین برابری قطعی تعداد، شماره سند و فهرست پکینگ‌های «دعوتنامه گشایش و بازرسی بسته‌ها» و «صورتجلسه گشایش و بازرسی بسته‌ها» هنگام ورود از فایل',
      'افزایش دقت شناسایی ستون‌ها و اسناد در بازیابی فایل: پشتیبانی از حروف عربی و کشیده، تفکیک فرمول‌های جمع در حواله و برگشتی، وراثت تاریخ ورود در رسید مصرف مستقیم، و جلوگیری از ثبت وضعیت‌ها یا تاریخ به‌جای شماره سند',
      'افزودن تاریخچه کامل تغییرات نرم‌افزار از نسخه 1.0.0 تا آخرین نسخه با قابلیت جستجو، انتخاب نسخه و مرتب‌سازی از جدیدترین یا از نسخه 1.0.0',
    ],
    changesEn: [
      'Converted the sidebar online/offline badge into a passive, automatic connectivity indicator tracking internet state and server reachability',
      'Upgraded Smart Warehouse Assistant with server-side Google Gemini integration online, seamless offline operation without session errors, and accurate chemical expiry responses',
      'Eliminated multi-minute freezes during Step 1 to Step 2 workbook analysis on large files via stratified sparse-column sampling and cached schema plans',
      'Enforced strict 1-to-1 parity between OPI Invitations and OPI Minutes (equal counts, identical numbers, and matching packing lists) on file import',
      'Hardened operational document extraction across Rules 1–7: Arabic/Kashida normalization, formula summand splitting, GCV arrivalDate fallback, and rejection of status/date values as document numbers',
      'Added full searchable and sortable version history from Version 1.0.0 through the latest release',
    ],
  },
  {
    version: '2.8.0',
    buildId: '2026.05.23-1',
    releasedAt: '2026-05-23',
    titleFa: 'پایداری کامل حالت آفلاین، صفحه‌بندی و همگام‌سازی دسته‌بندی‌ها و یکدست‌سازی زبان فارسی',
    titleEn: 'Rock-Solid Offline Stability, Paginated Cascading Categories & Clean Persian UI',
    changesFa: [
      'رفع کامل هنگ، صفحه سفید و توقف روی «در حال بارگذاری» در حالت آفلاین برای بخش‌های جایگزینی تجهیزات، گزارش موازنه و کنترل مصرف مواد، برچسب انبارش کالا، سطل بازیافت، کاربران و ثبت وقایع، و حذف و پاکسازی پایگاه داده',
      'همگام‌سازی خودکار تغییرات بخش دسته‌بندی‌ها با تمام جداول مرتبط نرم‌افزار، افزودن انتخاب تعداد ردیف در صفحه و تفکیک خودکار مقادیر چندخطی درون یک سلول به دسته‌های جداگانه',
      'جایگزینی عبارت «پایگاه داده» به‌جای «دیتابیس» در منو، حذف معادل‌های انگلیسی زائد از برچسب‌های فارسی، و حذف نوار اعلان مزاحم حالت آفلاین',
      'نمایش وضعیت منقضی در ستون «وضعیت / دسته‌بندی» جدول جزئیات برای مواد شیمیایی ناموجود منقضی‌شده بدون ایجاد هشدار در نوار هشدار اقلام دارای موجودی',
    ],
    changesEn: [
      'Fixed offline mode freezes and blank screens across Substitutions, Material Balance, Storage Labels, Recycle Bin, Users & Audit, and Database Purge',
      'Added automatic cascade updates from Categories to all linked tables, per-page pagination controls, and newline-aware multi-value category splitting during import',
      'Standardized Persian terminology across menus and labels and removed the intrusive offline banner',
      'Displayed expired status badge in the Detailed table for zero-stock expired chemicals without triggering in-stock warning banners',
    ],
  },
  {
    version: '2.7.0',
    buildId: '2026.05.22-1',
    releasedAt: '2026-05-22',
    titleFa: 'رفع کامل کندی عملیات انبار و فرم‌های شرکتی، همگام‌سازی هوشمند تغییرات فایل و ارتقای هشدارهای مواد شیمیایی',
    titleEn: 'Zero-Freeze Operations & Corporate Forms Studio, Smart Delta Import Sync & Chemical Alerts Upgrade',
    changesFa: [
      'رفع کامل هنگ و فریز در تمام ۹ بخش «عملیات انبار» و بخش «کارفرمایان و فرم‌های شرکتی» با بارگذاری سبک، کش مدل فرم و بهینه‌سازی رندر',
      'اصلاح آپلود چندتایی لوگو در گالری لوگوهای کارفرما و اعمال استاندارد فرمت شماره تلفن ایران در تمام فرم‌ها',
      'اصلاح متن تنظیمات کلیدهای میانبر و افزودن شماره‌گذاری خودکار صفحات چاپی به‌صورت «صفحه: # از #»',
      'ارتقای بخش مواد شیمیایی داشبورد و جدول جزئیات: نمایش فقط اقلام دارای موجودی با تفکیک رنگی منقضی‌شده و در شرف انقضا، نوار هشدار فشرده و قابل بستن، تغییر نام «موجودی کارفرما» و دکمه‌های فیلتر سریع موجودی کارفرما و پیمانکار',
      'ادغام مدیریت فرم‌های عملیاتی و آپلودی در یک تب واحد با تشخیص هوشمند فرمول‌ها، انتخاب چندمنبعی داده‌ها، تشخیص بخش مقصد فرم و اصلاح کامل پیش‌نمایش چاپ عمودی و افقی',
      'ارتقای بازیابی فایل: استخراج چندمقداره و چندستونه اسناد عملیاتی و تشخیص هوشمند تغییرات هنگام بارگذاری مجدد فایل',
    ],
    changesEn: [
      'Eliminated freeze and lag across all 9 Warehouse Operations views and the Employers & Corporate Forms Studio via compact queries, model caching, and deferred rendering',
      'Fixed multi-select logo upload in Client Gallery and enforced Iranian phone number formatting across all phone inputs',
      'Cleaned up Keyboard Shortcuts settings copy and added automatic print page numbering (Page: # of #)',
      'Upgraded Chemical Expiration alerts in Dashboard and Detailed view: in-stock only, distinct expired vs. near-expiry colors, compact dismissible alert bar, Employer Stock rename, and quick stock filter buttons',
      'Unified Built-in & Uploaded Corporate Forms studio tab with formula detection, multi-source data binding, target operational section confirmation, and crisp Portrait/Landscape A4 preview',
      'Upgraded Backup & Restore import with multi-value & multi-column operational document extraction and Smart Re-Upload Delta Sync',
    ],
  },
  {
    version: '2.6.0',
    buildId: '2026.05.21-1',
    releasedAt: '2026-05-21',
    titleFa: 'اصلاح دستیار هوشمند، بازآرایی گروه‌بندی‌شده ستون‌های جزئیات تجهیزات و استخراج خودکار تاریخ مواد شیمیایی',
    titleEn: 'AI Assistant Fix, Grouped Detailed Table Columns & Chemical Date Auto-Extraction',
    changesFa: [
      'رفع خطای دستیار هوشمند در گزارش خلاصه پکینگ‌ها، محموله‌های در راه و وزن خالص و ناخالص',
      'بازآرایی کامل، نام‌گذاری فارسی شفاف و گروه‌بندی رنگی دوطبقه ستون‌های جدول ثبت جزئیات تجهیزات همراه با افزودن «تأمین مجدد جایگزین شده»، «تحویل گیرنده حواله» و «تحویل آورنده»',
      'اصلاح کامل فیلتر ستون «دسته‌بندی تخصصی قلم» جهت نمایش کاملاً یکدست فارسی در حالت فارسی و انگلیسی در حالت انگلیسی',
      'افزودن انتخاب صریح انبار مقصد برگشت متریال و فیلد «نام تحویل آورنده» در فرم ارجاع و ثبت خودکار «تحویل گیرنده» از حواله',
      'استخراج خودکار تاریخ تولید و تاریخ انقضای مواد شیمیایی به تقویم شمسی و میلادی از متن و توضیحات هنگام ورود فایل‌ها',
      'بازطراحی کامل ورود فایل در پشتیبان‌گیری به ویزارد ۳ مرحله‌ای با انتخاب دستی شیت‌ها و تشخیص چندبخش هم‌زمان درون یک شیت',
      'به‌روزرسانی فوری فهرست تغییرات در اعلان بروزرسانی برنامه همزمان با شناسایی نسخه جدید',
    ],
    changesEn: [
      'Fixed Smart AI Assistant summary, weight, packing, and transit queries with direct server-side routing',
      'Reorganized, renamed, and color-grouped Detailed Equipment table columns into clean 2-tier semantic headers',
      'Fixed Item Classification column filter to render strictly Persian labels in Persian mode and English labels in English mode',
      'Added explicit target warehouse selection and Returned By field in SMR, plus automatic Receiver sync from MIV',
      'Automatic extraction of Jalali and Gregorian chemical production & expiration dates during file import',
      'Redesigned Backup & Restore file import into a 3-step guided wizard supporting explicit sheet selection and multi-section detection',
      'Immediate remote changelog sync when Service Worker detects a new app release',
    ],
  },
  {
    version: '2.5.1',
    buildId: '2026.05.20-2',
    releasedAt: '2026-05-20',
    titleFa: 'بازطراحی کامل ظاهر مدرن، خلوت و کاربرپسند برنامه',
    titleEn: 'Modern Scandinavian-Industrial Visual Redesign',
    changesFa: [
      'بازطراحی کامل پالت رنگی روشن و تیره با کنتراست خوانا، سطوح مسطح مدرن و تفکیک بصری دقیق',
      'نوار شاخص‌های کلیدی یکپارچه در داشبورد با خطوط جداکننده ظریف و سلسله‌مراتب تایپوگرافی شفاف',
      'ساده‌سازی و خلوت‌سازی منوی کناری با داک فشرده تنظیمات سریع، آواتار کاربری و مسیر راهنمای صفحه در نوار بالا',
      'جایگزینی برچسب‌های شلوغ جداول با نشانگرهای نقطه‌ای مینیمال و ارتقای نمایش تصاویر اقلام تجهیزات',
    ],
    changesEn: [
      'Redesigned Light & Dark palettes with crisp hairline borders, balanced contrast, and refined deep-teal accent',
      'Unified single-elevation KPI metric strips in Dashboard with hairline dividers and crisp tabular figures',
      'Decluttered sidebar with a compact quick-controls icon dock, user avatar row, and top-bar breadcrumbs',
      'Replaced dense table status pills with calm minimal semantic dot indicators and polished photo thumbnails',
    ],
  },
  {
    version: '2.5.0',
    buildId: '2026.05.20-1',
    releasedAt: '2026-05-20',
    titleFa: 'تصویر اقلام تجهیزات و سامانه هوشمند اطلاع‌رسانی بروزرسانی',
    titleEn: 'Equipment Item Photos & Smart Non-Intrusive Update Center',
    changesFa: [
      'افزودن قابلیت اختصاص تصویر برای هر قلم در بخش ثبت جزئیات تجهیزات با پشتیبانی از کشیدن و رها کردن و پیش‌نمایش تمام‌صفحه',
      'افزودن سیستم اطلاع‌رسانی هوشمند بروزرسانی برنامه با نمایش فهرست تغییرات و انتخاب «بروزرسانی همین الان» یا «بعداً» بدون ایجاد مزاحمت هنگام کار',
      'تشخیص خودکار تغییرات چه در حین باز بودن برنامه و چه پس از بستن و باز کردن مجدد نرم‌افزار',
    ],
    changesEn: [
      'Added equipment photo attachment for Detailed items with Drag & Drop upload and full-screen lightbox preview',
      'Added non-intrusive app update notification with release notes and Update Now / Later choices',
      'Automatic update detection both while the app is open and upon closing and reopening',
    ],
  },
  {
    version: '2.4.0',
    buildId: '2026.05.12-1',
    releasedAt: '2026-05-12',
    titleFa: 'بازگردانی سراسری عملیات، صفحه‌بندی یکپارچه و بهینه‌سازی چاپ',
    titleEn: 'Universal Undo/Redo, Unified Pagination & Print Header Repetition',
    changesFa: [
      'پشتیبانی سراسری از دکمه‌های بازگردانی و انجام مجدد در تمام بخش‌های نرم‌افزار',
      'افزودن کنترل انتخاب تعداد ردیف در صفحه و دکمه «انتخاب صفحه» به تمام جداول برنامه',
      'تکرار خودکار تیتر ستون‌ها در بالای تمامی صفحات خروجی چاپگر',
      'بهبود نمایش دسته‌بندی تخصصی اقلام و بهینه‌سازی قوانین بازیابی سطل بازیافت',
    ],
    changesEn: [
      'Universal Undo/Redo (Ctrl+Z / Ctrl+Y) support across every section of the application',
      'Added rows-per-page selector and Select Page control across all data tables',
      'Automatic repeating table headers across all printed pages',
      'Strict language-matched specialized category labels and unified duplicate validation on Recycle Bin restore',
    ],
  },
  {
    version: '2.3.0',
    buildId: '2026.05.05-1',
    releasedAt: '2026-05-05',
    titleFa: 'مدیریت کارفرمایان، استودیوی فرم‌های شرکتی و برچسب انبارش کالا',
    titleEn: 'Employers Management, Corporate Forms Studio & Warehouse Storage Labels',
    changesFa: [
      'افزودن بخش «کارفرمایان و فرم‌های شرکتی» با قابلیت تعریف پروفایل کارفرما، گالری لوگوها و طراحی و آپلود قالب فرم‌های رسمی',
      'افزودن بخش «برچسب انبارش کالا» با تولید خودکار بارکد و کد دوبعدی، چاپ دسته‌ای و نمایش مشخصات پکینگ و محل نگهداری',
      'پشتیبانی از حالت محافظت چشم و فیلتر نور آبی در کنار حالت روشن و تیره',
    ],
    changesEn: [
      'Added Employers & Corporate Forms Studio with employer profiles, logo galleries, and custom form templates',
      'Added Warehouse Storage Labels with QR/barcode generation, batch printing, and location metadata',
      'Added Eye-Care warm filter alongside Light and Dark themes',
    ],
  },
  {
    version: '2.2.0',
    buildId: '2026.04.26-1',
    releasedAt: '2026-04-26',
    titleFa: 'مدیریت چندپروژه‌ای، کلیدهای میانبر و تصحیح املای هوشمند',
    titleEn: 'Multi-Project Workspace, Customizable Shortcuts & Bilingual Spellcheck',
    changesFa: [
      'افزودن مدیریت چندپروژه‌ای با پایگاه داده مستقل برای هر پروژه، جابه‌جایی سریع میان پروژه‌ها و تخصیص کارفرما',
      'افزودن سامانه کلیدهای میانبر قابل شخصی‌سازی برای ناوبری، جستجو، ثبت ردیف و عملیات سریع جداول',
      'افزودن بررسی و تصحیح هوشمند املای فارسی و انگلیسی با فرهنگ لغت تخصصی تجهیزات نیروگاهی',
    ],
    changesEn: [
      'Added multi-project workspace management with isolated databases, quick project switching, and employer binding',
      'Added customizable keyboard shortcuts for navigation, search, record entry, and table workflows',
      'Added smart Persian & English spellcheck with power-plant technical dictionary support',
    ],
  },
  {
    version: '2.1.0',
    buildId: '2026.04.18-1',
    releasedAt: '2026-04-18',
    titleFa: 'دستیار و تحلیل‌گر هوشمند انبار و جستجوی سراسری بین‌جدولی',
    titleEn: 'Smart Warehouse AI Assistant & Cross-Table Global Search',
    changesFa: [
      'افزودن دستیار و تحلیل‌گر هوشمند انبار برای پاسخ به پرسش‌های عملیاتی، تحلیل ریسک، گزارش موجودی سایزها و پرسش‌های سریع',
      'افزودن جستجوی سراسری در تمام جداول ثبت کلی، جزئیات، تجهیزات در راه و اسناد عملیاتی',
      'پشتیبانی از شناسایی هوشمند سایز و معادل‌سازی واحدهای فنی مانند اینچ و قطر اسمی در جستجو',
    ],
    changesEn: [
      'Introduced Smart Warehouse Assistant for operational Q&A, risk analysis, size/item lookup, and quick prompts',
      'Added global cross-table search across General, Detailed, In-Transit, and operational documents',
      'Added bilingual technical size equivalence (inches / DN) during warehouse item search',
    ],
  },
  {
    version: '2.0.0',
    buildId: '2026.04.10-1',
    releasedAt: '2026-04-10',
    titleFa: 'مجموعه جامع عملیات انبار، برآورد تجهیزات و انبارگردانی ادواری',
    titleEn: 'Complete 9-Module Warehouse Operations, MTO Estimates & Periodic Stocktake',
    changesFa: [
      'راه‌اندازی کامل ۹ بخش عملیات انبار شامل صورتجلسه ورود به کارگاه، دعوتنامه و صورتجلسه گشایش و بازرسی بسته‌ها، گزارش کسری و مغایرت، رسید مصرف مستقیم، حواله انبار، فرم ارجاع کالا، جایگزینی تجهیزات و گزارش موازنه و کنترل مصرف مواد',
      'اتصال خودکار و لحظه‌ای تمام اسناد عملیاتی به موجودی کارفرما و پیمانکار در جدول ثبت جزئیات تجهیزات',
      'افزودن بخش‌های برآورد تجهیزات، انبارگردانی و بازدید ادواری انبار با خروجی چاپی رسمی',
    ],
    changesEn: [
      'Launched all 9 Warehouse Operations modules: Site Entry, OPI Invitations & Minutes, OSDR/MER, GCV, MIV, SMR, Substitutions, and Material Balance',
      'Automatic real-time cross-linking between operational documents and Employer/Contractor stock in Detailed inventory',
      'Added Material Estimation (MTO), Stocktake, and Periodic Warehouse Inspection modules with print-ready reports',
    ],
  },
  {
    version: '1.5.0',
    buildId: '2026.03.24-1',
    releasedAt: '2026-03-24',
    titleFa: 'ردیابی محموله‌های در راه، سطل بازیافت امن و پشتیبان‌گیری و بازیابی',
    titleEn: 'In-Transit Tracking, Safe Recycle Bin & Backup / Restore Engine',
    changesFa: [
      'افزودن بخش «ثبت تجهیزات در راه» با تغییر وضعیت خودکار به «رسیده» پس از ثبت محموله در انبار',
      'افزودن سطل بازیافت با قابلیت بازیابی امن ردیف‌های حذف‌شده و جلوگیری از ثبت تکراری',
      'افزودن بخش پشتیبان‌گیری و بازیابی کامل با پشتیبانی از فایل‌های جدولی و اسنپ‌شات محلی',
    ],
    changesEn: [
      'Added In-Transit Equipment tracking with automatic arrival status synchronization once received on site',
      'Added Recycle Bin with safe restore and duplicate protection',
      'Added Backup & Restore center with spreadsheet import and local offline snapshots',
    ],
  },
  {
    version: '1.2.0',
    buildId: '2026.03.10-1',
    releasedAt: '2026-03-10',
    titleFa: 'داشبورد تحلیلی جامع، دسته‌بندی‌ها، تقویم شمسی و مدیریت کاربران',
    titleEn: 'Analytical Dashboard, Categories, Jalali/Gregorian Calendar & User Audit Logs',
    changesFa: [
      'افزودن داشبورد تحلیلی با نمودارهای تفکیک جزایر، تأمین‌کنندگان، آمار کسری و آسیب‌دیدگی و پایش مواد شیمیایی',
      'افزودن بخش مدیریت دسته‌بندی‌ها برای استانداردسازی جزیره، سیستم، واحد، محل نگهداری و واحد شمارش',
      'افزودن پشتیبانی کامل دوزبانه فارسی و انگلیسی و جابه‌جایی تقویم شمسی و میلادی در سراسر سامانه',
      'افزودن مدیریت کاربران، سطوح دسترسی و ثبت تاریخچه وقایع و تغییرات',
    ],
    changesEn: [
      'Added Analytical Dashboard with island/supplier breakdowns, shortage/damage metrics, and chemical monitoring',
      'Added Categories manager for islands, systems, units, storage locations, and counting units',
      'Added full bilingual Persian/English UI and Jalali/Gregorian calendar switching',
      'Added role-based user accounts and full activity audit logging',
    ],
  },
  {
    version: '1.0.0',
    buildId: '2026.02.25-1',
    releasedAt: '2026-02-25',
    titleFa: 'انتشار اولیه سمان — سامانه مدیریت انبارهای نیروگاهی',
    titleEn: 'Initial Release of SAMAAN Power Plant Warehouse Management System',
    changesFa: [
      'راه‌اندازی هسته اصلی سامانه شامل «ثبت کلی تجهیزات» و «ثبت جزئیات تجهیزات» با فیلترهای ستونی و مرتب‌سازی پیشرفته',
      'محاسبه خودکار کسری، موجودی انبار کارفرما، موجودی انبار پیمانکار و جمع موجودی سایت بر اساس فرمول‌های انبارداری نیروگاهی',
      'ارتباط هوشمند میان پکینگ لیست‌های ثبت کلی و اقلام ثبت جزئیات همراه با خروجی چاپی و جدولی',
      'پشتیبانی از ذخیره‌سازی محلی و اجرای وب‌اپلیکیشن پیش‌رونده برای استفاده در محیط کارگاهی',
    ],
    changesEn: [
      'Launched core General Manifest and Detailed Equipment Inventory tables with column filtering and sorting',
      'Automated power-plant stock formulas for shortages, Employer stock, Contractor stock, and total site stock',
      'Automatic linking between General packing lists and Detailed equipment rows with print and export outputs',
      'Added local offline persistence and Progressive Web App support for field operations',
    ],
  },
];

export function getLocalVersionPayload(): RemoteVersionPayload {
  return {
    version: APP_VERSION,
    buildId: APP_BUILD_ID,
    releasedAt: APP_RELEASED_AT,
    latestRelease: APP_CHANGELOG[0],
    changelog: APP_CHANGELOG,
  };
}

/**
 * Merges remote and local changelogs without losing historical releases down to v1.0.0.
 * Remote entries take precedence for matching version/buildId so fresh release notes always win.
 */
export function mergeChangelogs(
  remoteChangelog: AppReleaseNote[] | null | undefined,
  localChangelog: AppReleaseNote[] = APP_CHANGELOG,
): AppReleaseNote[] {
  const merged: AppReleaseNote[] = [];
  const seenKeys = new Set<string>();
  const addUnique = (items: AppReleaseNote[] | null | undefined) => {
    if (!Array.isArray(items)) return;
    for (const rel of items) {
      if (!rel || !rel.version) continue;
      const key = `${rel.version}|${rel.buildId || ''}`;
      const verKey = `ver:${rel.version}`;
      if (seenKeys.has(key) || seenKeys.has(verKey)) continue;
      seenKeys.add(key);
      seenKeys.add(verKey);
      merged.push(rel);
    }
  };
  addUnique(remoteChangelog);
  addUnique(localChangelog);
  return merged;
}

export function filterAndSortChangelog(
  changelog: AppReleaseNote[],
  options: {
    query?: string;
    versionFilter?: string;
    sortOrder?: 'newest' | 'oldest';
  } = {},
): AppReleaseNote[] {
  const { query = '', versionFilter = 'all', sortOrder = 'newest' } = options;
  const q = query.trim().toLowerCase();

  let list = changelog.filter((rel) => {
    if (versionFilter && versionFilter !== 'all' && rel.version !== versionFilter) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      rel.version,
      rel.releasedAt,
      rel.titleFa,
      rel.titleEn,
      ...(rel.changesFa || []),
      ...(rel.changesEn || []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  if (sortOrder === 'oldest') {
    list = [...list].reverse();
  }
  return list;
}

export interface UpdateEvaluationInput {
  currentBuildId: string;
  currentVersion: string;
  remotePayload?: RemoteVersionPayload | null;
  swNeedRefresh?: boolean;
  lastSeenBuildId?: string | null;
  deferredBuildId?: string | null;
  localChangelog?: AppReleaseNote[];
}

export type UpdateStatusMode = 'none' | 'live_update' | 'reopen_whats_new';

export interface UpdateEvaluationResult {
  mode: UpdateStatusMode;
  targetBuildId: string;
  targetVersion: string;
  isDeferred: boolean;
  shouldShowFloatingToast: boolean;
  shouldShowQuietBadge: boolean;
  releases: AppReleaseNote[];
}

export function collectReleasesSince(
  changelog: AppReleaseNote[],
  lastSeenBuildId: string | null | undefined,
): AppReleaseNote[] {
  if (!changelog || changelog.length === 0) return [];
  if (!lastSeenBuildId) return [changelog[0]];
  const collected: AppReleaseNote[] = [];
  for (const rel of changelog) {
    if (rel.buildId === lastSeenBuildId) break;
    collected.push(rel);
  }
  return collected.length > 0 ? collected : [changelog[0]];
}

export function evaluateAppUpdateState(input: UpdateEvaluationInput): UpdateEvaluationResult {
  const localChangelog = input.localChangelog && input.localChangelog.length > 0
    ? input.localChangelog
    : APP_CHANGELOG;

  const remote = input.remotePayload || null;
  const remoteDiffers = Boolean(remote && remote.buildId && remote.buildId !== input.currentBuildId);
  const swPending = Boolean(input.swNeedRefresh);

  // Case 1: Live update available while app is open (new server/build manifest OR waiting service worker)
  if (remoteDiffers || swPending) {
    const targetBuildId = remoteDiffers
      ? remote!.buildId
      : `${input.currentBuildId}:sw`;
    const targetVersion = remoteDiffers
      ? remote!.version
      : input.currentVersion;
    const sourceChangelog =
      remote && Array.isArray(remote.changelog) && remote.changelog.length > 0
        ? mergeChangelogs(remote.changelog, localChangelog)
        : remote?.latestRelease
          ? mergeChangelogs([remote.latestRelease], localChangelog)
          : localChangelog;

    const releases = collectReleasesSince(sourceChangelog, input.currentBuildId);
    const isDeferred = Boolean(input.deferredBuildId && input.deferredBuildId === targetBuildId);

    return {
      mode: 'live_update',
      targetBuildId,
      targetVersion,
      isDeferred,
      shouldShowFloatingToast: !isDeferred,
      shouldShowQuietBadge: true,
      releases,
    };
  }

  // Case 2: User closed and reopened the app after an update was deployed
  if (input.lastSeenBuildId && input.lastSeenBuildId !== input.currentBuildId) {
    const targetBuildId = input.currentBuildId;
    const isDeferred = Boolean(input.deferredBuildId && input.deferredBuildId === targetBuildId);
    const releases = collectReleasesSince(localChangelog, input.lastSeenBuildId);

    return {
      mode: 'reopen_whats_new',
      targetBuildId,
      targetVersion: input.currentVersion,
      isDeferred,
      shouldShowFloatingToast: !isDeferred,
      shouldShowQuietBadge: true,
      releases,
    };
  }

  return {
    mode: 'none',
    targetBuildId: input.currentBuildId,
    targetVersion: input.currentVersion,
    isDeferred: false,
    shouldShowFloatingToast: false,
    shouldShowQuietBadge: false,
    releases: [localChangelog[0]],
  };
}

export interface ColdLaunchUpdatePolicyInput {
  isColdLaunch: boolean;
  evaluation: Pick<UpdateEvaluationResult, 'mode' | 'shouldShowFloatingToast' | 'targetBuildId'>;
}

export interface ColdLaunchUpdatePolicy {
  shouldAutoReload: false;
  shouldClearDeferredOnBoot: boolean;
  shouldPromptUserToUpdate: boolean;
}

/**
 * Policy when an update is published while the app is closed and the user reopens it:
 * 1) Never auto-reload; always open the currently installed version first.
 * 2) Clear any prior session deferral on cold launch so the update prompt is shown freshly.
 * 3) Prompt the user to update only if they choose to click Update Now.
 */
export function resolveColdLaunchUpdatePolicy(
  input: ColdLaunchUpdatePolicyInput,
): ColdLaunchUpdatePolicy {
  return {
    shouldAutoReload: false,
    shouldClearDeferredOnBoot: input.isColdLaunch,
    shouldPromptUserToUpdate:
      input.evaluation.mode === 'live_update' && input.evaluation.shouldShowFloatingToast,
  };
}
