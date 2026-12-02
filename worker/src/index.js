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

        const pInfo = await env.DB.prepare(
          "INSERT INTO parent_accounts (parent_name, phone, password_hash) VALUES (?, ?, ?)"
        ).bind(parentName, phone, password).run();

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
        const parent = await env.DB.prepare(
          "SELECT id, parent_name, phone FROM parent_accounts WHERE phone = ? AND password_hash = ?"
        ).bind(phone, password).first();
        if (!parent) {
          return json({ ok: false, error: "Invalid phone or password" }, 401);
        }
        const { results: students } = await env.DB.prepare(
          "SELECT * FROM students WHERE parent_id = ? ORDER BY id ASC"
        ).bind(parent.id).all();
        return json({ ok: true, parent, students });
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
            (app_level, grade, stream, subject, week_label, title, title_fr, badge_char, html_body, html_body_fr, interactive_json, youtube_url, drawing_data, is_published)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
            (app_level, grade, stream, subject, week_label, title, title_fr, badge_char, html_body, html_body_fr, interactive_json, youtube_url, drawing_data, is_published)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
