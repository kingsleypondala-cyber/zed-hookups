require("dotenv").config();
const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const bcrypt = require("bcrypt");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const multer = require("multer");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");

const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined });
const uploadDir = path.resolve(process.env.UPLOAD_DIR || "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  throw new Error("Set SESSION_SECRET to a random value of at least 32 characters.");
}
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");

app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({
  origin: process.env.APP_ORIGIN || "http://localhost:3000",
  credentials: true
}));
app.use(express.json({ limit: "20kb" }));
app.use(session({
  store: new PgSession({ pool, tableName: "user_sessions", createTableIfMissing: true }),
  name: "hookup.sid",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 1000 * 60 * 60 * 24 * 7
  }
}));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const messageLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
function validEmail(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}
function ageFromDate(dateString) {
  const dob = new Date(dateString);
  if (Number.isNaN(dob.getTime())) return -1;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const month = now.getMonth() - dob.getMonth();
  if (month < 0 || (month === 0 && now.getDate() < dob.getDate())) age--;
  return age;
}
const requireAuth = asyncRoute(async (req, res, next) => {
  if (!req.session.userId) return res.status(401).json({ error: "Sign in required." });
  const { rows } = await pool.query(
    "SELECT id, email, display_name, role, status FROM users WHERE id=$1",
    [req.session.userId]
  );
  const user = rows[0];
  if (!user || user.status !== "active") {
    req.session.destroy(() => {});
    return res.status(401).json({ error: "Account unavailable." });
  }
  req.user = user;
  next();
});
function requireAdmin(req, res, next) {
  if (req.user.role !== "admin") return res.status(403).json({ error: "Administrator access required." });
  next();
}

app.get("/api/health", (req, res) => res.json({ ok: true, service: "ZED HOOKUPS API" }));

app.use(express.static(path.join(__dirname, "public")));
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.post("/api/register", authLimiter, asyncRoute(async (req, res) => {
  const { email, password, displayName, birthDate, country, interestedIn, bio } = req.body || {};
  if (!validEmail(email)) return res.status(400).json({ error: "Enter a valid email address." });
  if (typeof password !== "string" || password.length < 12 || password.length > 128)
    return res.status(400).json({ error: "Password must be 12–128 characters." });
  if (typeof displayName !== "string" || displayName.trim().length < 2 || displayName.trim().length > 40)
    return res.status(400).json({ error: "Display name must be 2–40 characters." });
  if (ageFromDate(birthDate) < 18) return res.status(403).json({ error: "Hook Up is for adults aged 18 and over." });
  if (typeof country !== "string" || !country.trim() || country.length > 80)
    return res.status(400).json({ error: "Enter your country." });
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const { rows } = await pool.query(
      `INSERT INTO users(email,password_hash,display_name,birth_date,country,interested_in,bio)
       VALUES($1,$2,$3,$4,$5,$6,$7)
       RETURNING id,email,display_name,role,status`,
      [email.toLowerCase().trim(), passwordHash, displayName.trim(), birthDate,
       country.trim(), String(interestedIn || "Everyone").slice(0,30), String(bio || "").slice(0,500)]
    );
    req.session.userId = rows[0].id;
    res.status(201).json({ user: rows[0] });
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ error: "That email is already registered." });
    throw e;
  }
}));

app.post("/api/login", authLimiter, asyncRoute(async (req, res) => {
  const { email, password } = req.body || {};
  if (!validEmail(email) || typeof password !== "string") return res.status(400).json({ error: "Invalid email or password." });
  const { rows } = await pool.query("SELECT * FROM users WHERE email=$1", [email.toLowerCase().trim()]);
  const user = rows[0];
  if (!user || user.status !== "active" || !(await bcrypt.compare(password, user.password_hash)))
    return res.status(401).json({ error: "Invalid email or password." });
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: "Could not start session." });
    req.session.userId = user.id;
    res.json({ user: { id: user.id, email: user.email, display_name: user.display_name, role: user.role } });
  });
}));

app.post("/api/logout", requireAuth, (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("hookup.sid");
    res.json({ ok: true });
  });
});

app.get("/api/me", requireAuth, (req, res) => res.json({ user: req.user }));

app.get("/api/profiles", requireAuth, asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.id,u.display_name,u.country,u.birth_date,u.interested_in,u.bio,
      (SELECT id FROM photos p WHERE p.user_id=u.id AND p.moderation_status='approved'
       ORDER BY p.created_at DESC LIMIT 1) AS photo_id
     FROM users u WHERE u.status='active' AND u.id<>$1
     ORDER BY u.created_at DESC LIMIT 100`, [req.user.id]
  );
  res.json({ profiles: rows });
}));

app.patch("/api/profile", requireAuth, asyncRoute(async (req, res) => {
  const { displayName, country, interestedIn, bio } = req.body || {};
  if (typeof displayName !== "string" || displayName.trim().length < 2 || displayName.trim().length > 40 ||
      typeof country !== "string" || !country.trim() || country.trim().length > 80 ||
      typeof interestedIn !== "string" || interestedIn.length > 30 ||
      typeof bio !== "string" || bio.length > 500) {
    return res.status(400).json({ error: "Check your name, country, interests and bio." });
  }
  const { rows } = await pool.query(
    `UPDATE users SET display_name=$1,country=$2,interested_in=$3,bio=$4
     WHERE id=$5 RETURNING id,email,display_name,country,interested_in,bio,role,status`,
    [displayName.trim(), country.trim(), interestedIn, bio.trim(), req.user.id]
  );
  res.json({ user: rows[0] });
}));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
});
const photoUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype))
      return cb(new Error("Only JPG, PNG, and WebP images are accepted."));
    cb(null, true);
  }
});

app.post("/api/photos", requireAuth, photoUpload.single("photo"), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Choose a photo to upload." });
  const { rows } = await pool.query(
    "INSERT INTO photos(user_id,stored_name,mime_type) VALUES($1,$2,$3) RETURNING id,moderation_status",
    [req.user.id, req.file.filename, req.file.mimetype]
  );
  res.status(201).json({ photo: rows[0], message: "Photo submitted for administrator review." });
}));

app.get("/api/photos/:id/file", requireAuth, asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT stored_name,mime_type FROM photos
     WHERE id=$1 AND moderation_status='approved'`, [req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: "Photo not found or not approved." });
  const filePath = path.join(uploadDir, path.basename(rows[0].stored_name));
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: "Photo file unavailable." });
  res.setHeader("Content-Type", rows[0].mime_type);
  res.setHeader("Cache-Control", "private, max-age=300");
  res.sendFile(filePath);
}));

app.post("/api/reports", requireAuth, asyncRoute(async (req, res) => {
  const { reportedUserId, reason } = req.body || {};
  if (!reportedUserId || Number(reportedUserId) === Number(req.user.id) ||
      typeof reason !== "string" || reason.trim().length < 5 || reason.length > 300)
    return res.status(400).json({ error: "Provide a valid profile and report reason." });
  const target = await pool.query("SELECT id FROM users WHERE id=$1 AND status='active'", [reportedUserId]);
  if (!target.rowCount) return res.status(404).json({ error: "Profile not found." });
  const { rows } = await pool.query(
    "INSERT INTO reports(reporter_id,reported_user_id,reason) VALUES($1,$2,$3) RETURNING id",
    [req.user.id, reportedUserId, reason.trim()]
  );
  res.status(201).json({ reportId: rows[0].id, status: "open" });
}));

app.get("/api/messages/:userId", requireAuth, asyncRoute(async (req, res) => {
  const otherId = Number(req.params.userId);
  if (!Number.isSafeInteger(otherId) || otherId === Number(req.user.id))
    return res.status(400).json({ error: "Invalid conversation." });
  const { rows } = await pool.query(
    `SELECT id,sender_id,recipient_id,body,created_at FROM messages
     WHERE (sender_id=$1 AND recipient_id=$2) OR (sender_id=$2 AND recipient_id=$1)
     ORDER BY created_at ASC LIMIT 200`, [req.user.id, otherId]
  );
  res.json({ messages: rows });
}));

app.post("/api/messages", requireAuth, messageLimiter, asyncRoute(async (req, res) => {
  const { recipientId, body } = req.body || {};
  if (!Number.isSafeInteger(Number(recipientId)) || Number(recipientId) === Number(req.user.id) ||
      typeof body !== "string" || !body.trim() || body.length > 2000)
    return res.status(400).json({ error: "Enter a valid recipient and message (max 2,000 characters)." });
  const target = await pool.query("SELECT id FROM users WHERE id=$1 AND status='active'", [recipientId]);
  if (!target.rowCount) return res.status(404).json({ error: "Recipient not found." });
  const { rows } = await pool.query(
    "INSERT INTO messages(sender_id,recipient_id,body) VALUES($1,$2,$3) RETURNING id,sender_id,recipient_id,body,created_at",
    [req.user.id, recipientId, body.trim()]
  );
  res.status(201).json({ message: rows[0] });
}));

// Admin-only controls. Never expose these routes to ordinary members.
app.get("/api/admin/overview", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const [members, suspended, reports, pendingPhotos] = await Promise.all([
    pool.query("SELECT COUNT(*)::int AS count FROM users WHERE role='member' AND status<>'deleted'"),
    pool.query("SELECT COUNT(*)::int AS count FROM users WHERE status='suspended'"),
    pool.query("SELECT COUNT(*)::int AS count FROM reports WHERE status='open'"),
    pool.query("SELECT COUNT(*)::int AS count FROM photos WHERE moderation_status='pending'")
  ]);
  res.json({
    members: members.rows[0].count,
    suspended: suspended.rows[0].count,
    openReports: reports.rows[0].count,
    pendingPhotos: pendingPhotos.rows[0].count
  });
}));

app.get("/api/admin/users", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id,email,display_name,country,status,created_at FROM users
     WHERE role='member' ORDER BY created_at DESC LIMIT 200`
  );
  res.json({ users: rows });
}));

app.get("/api/admin/reports", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT r.id,r.reason,r.status,r.created_at,
      reporter.display_name AS reporter_name, target.display_name AS reported_name
     FROM reports r JOIN users reporter ON reporter.id=r.reporter_id
     JOIN users target ON target.id=r.reported_user_id
     ORDER BY r.created_at DESC LIMIT 200`
  );
  res.json({ reports: rows });
}));

app.patch("/api/admin/reports/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const status = req.body?.status;
  if (!["reviewed", "dismissed"].includes(status)) return res.status(400).json({ error: "Invalid report status." });
  const result = await pool.query("UPDATE reports SET status=$1 WHERE id=$2 RETURNING id,status", [status, req.params.id]);
  if (!result.rowCount) return res.status(404).json({ error: "Report not found." });
  res.json({ report: result.rows[0] });
}));

app.patch("/api/admin/users/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const status = req.body?.status;
  if (!["active", "suspended", "deleted"].includes(status)) return res.status(400).json({ error: "Invalid account status." });
  if (Number(req.params.id) === Number(req.user.id)) return res.status(400).json({ error: "You cannot change your own admin account here." });
  const result = await pool.query(
    "UPDATE users SET status=$1 WHERE id=$2 AND role='member' RETURNING id,status",
    [status, req.params.id]
  );
  if (!result.rowCount) return res.status(404).json({ error: "Member not found." });
  res.json({ user: result.rows[0] });
}));

app.get("/api/admin/photos", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.id,p.user_id,p.stored_name,p.mime_type,p.created_at,u.display_name
     FROM photos p JOIN users u ON u.id=p.user_id
     WHERE p.moderation_status='pending' ORDER BY p.created_at ASC LIMIT 100`
  );
  res.json({ photos: rows });
}));

app.patch("/api/admin/photos/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const status = req.body?.status;
  if (!["approved", "rejected"].includes(status)) return res.status(400).json({ error: "Invalid moderation status." });
  const result = await pool.query("UPDATE photos SET moderation_status=$1 WHERE id=$2 RETURNING id,moderation_status", [status, req.params.id]);
  if (!result.rowCount) return res.status(404).json({ error: "Photo not found." });
  res.json({ photo: result.rows[0] });
}));

// Uploaded files are deliberately not served publicly until a production image
// delivery layer checks photo approval and access permissions.
app.use((err, req, res, next) => {
  console.error(err);
  if (err instanceof multer.MulterError) return res.status(400).json({ error: "Upload failed. Maximum image size is 5 MB." });
  if (err.message?.startsWith("Only JPG")) return res.status(400).json({ error: err.message });
  res.status(500).json({ error: "Something went wrong." });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`ZED HOOKUPS listening on port ${port}`));
