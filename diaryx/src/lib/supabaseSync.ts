import { hashString, type SkyPage, type UserProfile } from '../types/galaxy';

export async function syncProfileToDb(profile: {
  username: string;
  email: string;
}): Promise<boolean> {
  try {
    const res = await fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: profile.username,
        email: profile.email,
      }),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { ok?: boolean; persisted?: string };
    return Boolean(json.ok && json.persisted === 'supabase');
  } catch {
    return false;
  }
}

export async function fetchEntriesFromDb(email: string): Promise<SkyPage[] | null> {
  try {
    const res = await fetch(
      `/api/entries?email=${encodeURIComponent(email.trim().toLowerCase())}`,
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok?: boolean;
      persisted?: string;
      entries?: Array<Partial<SkyPage>>;
    };
    if (!json.ok || json.persisted !== 'supabase' || !Array.isArray(json.entries)) {
      return null;
    }
    return json.entries.map((row) => {
      const id = row.id || crypto.randomUUID();
      return {
        id,
        userId: row.userId || email.trim().toLowerCase(),
        title: row.title || '',
        kind: row.kind || 'star',
        mood: row.mood || 'calm',
        color: row.color || '#ffd98a',
        text: row.text || '',
        tags: Array.isArray(row.tags) ? row.tags : [],
        authorName: row.authorName || '',
        x: Number(row.x ?? 0),
        y: Number(row.y ?? 0),
        photoDataUrl: row.photoDataUrl ?? null,
        createdAt: row.createdAt || new Date().toISOString(),
        seed: Number(row.seed || hashString(id)),
        born: -1,
      };
    });
  } catch {
    return null;
  }
}

export async function saveEntryToDb(
  profile: UserProfile,
  page: SkyPage,
): Promise<boolean> {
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
    if (!res.ok) return false;
    const json = (await res.json()) as { ok?: boolean; persisted?: string };
    return Boolean(json.ok && json.persisted === 'supabase');
  } catch {
    return false;
  }
}

export async function deleteEntryFromDb(
  email: string,
  pageId: string,
): Promise<boolean> {
  try {
    const res = await fetch(
      `/api/entries/${encodeURIComponent(pageId)}?email=${encodeURIComponent(email.trim().toLowerCase())}`,
      { method: 'DELETE' },
    );
    if (!res.ok) return false;
    const json = (await res.json()) as { ok?: boolean; persisted?: string };
    return Boolean(json.ok && json.persisted === 'supabase');
  } catch {
    return false;
  }
}
