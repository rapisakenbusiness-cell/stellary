import {
  hashString,
  type Mood,
  type SkyKind,
  type SkyPage,
  type UserProfile,
} from '../types/galaxy';

const PROFILE_KEY = 'rant_galaxy_profile_v1';
const entriesKeyFor = (email: string) =>
  `rant_galaxy_entries_v1_${email.trim().toLowerCase()}`;

export function isValidEmailFormat(email: string): boolean {
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function loadUserProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    if (!parsed.username || !parsed.email) return null;
    return {
      username: parsed.username,
      email: parsed.email,
      createdAt: parsed.createdAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveUserProfile(profile: UserProfile): void {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export function loadProfileEntries(email: string): SkyPage[] {
  try {
    const raw = localStorage.getItem(entriesKeyFor(email));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Partial<SkyPage>>;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((row) => {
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
        seed: row.seed || hashString(id),
        born: -1,
      };
    });
  } catch {
    return [];
  }
}

export function saveProfileEntries(email: string, pages: SkyPage[]): void {
  const serializable = pages.map((p) => ({
    id: p.id,
    userId: p.userId,
    title: p.title || '',
    kind: p.kind,
    mood: p.mood || 'calm',
    color: p.color,
    text: p.text,
    tags: p.tags || [],
    authorName: p.authorName,
    x: p.x,
    y: p.y,
    photoDataUrl: p.photoDataUrl,
    createdAt: p.createdAt,
    seed: p.seed,
  }));
  localStorage.setItem(entriesKeyFor(email), JSON.stringify(serializable));
}

export function createProfileEntry(
  profile: UserProfile,
  payload: {
    title?: string;
    kind: SkyKind;
    mood: Mood;
    color: string;
    text: string;
    tags: string[];
    authorName: string;
    x: number;
    y: number;
    photoDataUrl: string | null;
  },
  existing: SkyPage[],
): SkyPage {
  const id = crypto.randomUUID();
  const created: SkyPage = {
    id,
    userId: profile.email.trim().toLowerCase(),
    title: payload.title?.trim() || '',
    kind: payload.kind,
    mood: payload.mood,
    color: payload.color,
    text: payload.text,
    tags: payload.tags,
    authorName: payload.authorName || profile.username,
    x: payload.x,
    y: payload.y,
    photoDataUrl: payload.photoDataUrl,
    createdAt: new Date().toISOString(),
    seed: hashString(id),
    born: performance.now(),
  };
  saveProfileEntries(profile.email, [created, ...existing]);
  return created;
}

export function deleteProfileEntry(
  email: string,
  pageId: string,
  existing: SkyPage[],
): SkyPage[] {
  const next = existing.filter((p) => p.id !== pageId);
  saveProfileEntries(email, next);
  return next;
}
