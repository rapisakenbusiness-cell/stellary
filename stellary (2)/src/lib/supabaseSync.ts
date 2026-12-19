import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { hashString, type SkyPage, type UserProfile } from '../types/galaxy';

const isKnownStaticHost = () => {
  if (typeof window === 'undefined') return false;
  const { hostname, protocol } = window.location;
  return (
    protocol === 'file:' ||
    hostname.endsWith('.github.io') ||
    hostname.endsWith('.vercel.app') ||
    hostname.endsWith('.pages.dev') ||
    hostname.endsWith('.netlify.app')
  );
};

let browserSupabase: SupabaseClient | null | undefined;

function getBrowserSupabase(): SupabaseClient | null {
  if (browserSupabase !== undefined) return browserSupabase;
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  browserSupabase = url && key ? createClient(url, key) : null;
  return browserSupabase;
}

function mapRemoteRow(
  row: Partial<SkyPage> & Record<string, unknown>,
  viewerEmail: string,
): SkyPage {
  const id = String(row.id || crypto.randomUUID());
  const rowEmail =
    typeof row.profile_email === 'string'
      ? row.profile_email.trim().toLowerCase()
      : '';
  const hasServerIsOwner = typeof row.isOwner === 'boolean';
  const isOwner = hasServerIsOwner
    ? Boolean(row.isOwner)
    : Boolean(viewerEmail && rowEmail && rowEmail === viewerEmail);
  const safeUserId =
    typeof row.userId === 'string' && row.userId.length > 0 && !row.userId.includes('@')
      ? row.userId
      : rowEmail
        ? String(hashString(rowEmail))
        : '';

  return {
    id,
    userId: safeUserId,
    isOwner,
    title: typeof row.title === 'string' ? row.title : '',
    kind: (row.kind as SkyPage['kind']) || 'star',
    mood: (row.mood as SkyPage['mood']) || 'calm',
    color: typeof row.color === 'string' ? row.color : '#ffd98a',
    text: typeof row.text === 'string' ? row.text : '',
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    authorName:
      typeof row.authorName === 'string'
        ? row.authorName
        : typeof row.author_name === 'string'
          ? row.author_name
          : '',
    x: Number(row.x ?? 0),
    y: Number(row.y ?? 0),
    photoDataUrl:
      typeof row.photoDataUrl === 'string'
        ? row.photoDataUrl
        : typeof row.photo_data_url === 'string'
          ? row.photo_data_url
          : null,
    createdAt:
      typeof row.createdAt === 'string'
        ? row.createdAt
        : typeof row.created_at === 'string'
          ? row.created_at
          : new Date().toISOString(),
    seed: Number(row.seed || hashString(id)),
    reactionsCount: Math.max(
      0,
      Math.trunc(Number(row.reactionsCount ?? row.reactions_count ?? 0) || 0),
    ),
    born: -1,
  };
}

async function syncProfileDirect(profile: {
  username: string;
  email: string;
}): Promise<boolean> {
  const sb = getBrowserSupabase();
  if (!sb) return false;
  try {
    const { error } = await sb.from('diary_profiles').upsert(
      {
        username: profile.username.trim().slice(0, 40),
        email: profile.email.trim().toLowerCase(),
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'email' },
    );
    return !error;
  } catch {
    return false;
  }
}

export async function syncProfileToDb(profile: {
  username: string;
  email: string;
}): Promise<boolean> {
  if (isKnownStaticHost()) {
    return syncProfileDirect(profile);
  }

  try {
    const res = await fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: profile.username,
        email: profile.email,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { ok?: boolean; persisted?: string };
      if (json.ok && json.persisted === 'supabase') return true;
    }
  } catch {
    // Fall through to direct browser client if configured
  }

  return syncProfileDirect(profile);
}

async function fetchPublicEntriesDirect(cleanEmail: string): Promise<SkyPage[] | null> {
  const sb = getBrowserSupabase();
  if (!sb) return null;
  try {
    let { data, error } = await sb
      .from('sky_pages')
      .select(
        'id, profile_email, title, kind, mood, color, text, tags, author_name, x, y, photo_data_url, seed, reactions_count, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(500);
    if (error && /reactions_count|schema cache|does not exist/i.test(error.message || '')) {
      const fallback = await sb
        .from('sky_pages')
        .select(
          'id, profile_email, title, kind, mood, color, text, tags, author_name, x, y, photo_data_url, seed, created_at',
        )
        .order('created_at', { ascending: false })
        .limit(500);
      data = fallback.data as typeof data;
      error = fallback.error;
    }
    if (error || !Array.isArray(data)) return null;
    return data.map((row) =>
      mapRemoteRow(row as Record<string, unknown>, cleanEmail),
    );
  } catch {
    return null;
  }
}

export async function fetchPublicEntriesFromDb(
  viewerEmail?: string | null,
): Promise<SkyPage[] | null> {
  const cleanEmail = (viewerEmail || '').trim().toLowerCase();

  if (isKnownStaticHost()) {
    return fetchPublicEntriesDirect(cleanEmail);
  }

  try {
    const qs = cleanEmail ? `?email=${encodeURIComponent(cleanEmail)}` : '';
    const res = await fetch(`/api/entries${qs}`, { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        persisted?: string;
        entries?: Array<Partial<SkyPage>>;
      };
      if (json.ok && json.persisted === 'supabase' && Array.isArray(json.entries)) {
        return json.entries.map((row) =>
          mapRemoteRow(row as Record<string, unknown>, cleanEmail),
        );
      }
    }
  } catch {
    // Fall through to direct browser client if configured
  }

  return fetchPublicEntriesDirect(cleanEmail);
}

async function saveEntryDirect(profile: UserProfile, page: SkyPage): Promise<boolean> {
  const sb = getBrowserSupabase();
  if (!sb) return false;
  try {
    const { error } = await sb.from('sky_pages').upsert(
      {
        id: page.id,
        profile_email: profile.email.trim().toLowerCase(),
        title: page.title || '',
        kind: page.kind,
        mood: page.mood || 'calm',
        color: page.color,
        text: page.text,
        tags: page.tags || [],
        author_name: page.authorName,
        x: page.x,
        y: page.y,
        photo_data_url: page.photoDataUrl,
        seed: Math.trunc(page.seed || 0),
        created_at: page.createdAt,
      },
      { onConflict: 'id' },
    );
    return !error;
  } catch {
    return false;
  }
}

export async function saveEntryToDb(
  profile: UserProfile,
  page: SkyPage,
): Promise<boolean> {
  if (isKnownStaticHost()) {
    return saveEntryDirect(profile, page);
  }

  try {
    const res = await fetch('/api/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: profile.email,
        id: page.id,
        title: page.title || '',
        kind: page.kind,
        mood: page.mood || 'calm',
        color: page.color,
        text: page.text,
        tags: page.tags || [],
        authorName: page.authorName,
        x: page.x,
        y: page.y,
        photoDataUrl: page.photoDataUrl,
        seed: page.seed,
        createdAt: page.createdAt,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { ok?: boolean; persisted?: string };
      if (json.ok && json.persisted === 'supabase') return true;
    }
  } catch {
    // Fall through to direct browser client if configured
  }

  return saveEntryDirect(profile, page);
}

async function deleteEntryDirect(cleanEmail: string, pageId: string): Promise<boolean> {
  const sb = getBrowserSupabase();
  if (!sb) return false;
  try {
    const { error } = await sb
      .from('sky_pages')
      .delete()
      .eq('id', pageId)
      .eq('profile_email', cleanEmail);
    return !error;
  } catch {
    return false;
  }
}

export async function deleteEntryFromDb(
  email: string,
  pageId: string,
): Promise<boolean> {
  const cleanEmail = email.trim().toLowerCase();

  if (isKnownStaticHost()) {
    return deleteEntryDirect(cleanEmail, pageId);
  }

  try {
    const res = await fetch(
      `/api/entries/${encodeURIComponent(pageId)}?email=${encodeURIComponent(cleanEmail)}`,
      { method: 'DELETE' },
    );
    if (res.ok) {
      const json = (await res.json()) as { ok?: boolean; persisted?: string };
      if (json.ok && json.persisted === 'supabase') return true;
    }
  } catch {
    // Fall through to direct browser client if configured
  }

  return deleteEntryDirect(cleanEmail, pageId);
}

async function toggleReactionDirect(
  pageId: string,
  delta: 1 | -1,
): Promise<{ ok: boolean; count?: number }> {
  const sb = getBrowserSupabase();
  if (!sb) return { ok: false };
  try {
    const rpcRes = await sb.rpc('adjust_sky_reaction', {
      target_id: pageId,
      delta,
    });
    if (!rpcRes.error && typeof rpcRes.data === 'number') {
      return { ok: true, count: rpcRes.data };
    }

    const { data: row, error: readErr } = await sb
      .from('sky_pages')
      .select('reactions_count')
      .eq('id', pageId)
      .maybeSingle();
    if (readErr || !row) return { ok: false };
    const nextCount = Math.max(0, Number(row.reactions_count ?? 0) + delta);
    const { error: updateErr } = await sb
      .from('sky_pages')
      .update({ reactions_count: nextCount })
      .eq('id', pageId);
    if (updateErr) return { ok: false };
    return { ok: true, count: nextCount };
  } catch {
    return { ok: false };
  }
}

export async function toggleReactionInDb(
  pageId: string,
  delta: 1 | -1,
): Promise<{ ok: boolean; count?: number }> {
  if (isKnownStaticHost()) {
    return toggleReactionDirect(pageId, delta);
  }

  try {
    const res = await fetch(`/api/entries/${encodeURIComponent(pageId)}/react`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        persisted?: string;
        reactionsCount?: number;
      };
      if (json.ok && json.persisted === 'supabase') {
        return {
          ok: true,
          count:
            typeof json.reactionsCount === 'number'
              ? json.reactionsCount
              : undefined,
        };
      }
      if (json.ok) {
        return { ok: false };
      }
    }
  } catch {
    // Fall through to direct browser client if configured
  }

  return toggleReactionDirect(pageId, delta);
}
