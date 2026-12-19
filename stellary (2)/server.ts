import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '10mb' }));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_KINDS = new Set([
  'star',
  'planet',
  'nebula',
  'comet',
  'galaxy',
  'blackhole',
]);
const VALID_MOODS = new Set(['angry', 'sad', 'happy', 'calm']);
const PHOTO_DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function getSupabaseClient(): SupabaseClient | null {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (!clean || clean.length > 120 || !EMAIL_RE.test(clean)) return null;
  return clean;
}

function normalizeUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().slice(0, 40);
  if (!clean) return null;
  return clean;
}

function hashOwnerId(email: string): string {
  return crypto
    .createHash('sha256')
    .update(email.trim().toLowerCase())
    .digest('hex')
    .slice(0, 16);
}

let warnedSchemaMismatch = false;

function isSchemaMismatchError(error: {
  code?: string;
  message?: string;
} | null): boolean {
  if (!error) return false;
  if (
    error.code === 'PGRST205' ||
    error.code === 'PGRST204' ||
    error.code === '42P01' ||
    error.code === '42703' ||
    error.code === '42501'
  ) {
    return true;
  }
  const msg = error.message || '';
  return /schema cache|does not exist|row-level security/i.test(msg);
}

function warnSchemaOnce(detail: string) {
  if (warnedSchemaMismatch) return;
  warnedSchemaMismatch = true;
  console.warn(
    `[supabase] Schema not migrated yet (${detail}). Run supabase/schema.sql in Supabase SQL Editor; using localStorage fallback until then.`,
  );
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, supabaseConfigured: Boolean(getSupabaseClient()) });
});

app.post('/api/profile', async (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const email = normalizeEmail(req.body?.email);

  if (!username || !email) {
    res.status(400).json({ ok: false, error: 'Invalid username or email' });
    return;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    res.json({ ok: true, persisted: 'local_only' });
    return;
  }

  try {
    const { error } = await supabase.from('diary_profiles').upsert(
      {
        username,
        email,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'email' },
    );

    if (error) {
      if (isSchemaMismatchError(error)) {
        warnSchemaOnce(error.message);
        res.json({ ok: true, persisted: 'local_only', schemaMissing: true });
        return;
      }
      console.error('[supabase] profile upsert error:', error.message);
      res.status(502).json({ ok: false, error: 'Database write failed' });
      return;
    }

    res.json({ ok: true, persisted: 'supabase' });
  } catch (err) {
    console.error('[supabase] profile error:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

app.get('/api/entries', async (req, res) => {
  const viewerEmail = normalizeEmail(req.query.email);

  const supabase = getSupabaseClient();
  if (!supabase) {
    res.json({ ok: true, persisted: 'local_only', entries: [] });
    return;
  }

  try {
    let { data, error } = await supabase
      .from('sky_pages')
      .select(
        'id, profile_email, title, kind, mood, color, text, tags, author_name, x, y, photo_data_url, seed, reactions_count, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(500);

    if (error && isSchemaMismatchError(error) && /reactions_count/i.test(error.message || '')) {
      const fallback = await supabase
        .from('sky_pages')
        .select(
          'id, profile_email, title, kind, mood, color, text, tags, author_name, x, y, photo_data_url, seed, created_at',
        )
        .order('created_at', { ascending: false })
        .limit(500);
      data = fallback.data as typeof data;
      error = fallback.error;
    }

    if (error) {
      if (isSchemaMismatchError(error)) {
        warnSchemaOnce(error.message);
        res.json({
          ok: true,
          persisted: 'local_only',
          schemaMissing: true,
          entries: [],
        });
        return;
      }
      console.error('[supabase] entries select error:', error.message);
      res.status(502).json({ ok: false, error: 'Database read failed' });
      return;
    }

    const entries = (data ?? []).map((row) => {
      const rowEmail =
        typeof row.profile_email === 'string'
          ? row.profile_email.trim().toLowerCase()
          : '';
      const isOwner = Boolean(viewerEmail && rowEmail && rowEmail === viewerEmail);
      const rawCount = Number((row as Record<string, unknown>).reactions_count ?? 0);
      return {
        id: String(row.id),
        userId: rowEmail ? hashOwnerId(rowEmail) : '',
        isOwner,
        reactionsCount: Number.isFinite(rawCount) && rawCount >= 0 ? Math.trunc(rawCount) : 0,
        title: typeof row.title === 'string' ? row.title : '',
        kind: VALID_KINDS.has(row.kind) ? row.kind : 'star',
        mood: VALID_MOODS.has(row.mood) ? row.mood : 'calm',
        color: typeof row.color === 'string' ? row.color : '#ffd98a',
        text: typeof row.text === 'string' ? row.text : '',
        tags: Array.isArray(row.tags) ? row.tags : [],
        authorName: typeof row.author_name === 'string' ? row.author_name : '',
        x: Number(row.x ?? 0),
        y: Number(row.y ?? 0),
        photoDataUrl:
          typeof row.photo_data_url === 'string' ? row.photo_data_url : null,
        seed: Number(row.seed ?? 0),
        createdAt:
          typeof row.created_at === 'string'
            ? row.created_at
            : new Date().toISOString(),
      };
    });

    res.json({ ok: true, persisted: 'supabase', entries });
  } catch (err) {
    console.error('[supabase] entries get error:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

app.post('/api/entries', async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
  const kind = typeof req.body?.kind === 'string' ? req.body.kind : 'star';
  const mood = typeof req.body?.mood === 'string' ? req.body.mood : 'calm';
  const color =
    typeof req.body?.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(req.body.color)
      ? req.body.color
      : '#ffd98a';
  const title =
    typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
  const text =
    typeof req.body?.text === 'string' ? req.body.text.slice(0, 2000) : '';
  const authorName =
    typeof req.body?.authorName === 'string'
      ? req.body.authorName.trim().slice(0, 40)
      : '';
  const tags = Array.isArray(req.body?.tags)
    ? req.body.tags
        .filter((t: unknown): t is string => typeof t === 'string')
        .map((t: string) => t.trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 12)
    : [];
  const x = Number(req.body?.x);
  const y = Number(req.body?.y);
  const seed = Number(req.body?.seed ?? 0);
  const rawPhoto = req.body?.photoDataUrl;
  const photoDataUrl =
    typeof rawPhoto === 'string' && PHOTO_DATA_URL_RE.test(rawPhoto)
      ? rawPhoto
      : null;

  if (
    !email ||
    !UUID_RE.test(id) ||
    !VALID_KINDS.has(kind) ||
    !VALID_MOODS.has(mood) ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    res.status(400).json({ ok: false, error: 'Invalid entry payload' });
    return;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    res.json({ ok: true, persisted: 'local_only' });
    return;
  }

  try {
    const { data: existingRow } = await supabase
      .from('sky_pages')
      .select('profile_email')
      .eq('id', id)
      .maybeSingle();

    if (
      existingRow &&
      typeof existingRow.profile_email === 'string' &&
      existingRow.profile_email.trim().toLowerCase() !== email
    ) {
      res.status(403).json({ ok: false, error: 'Cannot modify another user entry' });
      return;
    }

    const { error } = await supabase.from('sky_pages').upsert(
      {
        id,
        profile_email: email,
        title,
        kind,
        mood,
        color,
        text,
        tags,
        author_name: authorName,
        x,
        y,
        photo_data_url: photoDataUrl,
        seed: Number.isFinite(seed) ? Math.trunc(seed) : 0,
        created_at:
          typeof req.body?.createdAt === 'string'
            ? req.body.createdAt
            : new Date().toISOString(),
      },
      { onConflict: 'id' },
    );

    if (error) {
      if (isSchemaMismatchError(error)) {
        warnSchemaOnce(error.message);
        res.json({ ok: true, persisted: 'local_only', schemaMissing: true });
        return;
      }
      console.error('[supabase] entry upsert error:', error.message);
      res.status(502).json({ ok: false, error: 'Database write failed' });
      return;
    }

    res.json({ ok: true, persisted: 'supabase' });
  } catch (err) {
    console.error('[supabase] entry post error:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

app.delete('/api/entries/:id', async (req, res) => {
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const email = normalizeEmail(req.query.email ?? req.body?.email);
  if (!UUID_RE.test(id) || !email) {
    res.status(400).json({ ok: false, error: 'Invalid entry id or email' });
    return;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    res.json({ ok: true, persisted: 'local_only' });
    return;
  }

  try {
    const { error } = await supabase
      .from('sky_pages')
      .delete()
      .eq('id', id)
      .eq('profile_email', email);

    if (error) {
      if (isSchemaMismatchError(error)) {
        warnSchemaOnce(error.message);
        res.json({ ok: true, persisted: 'local_only', schemaMissing: true });
        return;
      }
      console.error('[supabase] entry delete error:', error.message);
      res.status(502).json({ ok: false, error: 'Database delete failed' });
      return;
    }

    res.json({ ok: true, persisted: 'supabase' });
  } catch (err) {
    console.error('[supabase] entry delete error:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

app.post('/api/entries/:id/react', async (req, res) => {
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const delta = Number(req.body?.delta);
  if (!UUID_RE.test(id) || (delta !== 1 && delta !== -1)) {
    res.status(400).json({ ok: false, error: 'Invalid reaction request' });
    return;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    res.json({ ok: true, persisted: 'local_only' });
    return;
  }

  try {
    const rpcRes = await supabase.rpc('adjust_sky_reaction', {
      target_id: id,
      delta,
    });
    if (!rpcRes.error && typeof rpcRes.data === 'number') {
      res.json({ ok: true, persisted: 'supabase', reactionsCount: rpcRes.data });
      return;
    }

    const { data: row, error: readErr } = await supabase
      .from('sky_pages')
      .select('reactions_count')
      .eq('id', id)
      .maybeSingle();

    if (readErr) {
      if (isSchemaMismatchError(readErr)) {
        warnSchemaOnce(readErr.message);
        res.json({ ok: true, persisted: 'local_only', schemaMissing: true });
        return;
      }
      console.error('[supabase] reaction read error:', readErr.message);
      res.status(502).json({ ok: false, error: 'Database read failed' });
      return;
    }

    if (!row) {
      res.status(404).json({ ok: false, error: 'Entry not found' });
      return;
    }

    const current = Number(row.reactions_count ?? 0);
    const nextCount = Math.max(0, (Number.isFinite(current) ? current : 0) + delta);
    const { error: updateErr } = await supabase
      .from('sky_pages')
      .update({ reactions_count: nextCount })
      .eq('id', id);

    if (updateErr) {
      if (isSchemaMismatchError(updateErr)) {
        warnSchemaOnce(updateErr.message);
        res.json({ ok: true, persisted: 'local_only', schemaMissing: true });
        return;
      }
      console.error('[supabase] reaction update error:', updateErr.message);
      res.status(502).json({ ok: false, error: 'Database write failed' });
      return;
    }

    res.json({ ok: true, persisted: 'supabase', reactionsCount: nextCount });
  } catch (err) {
    console.error('[supabase] reaction error:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Rant Galaxy server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
