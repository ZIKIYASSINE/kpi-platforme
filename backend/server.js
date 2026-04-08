require("dotenv").config();
const express = require("express");
const cors    = require("cors");
const { Pool } = require("pg");
const { v4: uuidv4 } = require("uuid");
const bcrypt  = require("bcryptjs");
const jwt     = require("jsonwebtoken");
const cron    = require("node-cron");

const ZabbixConnector                    = require("./connectors/zabbix");
const GLPIConnector                      = require("./connectors/glpi");
const FortiGateConnector                 = require("./connectors/fortigate");
const { SatisfactionConnector, BudgetConnector } = require("./connectors/external-apps");

const app = express();
const PORT = process.env.PORT || 3003;
const JWT_SECRET = process.env.JWT_SECRET || "arwamedic_kpi_2026";

// ─── Connectors instances ─────────────────────────────────────────────────────
const zabbix = new ZabbixConnector({
  url:  process.env.ZABBIX_URL  || "",
  user: process.env.ZABBIX_USER || "Admin",
  pass: process.env.ZABBIX_PASS || "",
});

const glpi = new GLPIConnector({
  url:       process.env.GLPI_URL        || "",
  appToken:  process.env.GLPI_APP_TOKEN  || "",
  userToken: process.env.GLPI_USER_TOKEN || "",
});

const fortigate = new FortiGateConnector({
  logPath: process.env.FORTIGATE_LOG_PATH || "/mnt/nas/syslog/fortigate.log",
});

const satisfaction = new SatisfactionConnector({
  url: process.env.SATISFACTION_API_URL || "",
});

const budget = new BudgetConnector({
  url:    process.env.BUDGET_API_URL || "",
  apiKey: process.env.KPI_API_KEY    || "",
});

// ─── DB ───────────────────────────────────────────────────────────────────────
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false,
});

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kpi_users (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      email         TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'viewer',
      created_at    TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS kpi_snapshots (
      id         TEXT PRIMARY KEY,
      source     TEXT NOT NULL,
      data       JSONB NOT NULL,
      captured_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS kpi_manual_values (
      id         TEXT PRIMARY KEY,
      kpi_key    TEXT NOT NULL,
      value      NUMERIC NOT NULL,
      month      INTEGER NOT NULL,
      year       INTEGER NOT NULL,
      note       TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(kpi_key, month, year)
    );

    CREATE INDEX IF NOT EXISTS idx_snapshots_source ON kpi_snapshots(source);
    CREATE INDEX IF NOT EXISTS idx_snapshots_date ON kpi_snapshots(captured_at);
    CREATE INDEX IF NOT EXISTS idx_manual_kpi ON kpi_manual_values(kpi_key, year, month);
  `);

  // Admin
  const admin = await pool.query("SELECT id FROM kpi_users WHERE role='admin' LIMIT 1");
  if (!admin.rows.length) {
    const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD || "Admin@2026", 10);
    await pool.query(
      "INSERT INTO kpi_users (id,name,email,password_hash,role) VALUES ($1,$2,$3,$4,'admin')",
      [uuidv4(), "DSI Admin", process.env.ADMIN_EMAIL || "admin@arwamedic.ma", hash]
    );
  }
  console.log("✅ KPI DB initialized");
}

// ─── Middleware ───────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "http://localhost:5175").split(",");
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (allowedOrigins.some(o => origin.startsWith(o.trim()))) return cb(null, true);
    cb(new Error("CORS: " + origin));
  },
  credentials: true,
}));
app.use(express.json());

const auth = (roles = []) => (req, res, next) => {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return res.status(401).json({ error: "Token manquant" });
  try {
    const p = jwt.verify(h.split(" ")[1], JWT_SECRET);
    if (roles.length && !roles.includes(p.role)) return res.status(403).json({ error: "Accès refusé" });
    req.user = p;
    next();
  } catch { res.status(401).json({ error: "Token invalide" }); }
};

app.get("/health", (_, res) => res.json({ status: "ok", service: "kpi-api", ts: new Date() }));

// ─── AUTH ─────────────────────────────────────────────────────────────────────
app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;
  try {
    const { rows } = await pool.query("SELECT * FROM kpi_users WHERE email=$1", [email?.toLowerCase()]);
    if (!rows.length) return res.status(401).json({ error: "Identifiants incorrects" });
    const ok = await bcrypt.compare(password, rows[0].password_hash);
    if (!ok) return res.status(401).json({ error: "Identifiants incorrects" });
    const u = rows[0];
    const token = jwt.sign({ id:u.id, name:u.name, email:u.email, role:u.role }, JWT_SECRET, { expiresIn:"8h" });
    res.json({ token, user: { id:u.id, name:u.name, email:u.email, role:u.role } });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ─── LIVE KPIs (appels directs aux sources) ───────────────────────────────────
app.get("/api/live/zabbix", auth(), async (_, res) => {
  if (!process.env.ZABBIX_URL) return res.json({ source:"zabbix", error:"Non configuré", configured:false });
  res.json(await zabbix.getKPIs());
});

app.get("/api/live/glpi", auth(), async (_, res) => {
  if (!process.env.GLPI_URL) return res.json({ source:"glpi", error:"Non configuré", configured:false });
  res.json(await glpi.getKPIs());
});

app.get("/api/live/fortigate", auth(), async (_, res) => {
  res.json(await fortigate.getKPIs());
});

app.get("/api/live/satisfaction", auth(), async (req, res) => {
  if (!process.env.SATISFACTION_API_URL) return res.json({ source:"satisfaction", error:"Non configuré", configured:false });
  res.json(await satisfaction.getKPIs(req.query.year));
});

app.get("/api/live/budget", auth(), async (req, res) => {
  if (!process.env.BUDGET_API_URL) return res.json({ source:"budget", error:"Non configuré", configured:false });
  res.json(await budget.getKPIs(req.query.year));
});

// ─── DASHBOARD COMPLET (toutes sources en parallèle) ─────────────────────────
app.get("/api/dashboard", auth(), async (req, res) => {
  const year = parseInt(req.query.year) || new Date().getFullYear();
  const [
    zabbixData,
    glpiData,
    fortigateData,
    satisfactionData,
    budgetData,
    manualKPIs,
    recentSnapshots,
  ] = await Promise.all([
    process.env.ZABBIX_URL ? zabbix.getKPIs() : { source:"zabbix", configured:false },
    process.env.GLPI_URL   ? glpi.getKPIs()   : { source:"glpi",   configured:false },
    fortigate.getKPIs(),
    process.env.SATISFACTION_API_URL ? satisfaction.getKPIs(year) : { source:"satisfaction", configured:false },
    process.env.BUDGET_API_URL ? budget.getKPIs(year) : { source:"budget", configured:false },
    pool.query("SELECT * FROM kpi_manual_values WHERE year=$1 ORDER BY month DESC", [year]),
    pool.query("SELECT * FROM kpi_snapshots WHERE captured_at > NOW()-INTERVAL '7 days' ORDER BY captured_at DESC LIMIT 50"),
  ]);

  // Sauvegarder snapshot
  const snapshot = { zabbix:zabbixData, glpi:glpiData, fortigate:fortigateData, satisfaction:satisfactionData, budget:budgetData };
  await pool.query(
    "INSERT INTO kpi_snapshots (id,source,data) VALUES ($1,'all',$2)",
    [uuidv4(), JSON.stringify(snapshot)]
  ).catch(()=>{});

  res.json({
    timestamp: new Date().toISOString(),
    year,
    sources: { zabbix:zabbixData, glpi:glpiData, fortigate:fortigateData, satisfaction:satisfactionData, budget:budgetData },
    manual: manualKPIs.rows,
    recentSnapshots: recentSnapshots.rows.slice(0,10),
  });
});

// ─── VALEURS MANUELLES ────────────────────────────────────────────────────────
app.get("/api/manual-kpis", auth(), async (req, res) => {
  const { year } = req.query;
  try {
    const { rows } = await pool.query(
      "SELECT * FROM kpi_manual_values WHERE year=$1 ORDER BY kpi_key, month",
      [year || new Date().getFullYear()]
    );
    res.json(rows);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/manual-kpis", auth(["admin","manager"]), async (req, res) => {
  const { kpi_key, value, month, year, note } = req.body;
  if (!kpi_key || value===undefined || !month || !year) return res.status(400).json({ error: "Champs requis" });
  try {
    const { rows } = await pool.query(
      `INSERT INTO kpi_manual_values (id,kpi_key,value,month,year,note,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (kpi_key,month,year) DO UPDATE SET value=$3, note=$6, created_by=$7
       RETURNING *`,
      [uuidv4(), kpi_key, value, month, year, note||null, req.user.id]
    );
    res.status(201).json(rows[0]);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete("/api/manual-kpis/:id", auth(["admin"]), async (req, res) => {
  try {
    await pool.query("DELETE FROM kpi_manual_values WHERE id=$1", [req.params.id]);
    res.json({ deleted: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ─── HISTORIQUE ───────────────────────────────────────────────────────────────
app.get("/api/history", auth(), async (req, res) => {
  const { source, days = 30 } = req.query;
  try {
    let q = "SELECT * FROM kpi_snapshots WHERE captured_at > NOW()-($1::integer * INTERVAL '1 day')";
    const params = [days];
    if (source) { params.push(source); q += ` AND source=$${params.length}`; }
    q += " ORDER BY captured_at DESC LIMIT 200";
    const { rows } = await pool.query(q, params);
    res.json(rows);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ─── CRON: collecte automatique toutes les 15 minutes ─────────────────────────
cron.schedule("*/15 * * * *", async () => {
  console.log("🔄 Cron: collecte KPIs...");
  try {
    const sources = await Promise.all([
      process.env.ZABBIX_URL ? zabbix.getKPIs() : null,
      process.env.GLPI_URL   ? glpi.getKPIs()   : null,
      fortigate.getKPIs(),
      process.env.SATISFACTION_API_URL ? satisfaction.getKPIs() : null,
      process.env.BUDGET_API_URL ? budget.getKPIs() : null,
    ]);
    for (const src of sources.filter(Boolean)) {
      if (src.source) {
        await pool.query("INSERT INTO kpi_snapshots (id,source,data) VALUES ($1,$2,$3)",
          [uuidv4(), src.source, JSON.stringify(src)]).catch(()=>{});
      }
    }
    // Nettoyer les snapshots > 90 jours
    await pool.query("DELETE FROM kpi_snapshots WHERE captured_at < NOW()-INTERVAL '90 days'").catch(()=>{});
    console.log("✅ Cron: collecte terminée");
  } catch(e) { console.error("❌ Cron error:", e.message); }
});

initDB().then(() => app.listen(PORT, () => console.log(`📊 KPI API on port ${PORT}`))).catch(err => {
  console.error("❌ KPI DB init failed:", err); process.exit(1);
});
