import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, Volume2, VolumeX } from 'lucide-react';
import { ReadPageModal } from './components/ReadPageModal';
import { SearchModal } from './components/SearchModal';
import { SkyCanvas, type SkyCanvasHandle } from './components/SkyCanvas';
import { WelcomeScreen } from './components/WelcomeScreen';
import { WritePageModal } from './components/WritePageModal';
import {
  createProfileEntry,
  deleteProfileEntry,
  loadProfileEntries,
  loadReactedIds,
  loadUserProfile,
  saveReactedIds,
  saveUserProfile,
} from './lib/localStore';
import {
  deleteEntryFromDb,
  fetchPublicEntriesFromDb,
  saveEntryToDb,
  syncProfileToDb,
  toggleReactionInDb,
} from './lib/supabaseSync';
import { universeAudio } from './lib/universeAudio';
import {
  type Mood,
  type SkyKind,
  type SkyPage,
  type UserProfile,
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

export default function App() {
  const initialProfile = loadUserProfile();

  const [profile, setProfile] = useState<UserProfile | null>(initialProfile);
  const [ownEntries, setOwnEntries] = useState<SkyPage[]>(() =>
    initialProfile ? loadProfileEntries(initialProfile.email) : [],
  );
  const [remotePages, setRemotePages] = useState<SkyPage[]>([]);
  const [reactedIds, setReactedIds] = useState<Set<string>>(() => loadReactedIds());
  const [fontsReady, setFontsReady] = useState(false);

  const [writeOpen, setWriteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedPage, setSelectedPage] = useState<SkyPage | null>(null);
  const [soundOn, setSoundOn] = useState(() => universeAudio.isEnabled());

  const skyRef = useRef<SkyCanvasHandle | null>(null);
  const uploadedIdsRef = useRef<Set<string>>(new Set());
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const ownEntriesRef = useRef<SkyPage[]>(ownEntries);
  ownEntriesRef.current = ownEntries;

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
    const unlockOnce = () => {
      universeAudio.unlock();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    universeAudio.setEnabled(next);
    if (next) {
      universeAudio.playStarChime('calm');
    }
  };

  const refreshPublicSky = useCallback(async () => {
    const remote = await fetchPublicEntriesFromDb(profileEmail);
    if (!remote) return;
    const filteredRemote = remote.filter((r) => !deletedIdsRef.current.has(r.id));
    setRemotePages(filteredRemote);

    // Automatically publish any older localStorage stars that aren't in Supabase yet
    if (profile) {
      const remoteIds = new Set(filteredRemote.map((r) => r.id));
      const missing = ownEntriesRef.current.filter(
        (item) =>
          !remoteIds.has(item.id) &&
          !deletedIdsRef.current.has(item.id) &&
          !uploadedIdsRef.current.has(item.id),
      );
      if (missing.length > 0) {
        missing.forEach((item) => {
          uploadedIdsRef.current.add(item.id);
          void saveEntryToDb(profile, item);
        });
      }
    }
  }, [profile, profileEmail]);

  useEffect(() => {
    void refreshPublicSky();

    const intervalId = window.setInterval(() => {
      if (!document.hidden) void refreshPublicSky();
    }, 30000);

    const handleVisibility = () => {
      if (!document.hidden) void refreshPublicSky();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refreshPublicSky]);

  const openSearch = () => {
    setSearchOpen(true);
    void refreshPublicSky();
  };

  const handleEnterWelcome = ({
    username,
    email,
  }: {
    username: string;
    email: string;
  }) => {
    universeAudio.unlock();
    universeAudio.playStarChime('calm');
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
    uploadedIdsRef.current.add(created.id);
    setOwnEntries((prev) => [created, ...prev]);
    setRemotePages((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
    void saveEntryToDb(profile, created);
    universeAudio.playLaunchSound();
    skyRef.current?.launchToPage(created);
    const scr = skyRef.current?.toScreen(created.x, created.y, created.seed);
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
    void deleteEntryFromDb(profile.email, page.id);
  };

  const applyReactionCount = (pageId: string, nextCount: number) => {
    const safe = Math.max(0, Math.trunc(nextCount));
    setRemotePages((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, reactionsCount: safe } : p)),
    );
    setOwnEntries((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, reactionsCount: safe } : p)),
    );
    setSelectedPage((prev) =>
      prev && prev.id === pageId ? { ...prev, reactionsCount: safe } : prev,
    );
  };

  const handleToggleReaction = (page: SkyPage) => {
    const already = reactedIds.has(page.id);
    const delta: 1 | -1 = already ? -1 : 1;

    const nextSet = new Set(reactedIds);
    if (already) nextSet.delete(page.id);
    else nextSet.add(page.id);
    setReactedIds(nextSet);
    saveReactedIds(nextSet);

    const currentCount = Math.max(0, page.reactionsCount ?? 0);
    applyReactionCount(page.id, currentCount + delta);

    if (!already) {
      universeAudio.playLightReaction();
      skyRef.current?.pulsePage(page);
    }

    void toggleReactionInDb(page.id, delta).then((res) => {
      if (res.ok && typeof res.count === 'number') {
        applyReactionCount(page.id, res.count);
      }
    });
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
          universeAudio.playStarChime(p.mood);
          skyRef.current?.focusPage(p);
          setSelectedPage(p);
        }}
      />

      {/* Minimal Galaxy HUD: greeting, clickable star counter, sound & search icons, and "+" button */}
      {fontsReady && profile && (
        <>
          <header className="fixed top-[calc(16px+env(safe-area-inset-top,0px))] inset-x-4 sm:inset-x-6 z-10 flex items-start justify-between gap-4 pointer-events-none">
            <div className="select-none min-w-0">
              <div className="font-serif-title text-xl sm:text-2xl font-medium text-[#f3ead8] leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] truncate">
                hey, {profile.username}
              </div>
              <button
                type="button"
                onClick={openSearch}
                className="pointer-events-auto text-left font-typewriter text-xs text-[#f3ead8]/75 hover:text-[#f3ead8] mt-1 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)] max-w-[260px] sm:max-w-none leading-snug bg-transparent border-0 p-0 cursor-pointer underline-offset-4 hover:underline"
              >
                {starCounterText}
              </button>
            </div>

            <div className="flex items-center gap-2 pointer-events-auto shrink-0">
              <button
                type="button"
                onClick={toggleSound}
                aria-label={soundOn ? 'mute universe sounds' : 'enable universe sounds'}
                title={soundOn ? 'mute universe sounds' : 'enable universe sounds'}
                className="w-11 h-11 rounded-full bg-[#0a0c1a]/80 hover:bg-[#171b36] border border-[#f3ead8]/25 flex items-center justify-center text-[#f3ead8] transition-colors cursor-pointer"
              >
                {soundOn ? (
                  <Volume2 className="w-5 h-5" strokeWidth={1.5} />
                ) : (
                  <VolumeX className="w-5 h-5 opacity-60" strokeWidth={1.5} />
                )}
              </button>

              <button
                type="button"
                onClick={openSearch}
                aria-label="search stars"
                className="w-11 h-11 rounded-full bg-[#0a0c1a]/80 hover:bg-[#171b36] border border-[#f3ead8]/25 flex items-center justify-center text-[#f3ead8] transition-colors cursor-pointer"
              >
                <Search className="w-5 h-5" strokeWidth={1.5} />
              </button>
            </div>
          </header>

          <button
            type="button"
            onClick={() => setWriteOpen(true)}
            aria-label="write a new page"
            className="animate-hud-float fixed left-1/2 bottom-[calc(24px+env(safe-area-inset-bottom,0px))] -translate-x-1/2 z-10 w-14 h-14 rounded-full bg-[#f3ead8] hover:bg-[#ebe0c9] active:scale-95 text-[#1f2233] flex items-center justify-center shadow-[0_8px_28px_rgba(0,0,0,0.65)] transition-transform cursor-pointer"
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
          onBlackHole={() => universeAudio.playBlackHoleWhoosh()}
        />
      )}

      <ReadPageModal
        page={selectedPage}
        canDelete={isOwnedByViewer(selectedPage)}
        reactionsCount={
          selectedPage
            ? (pages.find((p) => p.id === selectedPage.id)?.reactionsCount ??
                selectedPage.reactionsCount ??
                0)
            : 0
        }
        hasReacted={selectedPage ? reactedIds.has(selectedPage.id) : false}
        onToggleReaction={handleToggleReaction}
        onClose={() => setSelectedPage(null)}
        onTearOut={handleTearOut}
      />

      <SearchModal
        open={searchOpen}
        pages={pages}
        onClose={() => setSearchOpen(false)}
        onSelectPage={(p) => {
          universeAudio.playStarChime(p.mood);
          skyRef.current?.focusPage(p);
          setSelectedPage(p);
        }}
      />
    </div>
  );
}
