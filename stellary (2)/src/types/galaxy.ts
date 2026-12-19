export type SkyKind = 'star' | 'planet' | 'nebula' | 'comet' | 'galaxy' | 'blackhole';

export type Mood = 'angry' | 'sad' | 'happy' | 'calm';

export const SKY_KINDS: SkyKind[] = [
  'star',
  'planet',
  'nebula',
  'comet',
  'galaxy',
  'blackhole',
];

export const SKY_COLORS: string[] = [
  '#ffd98a',
  '#ff7aa8',
  '#7ab8ff',
  '#b693ff',
  '#7affd1',
];

export const MOOD_META: Record<
  Mood,
  {
    label: string;
    color: string;
    defaultKind: SkyKind;
  }
> = {
  angry: {
    label: 'angry',
    color: '#ff7aa8',
    defaultKind: 'star',
  },
  sad: {
    label: 'sad',
    color: '#7ab8ff',
    defaultKind: 'star',
  },
  happy: {
    label: 'happy',
    color: '#ffd98a',
    defaultKind: 'star',
  },
  calm: {
    label: 'calm',
    color: '#b693ff',
    defaultKind: 'nebula',
  },
};

export interface UserProfile {
  username: string;
  email: string;
  createdAt: string;
}

export interface SkyPage {
  id: string;
  userId: string;
  title?: string;
  kind: SkyKind;
  mood?: Mood;
  color: string;
  text: string;
  tags?: string[];
  authorName: string;
  x: number;
  y: number;
  photoDataUrl: string | null;
  createdAt: string;
  seed: number;
  born: number;
  isOwner?: boolean;
  reactionsCount?: number;
  img?: HTMLImageElement | null;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function placeNewSkyPage(existing: SkyPage[]): { x: number; y: number } {
  for (let n = 0; n < 40; n++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * (500 + existing.length * 18);
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    if (existing.every((e) => Math.hypot(e.x - x, e.y - y) > 70)) {
      return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
    }
  }
  const a = Math.random() * Math.PI * 2;
  const d = 600 + existing.length * 20;
  return {
    x: Number((Math.cos(a) * d).toFixed(2)),
    y: Number((Math.sin(a) * d).toFixed(2)),
  };
}

export function mapEntryToGalaxy3D(
  x: number,
  y: number,
  seed: number,
): { x: number; y: number; z: number } {
  const angle = Math.atan2(y, x);
  const rawDist = Math.hypot(x, y);
  const radius = 9.5 + Math.min(36.5, (rawDist / 650) * 34);
  const heightNorm = ((seed % 1000) / 1000) * 2 - 1;
  const posY = heightNorm * 2.8;
  return {
    x: Math.cos(angle) * radius,
    y: posY,
    z: Math.sin(angle) * radius,
  };
}

export function extractHashtags(text: string, explicitTags?: string[]): string[] {
  const result = new Set<string>();
  if (Array.isArray(explicitTags)) {
    explicitTags.forEach((t) => {
      const cleaned = t.trim().replace(/^#/, '').toLowerCase();
      if (cleaned) result.add(`#${cleaned}`);
    });
  }
  const matches = text.match(/#[a-zA-Z0-9_]{2,32}/g);
  if (matches) {
    matches.forEach((m) => result.add(m.toLowerCase()));
  }
  return Array.from(result);
}
