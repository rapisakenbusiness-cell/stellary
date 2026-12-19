import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CloudRain, Flame, Moon, Search, Sparkles, Sun, X } from 'lucide-react';
import { extractHashtags, type Mood, type SkyPage } from '../types/galaxy';

interface SearchModalProps {
  open: boolean;
  pages: SkyPage[];
  onClose: () => void;
  onSelectPage: (page: SkyPage) => void;
}

const MOOD_FILTERS: Array<{
  id: Mood;
  label: string;
  Icon: React.FC<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'happy', label: 'happy', Icon: Sun },
  { id: 'calm', label: 'calm', Icon: Moon },
  { id: 'sad', label: 'sad', Icon: CloudRain },
  { id: 'angry', label: 'angry', Icon: Flame },
];

export const SearchModal: React.FC<SearchModalProps> = ({
  open,
  pages,
  onClose,
  onSelectPage,
}) => {
  const [query, setQuery] = useState('');
  const [moodFilter, setMoodFilter] = useState<Mood | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    pages.forEach((p) => {
      extractHashtags(p.text, p.tags).forEach((t) => set.add(t));
    });
    return Array.from(set).slice(0, 12);
  }, [pages]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pages.filter((p) => {
      if (moodFilter && p.mood !== moodFilter) return false;
      if (!q) return true;
      const tags = extractHashtags(p.text, p.tags).join(' ').toLowerCase();
      return (
        (p.title || '').toLowerCase().includes(q) ||
        p.text.toLowerCase().includes(q) ||
        (p.authorName || '').toLowerCase().includes(q) ||
        tags.includes(q)
      );
    });
  }, [pages, query, moodFilter]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="search stars"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-30 flex items-start justify-center bg-[#02030a]/60 p-3 sm:p-6 pt-16 sm:pt-20"
    >
      <div
        style={{ transform: 'rotate(-0.45deg)' }}
        className="paper-sheet animate-page-in w-full max-w-[460px] max-h-[78vh] flex flex-col pt-6 pb-5 pr-5 sm:pr-7 pl-[56px]"
      >
        <div className="paper-grain" />
        <div className="paper-margin-line" />
        <div
          className="washi-tape"
          style={{ transform: 'translateX(-50%) rotate(1.4deg)' }}
        />

        <div className="relative z-10 flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <span className="block font-serif-title text-xl font-semibold text-[#1f2233] leading-tight">
                {pages.length === 1 ? '1 star in the galaxy' : `${pages.length} stars in the galaxy`}
              </span>
              <span className="block font-typewriter text-[10px] text-[#1f2233]/50 mt-0.5">
                public sky · wishes &amp; rants from everyone
              </span>
            </div>
            <button
              type="button"
              aria-label="close search"
              onClick={onClose}
              className="w-9 h-9 flex items-center justify-center text-[#1f2233]/60 hover:text-[#1f2233] bg-transparent border-0 cursor-pointer"
            >
              <X className="w-5 h-5" strokeWidth={1.5} />
            </button>
          </div>

          <div className="relative flex items-center border-b border-[#1f2233]/25 focus-within:border-[#1f2233] pb-1">
            <Search className="w-4 h-4 text-[#1f2233]/50 mr-2 shrink-0" strokeWidth={1.5} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="word, #tag, name, or feeling"
              className="w-full bg-transparent border-0 p-0 font-typewriter text-sm text-[#1f2233] placeholder:text-[#1f2233]/40 focus:outline-none"
            />
          </div>

          {/* Mood filters */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {MOOD_FILTERS.map(({ id, label, Icon }) => {
              const selected = moodFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  onClick={() => setMoodFilter((prev) => (prev === id ? null : id))}
                  className="relative min-w-[42px] min-h-[38px] px-2 flex items-center gap-1 bg-transparent border-0 font-typewriter text-xs text-[#1f2233] cursor-pointer"
                >
                  {selected && (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 80 38"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                      fill="none"
                    >
                      <rect
                        x="2"
                        y="2"
                        width="76"
                        height="34"
                        rx="17"
                        stroke="#1f2233"
                        strokeWidth="1.4"
                      />
                    </svg>
                  )}
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Quick tag tabs */}
          {allTags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {allTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setQuery(tag)}
                  className="bg-[#e5d8be] hover:bg-[#ddd0b4] border border-[#1f2233]/15 px-2 py-0.5 rounded-[2px] font-typewriter text-[11px] text-[#1f2233] cursor-pointer"
                >
                  {tag}
                </button>
              ))}
            </div>
          )}

          {/* Matching entries */}
          <div className="mt-4 overflow-y-auto space-y-2.5 pr-1 max-h-[42vh]">
            {pages.length === 0 ? (
              <p className="font-typewriter text-xs text-[#1f2233]/55 py-4">
                nothing up here yet. be the first star.
              </p>
            ) : matches.length === 0 ? (
              <p className="font-typewriter text-xs text-[#1f2233]/55 py-4">
                no stars match that
              </p>
            ) : (
              matches.map((entry, idx) => (
                <button
                  key={entry.id}
                  type="button"
                  style={{ animationDelay: `${Math.min(idx * 35, 350)}ms` }}
                  onClick={() => {
                    onClose();
                    onSelectPage(entry);
                  }}
                  className="animate-list-item w-full text-left bg-transparent border-0 border-b border-[#1f2233]/12 hover:bg-[#1f2233]/5 px-1.5 py-2 cursor-pointer transition-colors"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-entry-title text-2xl leading-none text-[#1f2233] truncate">
                      {entry.title || 'untitled'}
                    </span>
                    <span className="font-stamp text-[10px] text-[#1f2233]/55 shrink-0">
                      {new Date(entry.createdAt)
                        .toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
                        .toLowerCase()}
                    </span>
                  </div>
                  <p className="font-diary text-lg leading-snug text-[#1f2233]/80 line-clamp-1 mt-0.5">
                    {entry.text || 'taped photo'}
                  </p>
                  {(entry.authorName || (entry.reactionsCount ?? 0) > 0) && (
                    <div className="flex items-center justify-between gap-2 font-typewriter text-[10px] text-[#1f2233]/50 mt-0.5">
                      <span>{entry.authorName ? `- from ${entry.authorName}` : ''}</span>
                      {(entry.reactionsCount ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[#9a5b13]/85 tabular-nums">
                          <Sparkles className="w-3 h-3" strokeWidth={1.5} />
                          {entry.reactionsCount}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
