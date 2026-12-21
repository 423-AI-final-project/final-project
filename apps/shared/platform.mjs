import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export function loadEnv(root) {
  const file = path.join(root, ".env");
  const fileEnv = {};
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const index = trimmed.indexOf("=");
      fileEnv[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
    }
  }
  return { ...fileEnv, ...process.env };
}

function cleanUrl(value, fallback) {
  return String(value || fallback).replace(/\/+$/, "");
}

export function publicUrls(env) {
  const ports = {
    home: Number(env.PORT_HOME || 3100),
    short: Number(env.PORT_SHORT || 3101),
    long: Number(env.PORT_LONG || 3102)
  };
  return {
    home: cleanUrl(env.PUBLIC_HOME_URL, `http://localhost:${ports.home}`),
    short: cleanUrl(env.PUBLIC_SHORT_URL, `http://localhost:${ports.short}`),
    long: cleanUrl(env.PUBLIC_LONG_URL, `http://localhost:${ports.long}`)
  };
}

export function rewritePublicUrls(text, env) {
  const urls = publicUrls(env);
  return String(text)
    .replaceAll("http://localhost:3100", urls.home)
    .replaceAll("http://127.0.0.1:3100", urls.home)
    .replaceAll("http://localhost:3101", urls.short)
    .replaceAll("http://127.0.0.1:3101", urls.short)
    .replaceAll("http://localhost:3102", urls.long)
    .replaceAll("http://127.0.0.1:3102", urls.long);
}

export function injectPlatformScripts(html, env, moduleName = "home") {
  const urls = publicUrls(env);
  const assetBase = moduleName === "short-trip" ? urls.short : moduleName === "long-trip" ? urls.long : urls.home;
  const style = `<link rel="stylesheet" href="${assetBase}/assets/page-motion.css">`;
  const motionScript = `<script src="${assetBase}/assets/page-motion.js" defer></script>`;
  let output = String(html);
  if (!output.includes("page-motion.css") && /<\/head>/i.test(output)) {
    output = output.replace(/<\/head>/i, `${style}</head>`);
  }
  const pieces = [];
  if (!output.includes("auth-client.js")) {
    pieces.push(`<script>window.__XJ_PUBLIC__=${JSON.stringify(urls)};</script><script src="${assetBase}/assets/auth-client.js" defer></script>`);
  }
  if (!output.includes("page-motion.js")) pieces.push(motionScript);
  if (pieces.length && /<\/body>/i.test(output)) {
    output = output.replace(/<\/body>/i, `${pieces.join("")}</body>`);
  }
  return output;
}

function parseCookies(header = "") {
  return Object.fromEntries(String(header).split(";").map((part) => {
    const index = part.indexOf("=");
    if (index < 0) return ["", ""];
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([key]) => key));
}

function passwordHash(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored = "") {
  const [salt, expected] = String(stored).split(":");
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(String(password), salt, 64).toString("hex");
  const left = Buffer.from(actual, "hex");
  const right = Buffer.from(expected, "hex");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function sessionHash(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { return {}; }
}

function sendJson(res, status, data, cookie = "") {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (cookie) headers["set-cookie"] = cookie;
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name || row.displayName || row.email?.split("@")[0] || "旅行者",
    role: row.role || "user",
    createdAt: row.created_at || row.createdAt || ""
  };
}

export async function createPlatform({ root, env, legacyDb = null, moduleName = "home" }) {
  const urls = publicUrls(env);
  const authRequired = env.AUTH_REQUIRED === "true"
    || (env.AUTH_REQUIRED !== "false" && (env.NODE_ENV === "production" || Boolean(env.DATABASE_URL)));
  const sessionSecret = env.SESSION_SECRET || "local-development-session-secret-change-me";
  const internalSecret = env.INTERNAL_API_SECRET || sessionSecret;
  const cookieName = env.SESSION_COOKIE_NAME || "xj_session";
  const sessionDays = Math.max(1, Number(env.SESSION_DAYS || 30));
  const cookieSecure = env.COOKIE_SECURE === "true"
    || (env.COOKIE_SECURE !== "false" && urls.home.startsWith("https://"));
  const storageDriver = String(env.STORAGE_DRIVER || "local").toLowerCase();
  let driver = "sqlite";
  let sqlite = null;
  let pool = null;

  async function init() {
    if (env.DATABASE_URL) {
      driver = "postgres";
      const { Pool } = await import("pg");
      pool = new Pool({
        connectionString: env.DATABASE_URL,
        ssl: env.PGSSL === "false" ? false : (env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined)
      });
      await pool.query(`
        CREATE TABLE IF NOT EXISTS platform_users (
          id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL,
          password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS platform_sessions (
          token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
          expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS platform_user_state (
          user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
          state_key TEXT NOT NULL, value_json JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, state_key)
        );
        CREATE TABLE IF NOT EXISTS platform_audit_logs (
          id BIGSERIAL PRIMARY KEY, user_id TEXT, action TEXT NOT NULL, target TEXT, detail_json JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      return;
    }
    const dataDir = path.join(root, "apps", "data");
    fs.mkdirSync(dataDir, { recursive: true });
    const sqlitePath = env.PLATFORM_SQLITE_PATH
      ? path.resolve(root, env.PLATFORM_SQLITE_PATH)
      : path.join(dataDir, "platform.sqlite");
    fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
    sqlite = new DatabaseSync(sqlitePath, { timeout: 5000 });
    const schema = `
      CREATE TABLE IF NOT EXISTS platform_users (
        id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_sessions (
        token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_user_state (
        user_id TEXT NOT NULL, state_key TEXT NOT NULL, value_json TEXT NOT NULL, updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, state_key)
      );
      CREATE TABLE IF NOT EXISTS platform_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, action TEXT NOT NULL, target TEXT,
        detail_json TEXT, created_at TEXT NOT NULL
      );
    `;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        sqlite.exec("PRAGMA busy_timeout = 5000;");
        sqlite.exec(schema);
        break;
      } catch (error) {
        if (attempt === 5 || !/locked|busy/i.test(error.message)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 180 * (attempt + 1)));
      }
    }
  }

  async function getUserById(id) {
    if (!id) return null;
    if (driver === "postgres") return mapUser((await pool.query("SELECT * FROM platform_users WHERE id=$1", [id])).rows[0]);
    return mapUser(sqlite.prepare("SELECT * FROM platform_users WHERE id=?").get(id));
  }

  async function getUserByEmail(email) {
    if (driver === "postgres") return mapUser((await pool.query("SELECT * FROM platform_users WHERE email=$1", [email])).rows[0]);
    return mapUser(sqlite.prepare("SELECT * FROM platform_users WHERE email=?").get(email));
  }

  async function userCount() {
    if (driver === "postgres") return Number((await pool.query("SELECT COUNT(*)::int AS count FROM platform_users")).rows[0].count);
    return Number(sqlite.prepare("SELECT COUNT(*) AS count FROM platform_users").get().count);
  }

  async function register({ email, password, displayName = "" }) {
    const normalized = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error("请输入有效邮箱地址");
    if (String(password || "").length < 8) throw new Error("密码至少需要 8 位");
    if (await getUserByEmail(normalized)) throw new Error("该邮箱已经注册");
    const id = crypto.randomUUID();
    const name = String(displayName || normalized.split("@")[0]).trim().slice(0, 40) || "旅行者";
    const firstAdmin = (await userCount()) === 0 && env.ALLOW_FIRST_USER_ADMIN !== "false";
    const role = normalized === String(env.BOOTSTRAP_ADMIN_EMAIL || "").trim().toLowerCase() || firstAdmin ? "super_admin" : "user";
    const now = new Date().toISOString();
    const stored = passwordHash(password);
    if (driver === "postgres") {
      await pool.query(
        "INSERT INTO platform_users(id,email,display_name,password_hash,role,created_at,updated_at) VALUES($1,$2,$3,$4,$5,NOW(),NOW())",
        [id, normalized, name, stored, role]
      );
    } else {
      sqlite.prepare("INSERT INTO platform_users(id,email,display_name,password_hash,role,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
        .run(id, normalized, name, stored, role, now, now);
    }
    return getUserById(id);
  }

  async function login(email, password) {
    const normalized = String(email || "").trim().toLowerCase();
    const row = driver === "postgres"
      ? (await pool.query("SELECT * FROM platform_users WHERE email=$1", [normalized])).rows[0]
      : sqlite.prepare("SELECT * FROM platform_users WHERE email=?").get(normalized);
    if (!row || !verifyPassword(password, row.password_hash)) throw new Error("邮箱或密码不正确");
    return mapUser(row);
  }

  async function createSession(userId) {
    const token = crypto.randomBytes(32).toString("hex");
    const hash = sessionHash(token);
    const expires = new Date(Date.now() + sessionDays * 86400_000).toISOString();
    const now = new Date().toISOString();
    if (driver === "postgres") {
      await pool.query("INSERT INTO platform_sessions(token_hash,user_id,expires_at,created_at) VALUES($1,$2,$3,NOW())", [hash, userId, expires]);
    } else {
      sqlite.prepare("INSERT INTO platform_sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)").run(hash, userId, expires, now);
    }
    return token;
  }

  function cookie(token, maxAge = sessionDays * 86400) {
    const parts = [`${cookieName}=${encodeURIComponent(token)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
    if (env.COOKIE_DOMAIN) parts.push(`Domain=${env.COOKIE_DOMAIN}`);
    if (cookieSecure) parts.push("Secure");
    return parts.join("; ");
  }

  function signInternal(userId, timestamp) {
    return crypto.createHmac("sha256", internalSecret).update(`${userId}.${timestamp}`).digest("hex");
  }

  function internalHeaders(userId) {
    const timestamp = String(Date.now());
    return {
      "x-xj-user": userId,
      "x-xj-user-ts": timestamp,
      "x-xj-user-sig": signInternal(userId, timestamp)
    };
  }

  async function userFromRequest(req) {
    const internalUser = req.headers["x-xj-user"];
    const timestamp = req.headers["x-xj-user-ts"];
    const signature = req.headers["x-xj-user-sig"];
    if (internalUser && timestamp && signature && Math.abs(Date.now() - Number(timestamp)) < 120_000) {
      const expected = signInternal(String(internalUser), String(timestamp));
      const left = Buffer.from(String(signature));
      const right = Buffer.from(expected);
      if (left.length === right.length && crypto.timingSafeEqual(left, right)) {
        return getUserById(String(internalUser));
      }
    }
    const token = parseCookies(req.headers.cookie)[cookieName];
    if (!token) return null;
    const hash = sessionHash(token);
    let session;
    if (driver === "postgres") {
      session = (await pool.query("SELECT user_id,expires_at FROM platform_sessions WHERE token_hash=$1", [hash])).rows[0];
    } else {
      session = sqlite.prepare("SELECT user_id,expires_at FROM platform_sessions WHERE token_hash=?").get(hash);
    }
    if (!session || Date.parse(session.expires_at) < Date.now()) {
      if (session) {
        if (driver === "postgres") await pool.query("DELETE FROM platform_sessions WHERE token_hash=$1", [hash]);
        else sqlite.prepare("DELETE FROM platform_sessions WHERE token_hash=?").run(hash);
      }
      return null;
    }
    return getUserById(session.user_id);
  }

  async function authForRequest(req) {
    const user = await userFromRequest(req);
    return { required: authRequired, user, userId: user?.id || "guest", authenticated: Boolean(user) };
  }

  async function deleteSessionsForUser(userId) {
    if (driver === "postgres") await pool.query("DELETE FROM platform_sessions WHERE user_id=$1", [userId]);
    else sqlite.prepare("DELETE FROM platform_sessions WHERE user_id=?").run(userId);
  }

  async function handleAuthRoute(req, res, url) {
    const pathname = url.pathname;
    if (!pathname.startsWith("/api/auth/")) return false;
    const auth = await authForRequest(req);
    if (pathname === "/api/auth/me" && req.method === "GET") {
      sendJson(res, 200, { ok: true, authRequired, user: auth.user || null, driver, storageDriver });
      return true;
    }
    if (pathname === "/api/auth/register" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const user = await register(body);
        const token = await createSession(user.id);
        sendJson(res, 201, { ok: true, user, authRequired: true }, cookie(token));
      } catch (error) { sendJson(res, 400, { ok: false, error: error.message }); }
      return true;
    }
    if (pathname === "/api/auth/login" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const user = await login(body.email, body.password);
        const token = await createSession(user.id);
        sendJson(res, 200, { ok: true, user, authRequired: true }, cookie(token));
      } catch (error) { sendJson(res, 401, { ok: false, error: error.message }); }
      return true;
    }
    if (pathname === "/api/auth/logout" && req.method === "POST") {
      const token = parseCookies(req.headers.cookie)[cookieName];
      if (token) {
        const hash = sessionHash(token);
        if (driver === "postgres") await pool.query("DELETE FROM platform_sessions WHERE token_hash=$1", [hash]);
        else sqlite.prepare("DELETE FROM platform_sessions WHERE token_hash=?").run(hash);
      }
      sendJson(res, 200, { ok: true }, cookie("", 0));
      return true;
    }
    if (pathname === "/api/auth/change-password" && req.method === "POST") {
      if (!auth.user) return sendJson(res, 401, { ok: false, error: "请先登录" }), true;
      try {
        const body = await readJsonBody(req);
        if (String(body.newPassword || "").length < 8) throw new Error("新密码至少需要 8 位");
        if (!verifyPassword(body.currentPassword, (await getPasswordHash(auth.user.id)))) throw new Error("当前密码不正确");
        await updatePassword(auth.user.id, passwordHash(body.newPassword));
        await deleteSessionsForUser(auth.user.id);
        const token = await createSession(auth.user.id);
        sendJson(res, 200, { ok: true }, cookie(token));
      } catch (error) { sendJson(res, 400, { ok: false, error: error.message }); }
      return true;
    }
    sendJson(res, 404, { ok: false, error: "认证接口不存在" });
    return true;
  }

  async function getPasswordHash(userId) {
    if (driver === "postgres") return (await pool.query("SELECT password_hash FROM platform_users WHERE id=$1", [userId])).rows[0]?.password_hash || "";
    return sqlite.prepare("SELECT password_hash FROM platform_users WHERE id=?").get(userId)?.password_hash || "";
  }

  async function updatePassword(userId, stored) {
    if (driver === "postgres") await pool.query("UPDATE platform_users SET password_hash=$1,updated_at=NOW() WHERE id=$2", [stored, userId]);
    else sqlite.prepare("UPDATE platform_users SET password_hash=?,updated_at=? WHERE id=?").run(stored, new Date().toISOString(), userId);
  }

  async function stateList(userId, prefix = "") {
    if (userId === "guest" && legacyDb) {
      return legacyDb.prepare("SELECT state_key AS key, value_json, updated_at FROM kv_state WHERE state_key LIKE ? ORDER BY updated_at DESC")
        .all(`${prefix}%`).map((row) => ({ key: row.key, value: JSON.parse(row.value_json), updatedAt: row.updated_at }));
    }
    if (driver === "postgres") {
      const rows = (await pool.query(
        "SELECT state_key,value_json,updated_at FROM platform_user_state WHERE user_id=$1 AND state_key LIKE $2 ORDER BY updated_at DESC",
        [userId, `${prefix}%`]
      )).rows;
      return rows.map((row) => ({ key: row.state_key, value: typeof row.value_json === "string" ? JSON.parse(row.value_json) : row.value_json, updatedAt: row.updated_at }));
    }
    return sqlite.prepare("SELECT state_key AS key,value_json,updated_at FROM platform_user_state WHERE user_id=? AND state_key LIKE ? ORDER BY updated_at DESC")
      .all(userId, `${prefix}%`).map((row) => ({ key: row.key, value: JSON.parse(row.value_json), updatedAt: row.updated_at }));
  }

  async function stateGet(userId, key) {
    if (userId === "guest" && legacyDb) {
      const row = legacyDb.prepare("SELECT value_json, updated_at FROM kv_state WHERE state_key=?").get(key);
      return row ? { key, value: JSON.parse(row.value_json), updatedAt: row.updated_at } : { key, value: null };
    }
    if (driver === "postgres") {
      const row = (await pool.query("SELECT value_json,updated_at FROM platform_user_state WHERE user_id=$1 AND state_key=$2", [userId, key])).rows[0];
      return row ? { key, value: typeof row.value_json === "string" ? JSON.parse(row.value_json) : row.value_json, updatedAt: row.updated_at } : { key, value: null };
    }
    const row = sqlite.prepare("SELECT value_json,updated_at FROM platform_user_state WHERE user_id=? AND state_key=?").get(userId, key);
    return row ? { key, value: JSON.parse(row.value_json), updatedAt: row.updated_at } : { key, value: null };
  }

  async function stateSet(userId, key, value) {
    const now = new Date().toISOString();
    if (userId === "guest" && legacyDb) {
      legacyDb.prepare(`INSERT INTO kv_state(state_key,value_json,updated_at) VALUES(?,?,?)
        ON CONFLICT(state_key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at`)
        .run(key, JSON.stringify(value), now);
      return { key, updatedAt: now };
    }
    if (driver === "postgres") {
      await pool.query(`INSERT INTO platform_user_state(user_id,state_key,value_json,updated_at) VALUES($1,$2,$3::jsonb,NOW())
        ON CONFLICT(user_id,state_key) DO UPDATE SET value_json=EXCLUDED.value_json,updated_at=NOW()`, [userId, key, JSON.stringify(value)]);
    } else {
      sqlite.prepare(`INSERT INTO platform_user_state(user_id,state_key,value_json,updated_at) VALUES(?,?,?,?)
        ON CONFLICT(user_id,state_key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at`)
        .run(userId, key, JSON.stringify(value), now);
    }
    return { key, updatedAt: now };
  }

  async function stateDelete(userId, key) {
    if (userId === "guest" && legacyDb) {
      legacyDb.prepare("DELETE FROM kv_state WHERE state_key=?").run(key);
      return { key };
    }
    if (driver === "postgres") await pool.query("DELETE FROM platform_user_state WHERE user_id=$1 AND state_key=$2", [userId, key]);
    else sqlite.prepare("DELETE FROM platform_user_state WHERE user_id=? AND state_key=?").run(userId, key);
    return { key };
  }

  async function saveUpload({ userId, module, buffer, ext, contentType, originalName = "", localDir }) {
    const safeModule = module === "long-trip" ? "long-trip" : "short-trip";
    const filename = `${Date.now()}-${crypto.randomBytes(5).toString("hex")}.${ext}`;
    if (["s3", "cos", "oss"].includes(storageDriver)) {
      const bucket = env.S3_BUCKET || env.COS_BUCKET || env.OSS_BUCKET;
      if (!bucket) throw new Error("对象存储桶尚未配置");
      const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
      const client = new S3Client({
        region: env.S3_REGION || "ap-east-1",
        endpoint: env.S3_ENDPOINT || undefined,
        forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
        credentials: { accessKeyId: env.S3_ACCESS_KEY_ID || "", secretAccessKey: env.S3_SECRET_ACCESS_KEY || "" }
      });
      const key = `users/${userId}/${safeModule}/${filename}`;
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ContentType: contentType, Metadata: { originalname: encodeURIComponent(originalName) } }));
      return { url: `/api/media/${encodeURIComponent(key)}`, key, driver: "s3", name: originalName || filename, size: buffer.length };
    }
    const folder = userId === "guest" ? localDir : path.join(localDir, `u-${userId}`);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, filename), buffer);
    return {
      url: userId === "guest" ? `/uploads/${filename}` : `/uploads/u-${userId}/${filename}`,
      key: userId === "guest" ? filename : `u-${userId}/${filename}`,
      driver: "local", name: originalName || filename, size: buffer.length
    };
  }

  async function getObject(userId, key) {
    if (!["s3", "cos", "oss"].includes(storageDriver)) return null;
    if (!String(key).startsWith(`users/${userId}/`)) throw new Error("forbidden");
    const bucket = env.S3_BUCKET || env.COS_BUCKET || env.OSS_BUCKET;
    const { S3Client, GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      region: env.S3_REGION || "ap-east-1",
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
      credentials: { accessKeyId: env.S3_ACCESS_KEY_ID || "", secretAccessKey: env.S3_SECRET_ACCESS_KEY || "" }
    });
    const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return { buffer: Buffer.from(await result.Body.transformToByteArray()), contentType: result.ContentType || "application/octet-stream" };
  }

  async function audit(userId, action, target = "", detail = {}) {
    try {
      const json = JSON.stringify(detail);
      if (driver === "postgres") await pool.query("INSERT INTO platform_audit_logs(user_id,action,target,detail_json) VALUES($1,$2,$3,$4::jsonb)", [userId, action, target, json]);
      else sqlite.prepare("INSERT INTO platform_audit_logs(user_id,action,target,detail_json,created_at) VALUES(?,?,?,?,?)").run(userId, action, target, json, new Date().toISOString());
    } catch {}
  }

  return {
    init, env, urls, driver, authRequired, storageDriver,
    register, login, createSession, cookie, cookieName,
    userFromRequest, authForRequest, handleAuthRoute, internalHeaders, audit,
    stateList, stateGet, stateSet, stateDelete, saveUpload, getObject,
    sendJson
  };
}
