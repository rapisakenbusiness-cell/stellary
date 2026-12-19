import React, { useEffect, useState } from 'react';
import { CloudRain, Flame, Moon, Sparkles, Sun, X } from 'lucide-react';
import { extractHashtags, type Mood, type SkyPage } from '../types/galaxy';

interface ReadPageModalProps {
  page: SkyPage | null;
  canDelete?: boolean;
  reactionsCount?: number;
  hasReacted?: boolean;
  onToggleReaction?: (page: SkyPage) => void;
  onClose: () => void;
  onTearOut: (page: SkyPage) => Promise<void>;
}

const fmtDate = (iso: string) =>
  new Date(iso)
    .toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
    .toLowerCase();

const MoodIcon: React.FC<{ mood?: Mood }> = ({ mood }) => {
  switch (mood) {
    case 'angry':
      return <Flame className="w-3.5 h-3.5" strokeWidth={1.5} />;
    case 'sad':
      return <CloudRain className="w-3.5 h-3.5" strokeWidth={1.5} />;
    case 'happy':
      return <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />;
    default:
      return <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />;
  }
};

export const ReadPageModal: React.FC<ReadPageModalProps> = ({
  page,
  canDelete = false,
  reactionsCount = 0,
  hasReacted = false,
  onToggleReaction,
  onClose,
  onTearOut,
}) => {
  const [tearing, setTearing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [closing, setClosing] = useState(false);
  const [sparkBurst, setSparkBurst] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setClosing(false);
    setSparkBurst(false);
  }, [page?.id]);

  const triggerClose = () => {
    if (closing || tearing) return;
    setClosing(true);
    window.setTimeout(() => {
      setClosing(false);
      onClose();
    }, 230);
  };

  useEffect(() => {
    if (!page) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') triggerClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!page) return null;

  const tags = extractHashtags(page.text, page.tags);

  const handleDelete = async () => {
    if (tearing) return;
    setTearing(true);
    try {
      await onTearOut(page);
      onClose();
    } finally {
      setTearing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="diary entry"
      onClick={(e) => {
        if (e.target === e.currentTarget) triggerClose();
      }}
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#02030a]/60 p-2.5 sm:p-4"
    >
      <div
        style={{ transform: 'rotate(0.7deg)' }}
        className={`paper-sheet w-full max-w-[520px] ${
          closing ? 'animate-page-out' : 'animate-page-in'
        }`}
      >
        <div className="paper-underlay" />
        <div className="paper-grain" />
        <div className="paper-margin-line" />
        <div
          className="washi-tape"
          style={{ transform: 'translateX(-50%) rotate(-1.8deg)' }}
        />
        <div className="paper-curl" />

        {/* Three punched binder holes */}
        <div className="pointer-events-none absolute left-3.5 top-[16%] w-3.5 h-3.5 rounded-full bg-[#070a15] ring-1 ring-[#1f2233]/15 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.65)] z-10" />
        <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#070a15] ring-1 ring-[#1f2233]/15 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.65)] z-10" />
        <div className="pointer-events-none absolute left-3.5 bottom-[16%] w-3.5 h-3.5 rounded-full bg-[#070a15] ring-1 ring-[#1f2233]/15 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.65)] z-10" />

        <div className="relative z-10 max-h-[88vh] overflow-y-auto pt-7 pb-7 pr-5 sm:pr-8 pl-[58px] sm:pl-[66px]">
          {/* Top-right stamped date + close flip button */}
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="inline-flex items-center gap-1.5 font-typewriter text-xs text-[#1f2233]/65">
              <MoodIcon mood={page.mood} />
              <span>{page.mood || 'calm'}</span>
            </div>

            <div className="flex items-center gap-3">
              <span
                style={{ transform: 'rotate(2.4deg)' }}
                className="inline-block border border-[#1f2233]/35 px-2 py-0.5 font-stamp text-[11px] text-[#1f2233]/75"
              >
                {fmtDate(page.createdAt)}
              </span>

              <button
                type="button"
                aria-label="close page"
                onClick={triggerClose}
                className="w-9 h-9 -mr-1 flex items-center justify-center text-[#1f2233]/60 hover:text-[#1f2233] bg-transparent border-0 cursor-pointer"
              >
                <X className="w-5 h-5" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {page.title && (
            <h2
              style={{ transform: 'rotate(-0.4deg)' }}
              className="font-entry-title text-[34px] leading-tight text-[#1f2233] mb-1"
            >
              {page.title}
            </h2>
          )}

          {page.photoDataUrl && (
            <div
              style={{ transform: 'rotate(-1.5deg)' }}
              className="polaroid-card relative inline-block bg-[#fbf8f1] p-2.5 pb-7 shadow-[0_6px_16px_rgba(31,34,51,0.22)] border border-[#1f2233]/10 my-3"
            >
              <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-16 h-4 bg-[#d9b892]/80 rotate-1 pointer-events-none" />
              <img
                src={page.photoDataUrl}
                alt={page.title || 'memory'}
                referrerPolicy="no-referrer"
                className="max-w-full w-60 max-h-52 object-cover block"
              />
            </div>
          )}

          <div className="paper-ruled min-h-[160px] max-h-[46vh] overflow-auto whitespace-pre-wrap">
            {page.text}
          </div>

          {/* Handwritten "- from" signature */}
          <div className="mt-2 text-right">
            <span className="font-diary text-[24px] text-[#1f2233]/85 -rotate-[0.6deg] inline-block">
              - from {page.authorName || 'someone'}
            </span>
          </div>

          {tags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {tags.map((tag, i) => (
                <span
                  key={tag}
                  style={{ transform: `rotate(${i % 2 === 0 ? '-0.8deg' : '0.9deg'})` }}
                  className="bg-[#e5d8be] border border-[#1f2233]/15 px-2 py-0.5 rounded-[2px] font-typewriter text-xs text-[#1f2233]/85"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          <div className="mt-4 pt-2 border-t border-[#1f2233]/10 flex flex-wrap items-center justify-between gap-3">
            {onToggleReaction ? (
              <button
                type="button"
                onClick={() => {
                  if (!hasReacted) {
                    setSparkBurst(true);
                    window.setTimeout(() => setSparkBurst(false), 380);
                  }
                  onToggleReaction(page);
                }}
                aria-pressed={hasReacted}
                className={`inline-flex items-center gap-1.5 min-h-[40px] bg-transparent border-0 p-0 font-typewriter text-xs transition-colors cursor-pointer ${
                  hasReacted
                    ? 'text-[#9a5b13]'
                    : 'text-[#1f2233]/60 hover:text-[#1f2233]'
                } ${sparkBurst ? 'animate-light-pulse' : ''}`}
              >
                <Sparkles
                  className="w-4 h-4"
                  strokeWidth={1.5}
                  fill={hasReacted ? 'currentColor' : 'none'}
                />
                <span>{hasReacted ? 'sent light' : 'send light'}</span>
                {reactionsCount > 0 && (
                  <span className="font-stamp text-[11px] tabular-nums opacity-80">
                    {reactionsCount}
                  </span>
                )}
              </button>
            ) : (
              <span />
            )}

            {canDelete && (
              !confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[40px] bg-transparent border-0 p-0 font-typewriter text-xs text-[#1f2233]/50 hover:text-[#8f2c34] underline decoration-[#1f2233]/25 underline-offset-4 cursor-pointer"
                >
                  delete
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-3 font-typewriter text-xs">
                  <span className="text-[#8f2c34]">this one&apos;s gone for good. sure?</span>
                  <button
                    type="button"
                    disabled={tearing}
                    onClick={handleDelete}
                    className="min-h-[36px] bg-transparent border-0 p-0 font-bold text-[#8f2c34] underline underline-offset-4 cursor-pointer"
                  >
                    {tearing ? 'deleting...' : 'yes, delete'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[36px] bg-transparent border-0 p-0 text-[#1f2233]/65 underline underline-offset-4 cursor-pointer"
                  >
                    keep it
                  </button>
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
