-- Al-Kafi Mauritania (الكافي) - Cloudflare D1 Schema

CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_level TEXT NOT NULL CHECK (app_level IN ('primary', 'college', 'lycee')),
  grade TEXT NOT NULL,
  stream TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  week_label TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  title_fr TEXT NOT NULL DEFAULT '',
  badge_char TEXT NOT NULL DEFAULT 'ك',
  html_body TEXT NOT NULL,
  html_body_fr TEXT NOT NULL DEFAULT '',
  interactive_json TEXT NOT NULL DEFAULT '{}',
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_lessons_public
  ON lessons (app_level, is_published, grade, stream, subject);

CREATE TABLE IF NOT EXISTS quizzes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lesson_id INTEGER REFERENCES lessons(id) ON DELETE CASCADE,
  app_level TEXT NOT NULL CHECK (app_level IN ('primary', 'college', 'lycee')),
  question_ar TEXT NOT NULL,
  question_fr TEXT NOT NULL DEFAULT '',
  options_json TEXT NOT NULL,
  correct_index INTEGER NOT NULL,
  explanation_ar TEXT NOT NULL DEFAULT '',
  explanation_fr TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_quizzes_lesson ON quizzes (lesson_id);

-- جاهزية مستقبلية للاشتراكات المحلية في موريتانيا (بنكيلي، السداد، مصرفي، كليك)
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_phone TEXT NOT NULL,
  app_level TEXT NOT NULL CHECK (app_level IN ('primary', 'college', 'lycee', 'all')),
  provider TEXT NOT NULL CHECK (provider IN ('bankily', 'sedad', 'masrvi', 'click')),
  transaction_ref TEXT NOT NULL DEFAULT '',
  amount_mru INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'expired', 'rejected')),
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- طلبات حذف الحساب (متطلب Google Play & Apple App Store)
CREATE TABLE IF NOT EXISTS deletion_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  identifier TEXT NOT NULL,
  app_level TEXT NOT NULL DEFAULT 'all',
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- حسابات أولياء الأمور والطلاب
CREATE TABLE IF NOT EXISTS parent_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER NOT NULL REFERENCES parent_accounts(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  age INTEGER NOT NULL,
  assigned_app_level TEXT NOT NULL CHECK (assigned_app_level IN ('primary', 'college', 'lycee')),
  assigned_grade TEXT NOT NULL,
  assigned_stream TEXT NOT NULL DEFAULT '',
  assessment_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
