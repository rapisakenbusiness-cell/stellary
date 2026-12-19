import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { ReadPageModal } from './components/ReadPageModal';
import { SearchModal } from './components/SearchModal';
import { SkyCanvas, type SkyCanvasHandle } from './components/SkyCanvas';
import { WelcomeScreen } from './components/WelcomeScreen';
import { WritePageModal } from './components/WritePageModal';
import {
  createProfileEntry,
  deleteProfileEntry,
  loadProfileEntries,
  loadUserProfile,
  saveUserProfile,
} from './lib/localStore';
import {
  deleteEntryFromDb,
  fetchPublicEntriesFromDb,
  saveEntryToDb,
  syncProfileToDb,
} from './lib/supabaseSync';
import {
  type Mood,
  type SkyKind,
  type SkyPage,
  type UserProfile,
  hashString,
  placeNewSkyPage,
} from './types/galaxy';

function mergeSkyPages(ownLocal: SkyPage[], publicRemote: SkyPage[]): SkyPage[] {
  const map = new Map<string, SkyPage>();
  for (const item of publicRemote) {
    map.set(item.id, item);
  }
  for (const item of ownLocal) {
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, { ...item, isOwner: true });
    } else if (!existing.isOwner) {
      map.set(item.id, { ...existing, isOwner: true });
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

// Cheap signature so the 30s poll doesn't rebuild the whole 3D sky when nothing changed
function pagesSignature(list: SkyPage[]): string {
  return list
    .map((p) =>
      [
        p.id,
        p.x,
        p.y,
        p.seed,
        p.color,
        p.kind,
        p.mood,
        p.text,
        (p.tags ?? []).join(','),
        p.photoDataUrl ? p.photoDataUrl.length : 0,
        p.isOwner ? 1 : 0,
      ].join('|'),
    )
    .join('\n');
}

export default function App() {
  // Read the saved profile once, not on every render
  const [profile, setProfile] = useState<UserProfile | null>(() => loadUserProfile());
  const [ownEntries, setOwnEntries] = useState<SkyPage[]>(() => {
    const saved = loadUserProfile();
    return saved ? loadProfileEntries(saved.email) : [];
  });
  const [remotePages, setRemotePages] = useState<SkyPage[]>([]);
  const [fontsReady, setFontsReady] = useState(false);

  const [writeOpen, setWriteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedPage, setSelectedPage] = useState<SkyPage | null>(null);

  const skyRef = useRef<SkyCanvasHandle | null>(null);
  // Ids deleted this session, so a slow poll can't bring them back
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const profileEmail = profile ? profile.email.trim().toLowerCase() : null;

  const pages = useMemo(
    () => mergeSkyPages(ownEntries, remotePages),
    [ownEntries, remotePages],
  );

  useEffect(() => {
    let active = true;
    const preload = async () => {
      try {
        if ('fonts' in document) {
          await Promise.race([
            Promise.all([
              document.fonts.load('600 24px "Fraunces"'),
              document.fonts.load('400 24px "Caveat"'),
              document.fonts.load('400 32px "Reenie Beanie"'),
              document.fonts.load('400 14px "Special Elite"'),
              document.fonts.load('400 14px "Courier Prime"'),
              document.fonts.ready,
            ]),
            new Promise((resolve) => window.setTimeout(resolve, 650)),
          ]);
        }
      } finally {
        if (active) setFontsReady(true);
      }
    };
    void preload();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!profile) return;
    void syncProfileToDb(profile);
  }, [profile]);

  useEffect(() => {
    let active = true;

    const refreshPublicSky = () => {
      void fetchPublicEntriesFromDb(profileEmail).then((remote) => {
        if (!active || !remote) return;
        const deleted = deletedIdsRef.current;
        const next = deleted.size > 0 ? remote.filter((p) => !deleted.has(p.id)) : remote;
        // Keep the same array if nothing changed -> no 3D rebuild
        setRemotePages((prev) => (pagesSignature(prev) === pagesSignature(next) ? prev : next));
      });
    };

    refreshPublicSky();

    const intervalId = window.setInterval(() => {
      if (!document.hidden) refreshPublicSky();
    }, 30000);

    const handleVisibility = () => {
      if (!document.hidden) refreshPublicSky();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [profileEmail]);

  const handleEnterWelcome = ({
    username,
    email,
  }: {
    username: string;
    email: string;
  }) => {
    const nextProfile: UserProfile = {
      username,
      email,
      createdAt: new Date().toISOString(),
    };
    saveUserProfile(nextProfile);
    setProfile(nextProfile);
    setOwnEntries(loadProfileEntries(nextProfile.email));
  };

  const handleSendPage = async (payload: {
    title?: string;
    kind: SkyKind;
    mood: Mood;
    color: string;
    text: string;
    tags: string[];
    authorName: string;
    photoDataUrl: string | null;
  }) => {
    if (!profile) return null;
    const { x, y } = placeNewSkyPage(pages);
    const created: SkyPage = {
      ...createProfileEntry(
        profile,
        {
          title: payload.title,
          kind: payload.kind,
          mood: payload.mood,
          color: payload.color,
          text: payload.text,
          tags: payload.tags,
          authorName: payload.authorName,
          x,
          y,
          photoDataUrl: payload.photoDataUrl,
        },
        ownEntries,
      ),
      isOwner: true,
    };
    setOwnEntries((prev) => [created, ...prev]);
    setRemotePages((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
    void saveEntryToDb(profile, created);
    skyRef.current?.launchToPage(created);
    // Same seed fallback the 3D canvas uses, so the screen position matches
    const scr = skyRef.current?.toScreen(
      created.x,
      created.y,
      created.seed || hashString(created.id),
    );
    return {
      screenX: scr?.x ?? window.innerWidth / 2,
      screenY: scr?.y ?? window.innerHeight / 2,
    };
  };

  const isOwnedByViewer = (page: SkyPage | null): boolean => {
    if (!page || !profileEmail) return false;
    if (typeof page.isOwner === 'boolean') return page.isOwner;
    return page.userId.trim().toLowerCase() === profileEmail;
  };

  const handleTearOut = async (page: SkyPage) => {
    if (!profile || !isOwnedByViewer(page)) return;
    deletedIdsRef.current.add(page.id);
    const nextOwn = deleteProfileEntry(profile.email, page.id, ownEntries);
    setOwnEntries(nextOwn);
    setRemotePages((prev) => prev.filter((p) => p.id !== page.id));
    setSelectedPage((cur) => (cur && cur.id === page.id ? null : cur));
    void deleteEntryFromDb(profile.email, page.id);
  };

  const isModalOpen =
    !profile || writeOpen || searchOpen || Boolean(selectedPage);

  const starCounterText =
    pages.length === 0
      ? 'nothing up here yet. be the first star.'
      : pages.length === 1
        ? '1 star in the galaxy'
        : `${pages.length} stars in the galaxy`;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#02030a]">
      <SkyCanvas
        ref={skyRef}
        pages={pages}
        currentUserId={profileEmail}
        interactive={!isModalOpen}
        onSelectPage={(p) => {
          skyRef.current?.focusPage(p);
          setSelectedPage(p);
        }}
      />

      {/* Minimal Galaxy HUD: greeting, star counter, search icon, and "+" button */}
      {fontsReady && profile && (
        <>
          <header className="fixed top-[calc(16px+env(safe-area-inset-top,0px))] inset-x-4 sm:inset-x-6 z-10 flex items-start justify-between gap-4 pointer-events-none">
            <div className="select-none min-w-0">
              <div className="font-serif-title text-xl sm:text-2xl font-medium text-[#f3ead8] leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] truncate">
                hey, {profile.username}
              </div>
              <div className="font-typewriter text-xs text-[#f3ead8]/70 mt-1 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)] max-w-[260px] sm:max-w-none leading-snug">
                {starCounterText}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="search stars"
              className="pointer-events-auto shrink-0 w-11 h-11 rounded-full bg-[#0a0c1a]/80 hover:bg-[#171b36] border border-[#f3ead8]/25 flex items-center justify-center text-[#f3ead8] transition-colors cursor-pointer"
            >
              <Search className="w-5 h-5" strokeWidth={1.5} />
            </button>
          </header>

          <button
            type="button"
            onClick={() => setWriteOpen(true)}
            aria-label="write a new page"
            className="fixed left-1/2 bottom-[calc(24px+env(safe-area-inset-bottom,0px))] -translate-x-1/2 z-10 w-14 h-14 rounded-full bg-[#f3ead8] hover:bg-[#ebe0c9] active:scale-95 text-[#1f2233] flex items-center justify-center shadow-[0_8px_28px_rgba(0,0,0,0.65)] transition-transform cursor-pointer"
          >
            <Plus className="w-6 h-6" strokeWidth={1.5} />
          </button>
        </>
      )}

      {fontsReady && !profile && <WelcomeScreen onEnter={handleEnterWelcome} />}

      {profile && (
        <WritePageModal
          open={writeOpen}
          defaultAuthorName={profile.username}
          onClose={() => setWriteOpen(false)}
          onSend={handleSendPage}
        />
      )}

      <ReadPageModal
        page={selectedPage}
        canDelete={isOwnedByViewer(selectedPage)}
        onClose={() => setSelectedPage(null)}
        onTearOut={handleTearOut}
      />

      <SearchModal
        open={searchOpen}
        pages={pages}
        onClose={() => setSearchOpen(false)}
        onSelectPage={(p) => {
          skyRef.current?.focusPage(p);
          setSelectedPage(p);
        }}
      />
    </div>
  );
}
