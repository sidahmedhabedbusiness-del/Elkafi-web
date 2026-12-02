const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Token",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}


async function hashPassword(password) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
  const toHex = (buf) => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
  return `pbkdf2$${toHex(salt)}$${toHex(bits)}`;
}

async function verifyPassword(password, stored) {
  if (!stored) return false;
  if (!stored.startsWith("pbkdf2$")) return timingSafeEqual(password, stored);
  const parts = stored.split("$");
  if (parts.length !== 3) return false;
  const salt = new Uint8Array(parts[1].match(/.{2}/g).map(h => parseInt(h, 16)));
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
  const computed = Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, "0")).join("");
  return timingSafeEqual(computed, parts[2]);
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isAdminAuthorized(request, env) {
  const expected = env.ADMIN_TOKEN;
  if (!expected) return false;
  const authHeader = request.headers.get("Authorization") || "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const customToken = (request.headers.get("X-Admin-Token") || "").trim();
  const provided = bearerToken || customToken;
  return timingSafeEqual(provided, expected);
}


async function sendTg(env, chatId, text, replyMarkup = null) {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const payload = { chat_id: chatId, text, parse_mode: "HTML" };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

async function answerCallback(env, callbackId, text = "") {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callback_query_id: callbackId, text })
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      // Health Check
      if (path === "/api/health" && request.method === "GET") {
        return json({
          ok: true,
          service: "alkafi-api",
          timestamp: new Date().toISOString(),
        });
      }

      // Public: List published lessons
      if (path === "/api/lessons" && request.method === "GET") {
        const app = url.searchParams.get("app");
        const grade = url.searchParams.get("grade");
        const stream = url.searchParams.get("stream");
        const subject = url.searchParams.get("subject");
        const q = url.searchParams.get("q");

        let sql = "SELECT * FROM lessons WHERE is_published = 1";
        const params = [];

        if (app && ["primary", "college", "lycee"].includes(app)) {
          sql += " AND app_level = ?";
          params.push(app);
        }
        if (grade) {
          sql += " AND grade = ?";
          params.push(grade);
        }
        if (stream) {
          sql += " AND stream LIKE ?";
          params.push(`%${stream}%`);
        }
        if (subject) {
          sql += " AND subject = ?";
          params.push(subject);
        }
        if (q) {
          sql += " AND (title LIKE ? OR title_fr LIKE ? OR subject LIKE ?)";
          params.push(`%${q}%`, `%${q}%`, `%${q}%`);
        }

        sql += " ORDER BY id DESC";
        const { results } = await env.DB.prepare(sql).bind(...params).all();
        return json({ ok: true, count: results.length, lessons: results });
      }

      // Public: Single lesson + quizzes
      const lessonMatch = path.match(/^\/api\/lessons\/(\d+)$/);
      if (lessonMatch && request.method === "GET") {
        const id = Number(lessonMatch[1]);
        const admin = isAdminAuthorized(request, env);
        const lesson = await env.DB.prepare(
          admin
            ? "SELECT * FROM lessons WHERE id = ?"
            : "SELECT * FROM lessons WHERE id = ? AND is_published = 1"
        )
          .bind(id)
          .first();

        if (!lesson) {
          return json({ ok: false, error: "Lesson not found" }, 404);
        }

        const { results: quizzes } = await env.DB.prepare(
          "SELECT * FROM quizzes WHERE lesson_id = ? ORDER BY id ASC"
        )
          .bind(id)
          .all();

        return json({ ok: true, lesson, quizzes });
      }

      // Public: Quizzes list
      if (path === "/api/quizzes" && request.method === "GET") {
        const lessonId = url.searchParams.get("lesson_id");
        const app = url.searchParams.get("app");
        let sql = "SELECT * FROM quizzes WHERE 1=1";
        const params = [];
        if (lessonId) {
          sql += " AND lesson_id = ?";
          params.push(Number(lessonId));
        }
        if (app && ["primary", "college", "lycee"].includes(app)) {
          sql += " AND app_level = ?";
          params.push(app);
        }
        sql += " ORDER BY id ASC";
        const { results } = await env.DB.prepare(sql).bind(...params).all();
        return json({ ok: true, quizzes: results });
      }

      // Public: Account Deletion Request (Play Store & App Store requirement)
      if (path === "/api/account-deletion" && request.method === "POST") {
        const body = await request.json();
        const identifier = (body.identifier || "").trim();
        const appLevel = (body.app_level || "all").trim();
        const reason = (body.reason || "").trim();

        if (!identifier) {
          return json({ ok: false, error: "Identifier is required" }, 400);
        }

        await env.DB.prepare(
          "INSERT INTO deletion_requests (identifier, app_level, reason) VALUES (?, ?, ?)"
        )
          .bind(identifier, appLevel, reason)
          .run();

        return json({
          ok: true,
          message: "Account deletion request received",
        });
      }

      // Public: Parent Account Registration + Student Track Assignment
      if (path === "/api/auth/register" && request.method === "POST") {
        const body = await request.json();
        const parentName = (body.parent_name || "").trim();
        const phone = (body.phone || "").trim();
        const password = (body.password || "").trim();
        const student = body.student || {};

        if (!parentName || !phone || !password || !student.student_name) {
          return json({ ok: false, error: "Missing required registration fields" }, 400);
        }

        const existing = await env.DB.prepare("SELECT id FROM parent_accounts WHERE phone = ?").bind(phone).first();
        if (existing) {
          return json({ ok: false, error: "Phone number already registered" }, 409);
        }

        const pwdHash = await hashPassword(password);
        const pInfo = await env.DB.prepare(
          "INSERT INTO parent_accounts (parent_name, phone, password_hash) VALUES (?, ?, ?)"
        ).bind(parentName, phone, pwdHash).run();

        const parentId = pInfo.meta.last_row_id;
        const sInfo = await env.DB.prepare(
          "INSERT INTO students (parent_id, student_name, age, assigned_app_level, assigned_grade, assigned_stream, assessment_json) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).bind(
          parentId,
          student.student_name,
          Number(student.age || 10),
          student.assigned_app_level || "primary",
          student.assigned_grade || "1AF",
          student.assigned_stream || "",
          JSON.stringify(student.assessment || {})
        ).run();

        return json({
          ok: true,
          parent: { id: parentId, parent_name: parentName, phone },
          student: { id: sInfo.meta.last_row_id, ...student }
        }, 201);
      }

      // Public: Parent Login
      if (path === "/api/auth/login" && request.method === "POST") {
        const body = await request.json();
        const phone = (body.phone || "").trim();
        const password = (body.password || "").trim();
        const row = await env.DB.prepare(
          "SELECT id, parent_name, phone, password_hash FROM parent_accounts WHERE phone = ?"
        ).bind(phone).first();
        if (!row || !(await verifyPassword(password, row.password_hash))) {
          return json({ ok: false, error: "Invalid phone or password" }, 401);
        }
        const parent = { id: row.id, parent_name: row.parent_name, phone: row.phone };
        const { results: students } = await env.DB.prepare(
          "SELECT * FROM students WHERE parent_id = ? ORDER BY id ASC"
        ).bind(parent.id).all();
        return json({ ok: true, parent, students });
      }

      // Public: Google Sign-In Verification
      if (path === "/api/auth/google" && request.method === "POST") {
        const body = await request.json();
        const idToken = (body.credential || "").trim();
        if (!idToken) return json({ ok: false, error: "Missing Google token" }, 400);

        const gRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
        if (!gRes.ok) return json({ ok: false, error: "Invalid Google token" }, 401);
        const gData = await gRes.json();
        if (env.GOOGLE_CLIENT_ID && gData.aud !== env.GOOGLE_CLIENT_ID) {
          return json({ ok: false, error: "Token audience mismatch" }, 401);
        }

        let parent = await env.DB.prepare(
          "SELECT id, parent_name, phone, email FROM parent_accounts WHERE google_id = ? OR email = ?"
        ).bind(gData.sub, gData.email || "").first();

        if (!parent) {
          const info = await env.DB.prepare(
            "INSERT INTO parent_accounts (parent_name, phone, password_hash, google_id, email) VALUES (?, ?, ?, ?, ?)"
          ).bind(gData.name || "ولي أمر", `google_${gData.sub.slice(0, 10)}`, "oauth", gData.sub, gData.email || "").run();
          parent = { id: info.meta.last_row_id, parent_name: gData.name || "ولي أمر", phone: "", email: gData.email || "" };
        }

        const { results: students } = await env.DB.prepare("SELECT * FROM students WHERE parent_id = ?").bind(parent.id).all();
        return json({ ok: true, parent, students });
      }

      // Public: Exchange Telegram Bot Magic Token
      if (path === "/api/auth/telegram-token" && request.method === "POST") {
        const body = await request.json();
        const token = (body.token || "").trim();
        const row = await env.DB.prepare(
          "SELECT * FROM auth_tokens WHERE token = ? AND used = 0 AND expires_at > datetime('now')"
        ).bind(token).first();
        if (!row) return json({ ok: false, error: "Invalid or expired Telegram token" }, 401);

        await env.DB.prepare("UPDATE auth_tokens SET used = 1 WHERE token = ?").bind(token).run();

        let parent = await env.DB.prepare(
          "SELECT id, parent_name, phone, telegram_id FROM parent_accounts WHERE telegram_id = ?"
        ).bind(row.telegram_id).first();

        if (!parent) {
          const info = await env.DB.prepare(
            "INSERT INTO parent_accounts (parent_name, phone, password_hash, telegram_id) VALUES (?, ?, ?, ?)"
          ).bind(row.telegram_name || "ولي أمر", `tg_${row.telegram_id}`, "telegram_oauth", row.telegram_id).run();
          parent = { id: info.meta.last_row_id, parent_name: row.telegram_name || "ولي أمر", phone: "", telegram_id: row.telegram_id };
        }

        const { results: students } = await env.DB.prepare("SELECT * FROM students WHERE parent_id = ?").bind(parent.id).all();
        return json({ ok: true, parent, students });
      }

      // Public: Telegram OpenID Connect (Login Widget) Start with PKCE S256
      if (path === "/api/auth/telegram/login" && request.method === "GET") {
        const clientId = String(env.TELEGRAM_CLIENT_ID || "9090407478").trim();
        const callbackUrl = `${url.origin}/api/auth/telegram/callback`;
        const stateParam = crypto.randomUUID().replace(/-/g, "");
        const codeVerifier = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
        const codeChallenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
          .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

        await env.DB.prepare(
          "INSERT INTO auth_tokens (token, telegram_id, telegram_name, expires_at) VALUES (?, ?, ?, datetime('now', '+15 minutes'))"
        ).bind(`pkce_${stateParam}`, codeVerifier, "pkce").run();

        const authUrl = `https://oauth.telegram.org/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(callbackUrl)}&response_type=code&scope=${encodeURIComponent("openid profile")}&state=${encodeURIComponent(stateParam)}&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256`;
        return Response.redirect(authUrl, 302);
      }

      // Public: Telegram OpenID Connect Callback
      if (path === "/api/auth/telegram/callback" && request.method === "GET") {
        const code = url.searchParams.get("code");
        const stateParam = url.searchParams.get("state") || "";
        const err = url.searchParams.get("error");
        if (err || !code) {
          return Response.redirect("https://elkafi.app/parent.html?tg_error=denied", 302);
        }
        const clientId = String(env.TELEGRAM_CLIENT_ID || "9090407478").trim();
        const clientSecret = String(env.TELEGRAM_CLIENT_SECRET || "").trim();
        if (!clientSecret) {
          return Response.redirect("https://elkafi.app/parent.html?tg_error=missing_secret", 302);
        }
        let codeVerifier = "";
        if (stateParam) {
          const pkceRow = await env.DB.prepare("SELECT telegram_id FROM auth_tokens WHERE token = ? AND used = 0").bind(`pkce_${stateParam}`).first();
          if (pkceRow) {
            codeVerifier = pkceRow.telegram_id;
            await env.DB.prepare("UPDATE auth_tokens SET used = 1 WHERE token = ?").bind(`pkce_${stateParam}`).run();
          }
        }
        const callbackUrl = `${url.origin}/api/auth/telegram/callback`;
        const paramsBasic = new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: callbackUrl,
          client_id: clientId
        });
        if (codeVerifier) paramsBasic.set("code_verifier", codeVerifier);

        let tokenRes = await fetch("https://oauth.telegram.org/token", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "Authorization": `Basic ${btoa(`${clientId}:${clientSecret}`)}`
          },
          body: paramsBasic.toString()
        });
        if (!tokenRes.ok) {
          paramsBasic.set("client_secret", clientSecret);
          tokenRes = await fetch("https://oauth.telegram.org/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: paramsBasic.toString()
          });
        }
        if (!tokenRes.ok) {
          return Response.redirect("https://elkafi.app/parent.html?tg_error=token_exchange", 302);
        }
        const tokenData = await tokenRes.json();
        const idToken = tokenData.id_token || "";
        const parts = idToken.split(".");
        if (parts.length < 2) {
          return Response.redirect("https://elkafi.app/parent.html?tg_error=invalid_token", 302);
        }
        const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const bytes = Uint8Array.from(atob(padded), c => c.charCodeAt(0));
        const claims = JSON.parse(new TextDecoder().decode(bytes));
        const tgId = String(claims.sub || "");
        if (!tgId) {
          return Response.redirect("https://elkafi.app/parent.html?tg_error=no_sub", 302);
        }
        const tgName = String(claims.name || claims.given_name || claims.preferred_username || "ولي أمر").trim();
        const oneTimeToken = crypto.randomUUID().replace(/-/g, "");
        await env.DB.prepare(
          "INSERT INTO auth_tokens (token, telegram_id, telegram_name, expires_at) VALUES (?, ?, ?, datetime('now', '+15 minutes'))"
        ).bind(oneTimeToken, tgId, tgName).run();
        return Response.redirect(`https://elkafi.app/parent.html?tg_token=${oneTimeToken}`, 302);
      }

      // Public: Get student profile & parent-assigned restrictions for student.html?id=...
      const publicStudentMatch = path.match(/^\/api\/public\/student\/(\d+)$/);
      if (publicStudentMatch && request.method === "GET") {
        const sid = Number(publicStudentMatch[1]);
        const st = await env.DB.prepare(
          "SELECT id, student_name, age, assigned_app_level, assigned_grade, assigned_stream, allowed_subjects FROM students WHERE id = ?"
        ).bind(sid).first();
        if (!st) return json({ ok: false, error: "Student not found" }, 404);
        return json({ ok: true, student: st });
      }

      // Public: Parent updates allowed subjects/track for a student
      const parentStudentMatch = path.match(/^\/api\/parent\/students\/(\d+)$/);
      if (parentStudentMatch && request.method === "PUT") {
        const sid = Number(parentStudentMatch[1]);
        const body = await request.json();
        await env.DB.prepare(
          "UPDATE students SET assigned_app_level = COALESCE(?, assigned_app_level), assigned_grade = COALESCE(?, assigned_grade), assigned_stream = COALESCE(?, assigned_stream), allowed_subjects = COALESCE(?, allowed_subjects) WHERE id = ?"
        ).bind(body.assigned_app_level ?? null, body.assigned_grade ?? null, body.assigned_stream ?? null, (Array.isArray(body.allowed_subjects) ? JSON.stringify(body.allowed_subjects) : (body.allowed_subjects ?? null)), sid).run();
        return json({ ok: true, id: sid });
      }

      // Telegram Bot Webhook (Parent Login + Developer-Only Full Admin Bot)
      if (path === "/api/telegram/webhook" && request.method === "POST") {
        const update = await request.json();
        const msg = update.message;
        const cb = update.callback_query;

        if (cb) {
          const chatId = String(cb.message.chat.id);
          if (String(env.TELEGRAM_ADMIN_ID || "") !== chatId) {
            await answerCallback(env, cb.id, "غير مصرح");
            return json({ ok: true });
          }
          const data = cb.data || "";
          if (data === "adm_stats") {
            const lTot = (await env.DB.prepare("SELECT COUNT(*) as c FROM lessons").first()).c;
            const lPub = (await env.DB.prepare("SELECT COUNT(*) as c FROM lessons WHERE is_published = 1").first()).c;
            const pTot = (await env.DB.prepare("SELECT COUNT(*) as c FROM parent_accounts").first()).c;
            const sTot = (await env.DB.prepare("SELECT COUNT(*) as c FROM students").first()).c;
            const dTot = (await env.DB.prepare("SELECT COUNT(*) as c FROM deletion_requests").first()).c;
            await sendTg(env, chatId, `📊 <b>إحصائيات منصة الكافي</b>\n• الدروس: ${lTot} (منشور: ${lPub})\n• أولياء الأمور: ${pTot}\n• الطلاب: ${sTot}\n• طلبات الحذف: ${dTot}`);
          } else if (data === "adm_lessons") {
            const { results } = await env.DB.prepare("SELECT id, title, app_level, is_published FROM lessons ORDER BY id DESC LIMIT 10").all();
            const kb = results.map(l => ([{ text: `${l.is_published ? "🟢" : "⚪"} ${l.title.slice(0, 28)}`, callback_data: `tog_${l.id}_${l.is_published ? 0 : 1}` }]));
            await sendTg(env, chatId, "📚 <b>آخر 10 دروس (اضغط لتبديل النشر/الإخفاء):</b>", { inline_keyboard: kb });
          } else if (data.startsWith("tog_")) {
            const [, lid, next] = data.split("_");
            await env.DB.prepare("UPDATE lessons SET is_published = ? WHERE id = ?").bind(Number(next), Number(lid)).run();
            await answerCallback(env, cb.id, Number(next) === 1 ? "تم النشر" : "تم الإخفاء");
            await sendTg(env, chatId, Number(next) === 1 ? `✅ تم نشر الدرس #${lid}` : `⏸ تم إخفاء الدرس #${lid}`);
          } else if (data === "adm_users") {
            const { results } = await env.DB.prepare("SELECT parent_name, phone FROM parent_accounts ORDER BY id DESC LIMIT 15").all();
            const txt = results.length ? results.map(u => `• ${u.parent_name} (${u.phone})`).join("\n") : "لا يوجد مستخدمون بعد.";
            await sendTg(env, chatId, `👥 <b>آخر أولياء الأمور:</b>\n${txt}`);
          } else if (data === "adm_deletions") {
            const { results } = await env.DB.prepare("SELECT identifier, app_level, reason FROM deletion_requests ORDER BY id DESC LIMIT 10").all();
            const txt = results.length ? results.map(r => `• ${r.identifier} (${r.app_level})`).join("\n") : "لا توجد طلبات حذف.";
            await sendTg(env, chatId, `🗑 <b>طلبات حذف الحساب:</b>\n${txt}`);
          }
          await answerCallback(env, cb.id);
          return json({ ok: true });
        }

        if (msg) {
          const chatId = String(msg.chat.id);
          const isDev = Boolean(env.TELEGRAM_ADMIN_ID && String(env.TELEGRAM_ADMIN_ID) === chatId);

          // Developer uploaded a JSON file directly to Telegram -> Auto Bulk Import!
          if (isDev && msg.document && msg.document.file_name && msg.document.file_name.endsWith(".json")) {
            const fRes = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getFile?file_id=${msg.document.file_id}`);
            const fData = await fRes.json();
            if (fData.ok) {
              const rawRes = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${fData.result.file_path}`);
              const items = await rawRes.json();
              const arr = Array.isArray(items) ? items : [];
              const stmt = env.DB.prepare("INSERT INTO lessons (app_level, grade, stream, subject, week_label, title, title_fr, badge_char, html_body, html_body_fr, interactive_json, youtube_url, drawing_data, is_published) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
              const batch = arr.filter(x => x.app_level && x.grade && x.subject && x.title && x.html_body).map(x =>
                stmt.bind(x.app_level, x.grade, x.stream || "", x.subject, x.week_label || "", x.title, x.title_fr || "", x.badge_char || "ك", x.html_body, x.html_body_fr || "", x.interactive_json || "{}", x.youtube_url || "", x.drawing_data || "", x.is_published ? 1 : 1)
              );
              if (batch.length) {
                await env.DB.batch(batch);
                await sendTg(env, chatId, `✅ تم استيراد ونشر <b>${batch.length} درساً</b> مباشرة إلى قاعدة البيانات!`);
              }
            }
            return json({ ok: true });
          }

          if (isDev) {
            await sendTg(env, chatId, "🛠 <b>لوحة المطور — بوت الكافي</b>\nيمكنك إدارة المنصة بالكامل من هنا أو إرسال ملف <code>.json</code> لاستيراد الدروس فوراً:", {
              inline_keyboard: [
                [{ text: "📊 الإحصائيات", callback_data: "adm_stats" }, { text: "📚 الدروس", callback_data: "adm_lessons" }],
                [{ text: "👥 المستخدمون", callback_data: "adm_users" }, { text: "🗑 طلبات الحذف", callback_data: "adm_deletions" }]
              ]
            });
          } else {
            const token = crypto.randomUUID().replace(/-/g, "");
            const fullName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || "ولي أمر";
            await env.DB.prepare(
              "INSERT INTO auth_tokens (token, telegram_id, telegram_name, expires_at) VALUES (?, ?, ?, datetime('now', '+15 minutes'))"
            ).bind(token, chatId, fullName).run();
            const loginUrl = `https://elkafi.app/#/parent?tg_token=${token}`;
            await sendTg(env, chatId, `مرحباً <b>${fullName}</b> في منصة الكافي!\nاضغط على الرابط التالي للدخول مباشرة إلى لوحة ولي الأمر وإدارة أبنائك:`, {
              inline_keyboard: [[{ text: "🔐 دخول سريع للوحة ولي الأمر", url: loginUrl }]]
            });
          }
        }
        return json({ ok: true });
      }

      // ---------------- ADMIN ROUTES ----------------
      if (path.startsWith("/api/admin/")) {
        if (!isAdminAuthorized(request, env)) {
          return json({ ok: false, error: "Unauthorized" }, 401);
        }

        // List all lessons (published + drafts)
        if (path === "/api/admin/lessons" && request.method === "GET") {
          const { results } = await env.DB.prepare(
            "SELECT * FROM lessons ORDER BY id DESC"
          ).all();
          return json({ ok: true, lessons: results });
        }

        // Bulk insert lessons
        if (path === "/api/admin/lessons/bulk" && request.method === "POST") {
          const body = await request.json();
          const items = Array.isArray(body.lessons) ? body.lessons : [];
          if (items.length === 0) {
            return json({ ok: false, error: "No lessons provided" }, 400);
          }

          const stmt = env.DB.prepare(
            `INSERT INTO lessons
            (app_level, grade, stream, subject, week_label, title, title_fr, badge_char, html_body, html_body_fr, interactive_json, youtube_url, drawing_data, audio_data, is_published)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );

          const batch = [];
          for (const item of items) {
            if (!item.app_level || !item.grade || !item.subject || !item.title || !item.html_body) {
              continue;
            }
            batch.push(
              stmt.bind(
                item.app_level,
                item.grade,
                item.stream || "",
                item.subject,
                item.week_label || "",
                item.title,
                item.title_fr || "",
                item.badge_char || "ك",
                item.html_body,
                item.html_body_fr || "",
                typeof item.interactive_json === "string"
                  ? item.interactive_json
                  : JSON.stringify(item.interactive_json || {}),
                item.youtube_url || "",
                item.drawing_data || "",
                item.audio_data || "",
                item.is_published ? 1 : 0
              )
            );
          }

          if (batch.length === 0) {
            return json({ ok: false, error: "No valid lessons in batch" }, 400);
          }

          await env.DB.batch(batch);
          return json({ ok: true, inserted: batch.length }, 201);
        }

        // Create lesson
        if (path === "/api/admin/lessons" && request.method === "POST") {
          const body = await request.json();
          const {
            app_level,
            grade,
            stream = "",
            subject,
            week_label = "",
            title,
            title_fr = "",
            badge_char = "ك",
            html_body,
            html_body_fr = "",
            interactive_json = "{}",
            youtube_url = "",
            drawing_data = "",
            audio_data = "",
            is_published = 0,
          } = body;

          if (!app_level || !grade || !subject || !title || !html_body) {
            return json(
              { ok: false, error: "Missing required lesson fields" },
              400
            );
          }

          const info = await env.DB.prepare(
            `INSERT INTO lessons
            (app_level, grade, stream, subject, week_label, title, title_fr, badge_char, html_body, html_body_fr, interactive_json, youtube_url, drawing_data, audio_data, is_published)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              app_level,
              grade,
              stream,
              subject,
              week_label,
              title,
              title_fr,
              badge_char,
              html_body,
              html_body_fr,
              typeof interactive_json === "string"
                ? interactive_json
                : JSON.stringify(interactive_json),
              youtube_url,
              drawing_data,
              audio_data,
              is_published ? 1 : 0
            )
            .run();

          return json({ ok: true, id: info.meta.last_row_id }, 201);
        }

        // Update lesson
        const adminLessonMatch = path.match(/^\/api\/admin\/lessons\/(\d+)$/);
        if (adminLessonMatch && request.method === "PUT") {
          const id = Number(adminLessonMatch[1]);
          const body = await request.json();
          await env.DB.prepare(
            `UPDATE lessons SET
              app_level = COALESCE(?, app_level),
              grade = COALESCE(?, grade),
              stream = COALESCE(?, stream),
              subject = COALESCE(?, subject),
              week_label = COALESCE(?, week_label),
              title = COALESCE(?, title),
              title_fr = COALESCE(?, title_fr),
              badge_char = COALESCE(?, badge_char),
              html_body = COALESCE(?, html_body),
              html_body_fr = COALESCE(?, html_body_fr),
              interactive_json = COALESCE(?, interactive_json),
              youtube_url = COALESCE(?, youtube_url),
              drawing_data = COALESCE(?, drawing_data),
              audio_data = COALESCE(?, audio_data),
              is_published = COALESCE(?, is_published),
              updated_at = datetime('now')
            WHERE id = ?`
          )
            .bind(
              body.app_level ?? null,
              body.grade ?? null,
              body.stream ?? null,
              body.subject ?? null,
              body.week_label ?? null,
              body.title ?? null,
              body.title_fr ?? null,
              body.badge_char ?? null,
              body.html_body ?? null,
              body.html_body_fr ?? null,
              body.interactive_json
                ? typeof body.interactive_json === "string"
                  ? body.interactive_json
                  : JSON.stringify(body.interactive_json)
                : null,
              body.youtube_url ?? null,
              body.drawing_data ?? null,
              body.audio_data ?? null,
              typeof body.is_published === "number" ? body.is_published : null,
              id
            )
            .run();

          return json({ ok: true, id });
        }

        // Delete lesson
        if (adminLessonMatch && request.method === "DELETE") {
          const id = Number(adminLessonMatch[1]);
          await env.DB.prepare("DELETE FROM lessons WHERE id = ?")
            .bind(id)
            .run();
          return json({ ok: true, deleted: id });
        }

        // Toggle publish status
        const publishMatch = path.match(
          /^\/api\/admin\/lessons\/(\d+)\/publish$/
        );
        if (publishMatch && request.method === "PATCH") {
          const id = Number(publishMatch[1]);
          const body = await request.json();
          const nextState = body.is_published ? 1 : 0;
          await env.DB.prepare(
            "UPDATE lessons SET is_published = ?, updated_at = datetime('now') WHERE id = ?"
          )
            .bind(nextState, id)
            .run();
          return json({ ok: true, id, is_published: nextState });
        }

        // Add quiz
        if (path === "/api/admin/quizzes" && request.method === "POST") {
          const body = await request.json();
          const {
            lesson_id,
            app_level,
            question_ar,
            question_fr = "",
            options_json,
            correct_index,
            explanation_ar = "",
            explanation_fr = "",
          } = body;

          if (
            !lesson_id ||
            !app_level ||
            !question_ar ||
            !options_json ||
            typeof correct_index !== "number"
          ) {
            return json({ ok: false, error: "Missing quiz fields" }, 400);
          }

          const info = await env.DB.prepare(
            `INSERT INTO quizzes
            (lesson_id, app_level, question_ar, question_fr, options_json, correct_index, explanation_ar, explanation_fr)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              lesson_id,
              app_level,
              question_ar,
              question_fr,
              typeof options_json === "string"
                ? options_json
                : JSON.stringify(options_json),
              correct_index,
              explanation_ar,
              explanation_fr
            )
            .run();

          return json({ ok: true, id: info.meta.last_row_id }, 201);
        }

        // Delete quiz
        const quizDelMatch = path.match(/^\/api\/admin\/quizzes\/(\d+)$/);
        if (quizDelMatch && request.method === "DELETE") {
          const id = Number(quizDelMatch[1]);
          await env.DB.prepare("DELETE FROM quizzes WHERE id = ?").bind(id).run();
          return json({ ok: true, deleted: id });
        }

        // List parent accounts and their students
        if (path === "/api/admin/users" && request.method === "GET") {
          const { results: parents } = await env.DB.prepare(
            "SELECT id, parent_name, phone, created_at FROM parent_accounts ORDER BY id DESC LIMIT 200"
          ).all();
          const { results: students } = await env.DB.prepare(
            "SELECT * FROM students ORDER BY id ASC"
          ).all();
          const users = parents.map(p => ({
            ...p,
            students: students.filter(st => st.parent_id === p.id)
          }));
          return json({ ok: true, users });
        }

        // Delete parent account
        const userDelMatch = path.match(/^\/api\/admin\/users\/(\d+)$/);
        if (userDelMatch && request.method === "DELETE") {
          const id = Number(userDelMatch[1]);
          await env.DB.prepare("DELETE FROM parent_accounts WHERE id = ?").bind(id).run();
          return json({ ok: true, deleted: id });
        }

        // Delete/resolve deletion request
        const delReqMatch = path.match(/^\/api\/admin\/deletion-requests\/(\d+)$/);
        if (delReqMatch && request.method === "DELETE") {
          const id = Number(delReqMatch[1]);
          await env.DB.prepare("DELETE FROM deletion_requests WHERE id = ?").bind(id).run();
          return json({ ok: true, deleted: id });
        }

        // List deletion requests
        if (path === "/api/admin/deletion-requests" && request.method === "GET") {
          const { results } = await env.DB.prepare(
            "SELECT * FROM deletion_requests ORDER BY id DESC LIMIT 100"
          ).all();
          return json({ ok: true, requests: results });
        }

        // List subscriptions (Bankily, Sedad, Masrvi, Click)
        if (path === "/api/admin/subscriptions" && request.method === "GET") {
          const { results } = await env.DB.prepare(
            "SELECT * FROM subscriptions ORDER BY id DESC LIMIT 100"
          ).all();
          return json({ ok: true, subscriptions: results });
        }

        // Update subscription status
        const subMatch = path.match(/^\/api\/admin\/subscriptions\/(\d+)$/);
        if (subMatch && request.method === "PATCH") {
          const id = Number(subMatch[1]);
          const body = await request.json();
          const status = body.status || "active";
          await env.DB.prepare(
            "UPDATE subscriptions SET status = ?, expires_at = COALESCE(?, expires_at) WHERE id = ?"
          ).bind(status, body.expires_at ?? null, id).run();
          return json({ ok: true, id, status });
        }
      }

      return json({ ok: false, error: "Route not found" }, 404);
    } catch (err) {
      return json(
        { ok: false, error: err.message || "Internal server error" },
        500
      );
    }
  },
};
