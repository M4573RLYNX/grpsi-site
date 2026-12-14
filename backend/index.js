const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
require('dotenv').config();
const { neon } = require('@neondatabase/serverless');
const { kv } = process.env.KV_URL ? require('@vercel/kv') : { kv: null };
const bcrypt = require('bcryptjs');

const app = express();
const PORT = process.env.PORT || 5000;
const DB_PATH = path.join(__dirname, 'data', 'db.json');
const JWT_SECRET = process.env.JWT_SECRET || 'gprsi-maritime-secret-2024';

const IS_CLOUD = !!process.env.KV_URL;
const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null;

// --- HYBRID DATA LAYER ---
// Priority: Neon Postgres (DATABASE_URL) -> Vercel KV (KV_URL) -> local db.json

// Content key (Neon row key / Vercel KV key)
const MARITIME_DATA_KEY = 'gprsi_site_content';
const STORAGE = sql ? 'neon' : (IS_CLOUD && kv) ? 'vercel-kv' : 'local-file';

// Throws when content can't be loaded. Never returns blank data on failure,
// so the admin panel can't load empty content and save it over the real thing.
const readDB = async () => {
    if (sql) {
        const rows = await sql`SELECT data FROM site_content WHERE key = ${MARITIME_DATA_KEY}`;
        if (!rows[0]?.data) throw new Error(`No '${MARITIME_DATA_KEY}' row in Neon table site_content. Run scripts/migrate-to-neon.mjs against this database.`);
        return rows[0].data;
    }

    if (IS_CLOUD && kv) {
        const data = await kv.get(MARITIME_DATA_KEY);
        if (!data) throw new Error(`Vercel KV key '${MARITIME_DATA_KEY}' is empty.`);
        return data;
    }

    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
};

// Strip anything that looks like a connection string before exposing an error.
const safeMessage = (err) => String(err?.message || err).replace(/\w+:\/\/[^\s'"]+/g, '<redacted-url>');

const writeDB = async (data) => {
    if (sql) {
        try {
            await sql`
                INSERT INTO site_content (key, data, updated_at)
                VALUES (${MARITIME_DATA_KEY}, ${JSON.stringify(data)}::jsonb, now())
                ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
            return true;
        } catch (err) {
            console.error("Neon Sync Error:", err);
            return false;
        }
    }

    if (IS_CLOUD && kv) {
        try {
            await kv.set(MARITIME_DATA_KEY, data);
            return true;
        } catch (err) {
            console.error("Cloud Sync Error:", err);
            return false;
        }
    }

    try {
        fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 4), 'utf8');
        return true;
    } catch (err) {
        console.error("Critical: Failed to sync maritime database to disk:", err);
        return false;
    }
};

// Sites allowed to call this API from the browser. Add more without a code change
// via the ALLOWED_ORIGINS env var (comma-separated, e.g. "https://staging.grpsi.com").
const ALLOWED_ORIGINS = [
    'https://grpsi.com',
    'https://www.grpsi.com',
    'https://grpsi-site.vercel.app',
    'http://localhost:3000',
    'http://localhost:5000',
    ...(process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean),
];

app.use(cors({
    origin: ALLOWED_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept']
}));

// CORS is handled globally by app.use(cors(...)) above.

app.use(express.json());

// Middleware to Authenticate JWT
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.status(401).json({ error: "Access Denied. No token provided." });

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return res.status(403).json({ error: "Token is invalid or expired." });
        req.user = user;
        next();
    });
};

// --- END HYBRID LAYER ---

// --- AUTH ROUTES ---

app.post('/api/auth/login', (req, res) => {
    const { password } = req.body;

    // For production, this should be against a real db hash
    if (password === (process.env.ADMIN_PASSWORD || 'admin123')) {
        const token = jwt.sign({ user: 'admin' }, JWT_SECRET, { expiresIn: '1h' });
        return res.json({ token });
    }

    res.status(401).json({ error: "Invalid credentials" });
});

// --- API ROUTES ---

// Storage diagnostics (Public, no secrets)
app.get('/api/health', async (req, res) => {
    const info = {
        storage: STORAGE,
        env: {
            DATABASE_URL: !!process.env.DATABASE_URL,
            KV_URL: !!process.env.KV_URL,
            JWT_SECRET: !!process.env.JWT_SECRET,
            ADMIN_PASSWORD: !!process.env.ADMIN_PASSWORD,
        },
    };
    try {
        const data = await readDB();
        res.json({ ok: true, ...info, projects: data.projects?.length ?? 0, services: data.services?.length ?? 0 });
    } catch (err) {
        res.status(503).json({ ok: false, ...info, error: safeMessage(err) });
    }
});

// Get All Content (Public)
app.get('/api/content', async (req, res) => {
    const data = await readDB();
    res.json(data);
});

// Specific Collection Routes (Backward Compatibility)
app.get('/api/services', async (req, res) => {
    const data = await readDB();
    res.json(data.services || []);
});

app.get('/api/projects', async (req, res) => {
    const data = await readDB();
    res.json(data.projects || []);
});

app.get('/api/about', async (req, res) => {
    const data = await readDB();
    res.json(data.about || {});
});

// Verify an admin token (used by the frontend to authorize cache revalidation)
app.get('/api/admin/verify', authenticateToken, (req, res) => {
    res.json({ ok: true });
});

// Admin Update Content (Protected)
app.post('/api/admin/update', authenticateToken, async (req, res) => {
    const { collection, itemIndex, updatedItem, fullCollection } = req.body;
    const db = await readDB();

    if (fullCollection && collection) {
        // Update entire collection (About object or Array)
        db[collection] = fullCollection;
    } else if (collection && itemIndex !== undefined && updatedItem) {
        // Update specific item in array
        if (Array.isArray(db[collection])) {
            db[collection][itemIndex] = updatedItem;
        } else {
            return res.status(400).json({ error: "Collection is not an array for indexed update." });
        }
    } else {
        return res.status(400).json({ error: "Invalid payload. Provide collection and either itemIndex+updatedItem or fullCollection." });
    }

    if (await writeDB(db)) {
        res.json({ message: "Content updated successfully", db });
    } else {
        res.status(500).json({ error: "Failed to write to database." });
    }
});

// Express 5 forwards rejected async handlers here (e.g. readDB failures).
app.use((err, req, res, next) => {
    console.error(`[${STORAGE}] ${req.method} ${req.path} failed:`, err);
    res.status(503).json({ error: `Content database unavailable (${STORAGE}): ${safeMessage(err)}` });
});

app.listen(PORT, () => {
    console.log(`GPRSI Backend Port: ${PORT}`);
});
