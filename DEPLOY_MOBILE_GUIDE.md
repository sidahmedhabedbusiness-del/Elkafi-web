# دليل نشر منصة الكافي (من متصفح الهاتف) — Cloudflare & GitHub

## 1. إنشاء قاعدة بيانات Cloudflare D1
1. افتح لوحة تحكم Cloudflare من متصفح الهاتف واختر **Storage & Databases** > **D1 SQL Database**.
2. أنشئ قاعدة بيانات جديدة باسم `alkafi-db` وانسخ **Database ID**.
3. من تبويب **Console** داخل `alkafi-db`، انسخ محتوى `worker/schema.sql` ونفّذه، ثم نفّذ `worker/seed.sql` لإضافة الدروس التجريبية.

## 2. رفع ونشر الخادم (Cloudflare Worker)
1. ارفع مجلد المشروع إلى مستودع GitHub جديد (أو عبر محرر الويب في GitHub).
2. في Cloudflare اذهب إلى **Workers & Pages** > **Create** > **Workers** واربطه بمجلد `worker/` (أو الصق كود `worker/src/index.js` مباشرة في محرر Worker السريع).
3. في إعدادات الـ Worker:
   - **Bindings**: أضف ربط D1 باسم المتغير `DB` واختر `alkafi-db`.
   - **Variables and Secrets**: أضف متغيراً سرياً (Secret) باسم `ADMIN_TOKEN` وضع كلمة مرور قوية للوحة `/admin`.
   - **Domains & Routes**: اربط النطاق الفرعي `api.alkafi.com`.

## 3. نشر الواجهة الأمامية (Cloudflare Pages)
1. في **Workers & Pages** > **Create** > **Pages** > **Connect to Git** (أو **Direct Upload**).
2. اختر مجلد `pages/` (الذي يحتوي على `index.html`).
3. اربط النطاق الرئيسي `alkafi.com` (أو `alkafi.mr`).
4. بعد النشر، افتح تبويب **لوحة المطور** في الموقع، وأدخل `https://api.alkafi.com` ورمز `ADMIN_TOKEN` للاتصال المباشر بقاعدة البيانات.
