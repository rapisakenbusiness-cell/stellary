import React, { useEffect, useRef, useState } from 'react';
import { Camera, CloudRain, Flame, Moon, Sparkles, Sun, X } from 'lucide-react';
import { compressImageFile } from '../lib/crypto';
import { MOOD_META, type Mood, type SkyKind } from '../types/galaxy';

interface WritePageModalProps {
  open: boolean;
  defaultAuthorName: string;
  onClose: () => void;
  onBlackHole?: () => void;
  onSend: (payload: {
    title?: string;
    kind: SkyKind;
    mood: Mood;
    color: string;
    text: string;
    tags: string[];
    authorName: string;
    photoDataUrl: string | null;
  }) => Promise<{ screenX: number; screenY: number } | null>;
}

const MOOD_ITEMS: Array<{
  id: Mood;
  label: string;
  Icon: React.FC<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'happy', label: 'happy', Icon: Sun },
  { id: 'calm', label: 'calm', Icon: Moon },
  { id: 'sad', label: 'sad', Icon: CloudRain },
  { id: 'angry', label: 'angry', Icon: Flame },
];

const fmtDate = (t: number) =>
  new Date(t)
    .toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
    .toLowerCase();

const TAB_TILTS = ['-1deg', '0.9deg', '-0.5deg', '1.1deg'];

export const WritePageModal: React.FC<WritePageModalProps> = ({
  open,
  defaultAuthorName,
  onClose,
  onBlackHole,
  onSend,
}) => {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [mood, setMood] = useState<Mood>('calm');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [authorName, setAuthorName] = useState(defaultAuthorName);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);
  const [inkFading, setInkFading] = useState(false);
  const [foldingStar, setFoldingStar] = useState(false);
  const [blackHoleActive, setBlackHoleActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pageRef = useRef<HTMLDivElement | null>(null);
  const starFoldRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inkTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setClosing(false);
    setFoldingStar(false);
    setError(null);
    setAuthorName((prev) => prev || defaultAuthorName);
    const id = window.setTimeout(() => textareaRef.current?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [open, defaultAuthorName]);

  useEffect(() => {
    return () => {
      if (inkTimerRef.current) window.clearTimeout(inkTimerRef.current);
    };
  }, []);

  const triggerClose = () => {
    if (sending || closing) return;
    setClosing(true);
    window.setTimeout(() => {
      setClosing(false);
      onClose();
    }, 230);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') triggerClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!open) return null;

  const handleTextChange = (value: string) => {
    setText(value);
    setInkFading(true);
    if (inkTimerRef.current) window.clearTimeout(inkTimerRef.current);
    inkTimerRef.current = window.setTimeout(() => setInkFading(false), 180);
  };

  const commitTag = (raw: string) => {
    const cleaned = raw.trim().replace(/^#/, '').toLowerCase();
    if (!cleaned) return;
    setTags((prev) => (prev.includes(cleaned) || prev.length >= 8 ? prev : [...prev, cleaned]));
    setTagDraft('');
  };

  const handleTagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
      e.preventDefault();
      commitTag(tagDraft);
    } else if (e.key === 'Backspace' && !tagDraft && tags.length > 0) {
      setTags((prev) => prev.slice(0, -1));
    }
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      const compressed = await compressImageFile(file, 420);
      setPhotoDataUrl(compressed);
    } catch {
      setPhotoDataUrl(null);
      setError('could not read that photo');
    } finally {
      setPhotoBusy(false);
      e.target.value = '';
    }
  };

  const resetDraft = () => {
    setTitle('');
    setText('');
    setTags([]);
    setTagDraft('');
    setAuthorName(defaultAuthorName);
    setIsAnonymous(false);
    setPhotoDataUrl(null);
    setError(null);
    setFoldingStar(false);
  };

  const handleBlackHole = async () => {
    if ((!text.trim() && !title.trim() && !photoDataUrl) || sending) return;
    setSending(true);
    setBlackHoleActive(true);
    onBlackHole?.();
    try {
      const el = pageRef.current;
      if (el && typeof el.animate === 'function') {
        const anim = el.animate(
          [
            { transform: 'perspective(900px) rotate(0.6deg) scale(1)', opacity: 1 },
            { transform: 'perspective(900px) skew(10deg, -6deg) rotate(-140deg) scale(0.42)', opacity: 0.78 },
            { transform: 'perspective(900px) skew(22deg, -14deg) rotate(-520deg) scale(0.01)', opacity: 0 },
          ],
          { duration: 720, easing: 'cubic-bezier(0.7, 0, 0.9, 0.4)', fill: 'forwards' },
        );
        await anim.finished;
      }
      setBlackHoleActive(false);
      resetDraft();
      onClose();
    } finally {
      setSending(false);
    }
  };

  const handleSend = async () => {
    const trimmed = text.trim();
    if ((!trimmed && !photoDataUrl) || sending) return;

    const pendingTag = tagDraft.trim().replace(/^#/, '').toLowerCase();
    const finalTags =
      pendingTag && !tags.includes(pendingTag) ? [...tags, pendingTag].slice(0, 8) : tags;

    setSending(true);
    setError(null);
    try {
      const moodMeta = MOOD_META[mood];
      const target = await onSend({
        title: title.trim() || undefined,
        kind: photoDataUrl ? 'planet' : moodMeta.defaultKind,
        mood,
        color: moodMeta.color,
        text: trimmed,
        tags: finalTags,
        authorName: isAnonymous ? 'anonymous' : authorName.trim() || defaultAuthorName,
        photoDataUrl,
      });
      if (!target) return;

      const pageEl = pageRef.current;
      if (pageEl && typeof pageEl.animate === 'function') {
        const foldAnim = pageEl.animate(
          [
            { transform: 'perspective(900px) rotate(0.6deg) scale(1)', opacity: 1, offset: 0 },
            { transform: 'perspective(900px) rotateX(34deg) rotateY(-24deg) scale(0.62)', opacity: 0.95, offset: 0.4 },
            { transform: 'perspective(900px) rotateX(68deg) rotateY(32deg) rotate(-18deg) scale(0.18)', opacity: 0.45, offset: 0.78 },
            { transform: 'perspective(900px) rotate(42deg) scale(0.04)', opacity: 0, offset: 1 },
          ],
          { duration: 460, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'forwards' },
        );
        await foldAnim.finished;
      }

      setFoldingStar(true);
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      const starEl = starFoldRef.current;
      if (starEl && typeof starEl.animate === 'function') {
        const dx = target.screenX - window.innerWidth / 2;
        const dy = target.screenY - window.innerHeight / 2;
        const arcLift = -70;
        const shootAnim = starEl.animate(
          [
            { transform: 'translate(-50%, -50%) scale(0.45) rotate(0deg)', opacity: 1, offset: 0 },
            { transform: `translate(calc(-50% + ${dx * 0.25}px), calc(-50% + ${dy * 0.25 + arcLift * 0.6}px)) scale(1.25) rotate(65deg)`, opacity: 1, offset: 0.25 },
            { transform: `translate(calc(-50% + ${dx * 0.65}px), calc(-50% + ${dy * 0.65 + arcLift}px)) scale(0.75) rotate(190deg)`, opacity: 0.95, offset: 0.65 },
            {
              transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.12) rotate(360deg)`,
              opacity: 0,
              offset: 1,
            },
          ],
          { duration: 780, easing: 'cubic-bezier(0.25, 0.65, 0.35, 1)', fill: 'forwards' },
        );
        await shootAnim.finished;
      }

      resetDraft();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'could not send this page');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="write a page"
      onClick={(e) => {
        if (e.target === e.currentTarget) triggerClose();
      }}
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#02030a]/60 p-2.5 sm:p-4"
    >
      {/* Swirling Black Hole Vortex during discard */}
      {blackHoleActive && (
        <div
          aria-hidden="true"
          className="fixed left-1/2 top-1/2 z-40 pointer-events-none animate-blackhole-vortex"
        >
          <div className="w-56 h-56 rounded-full bg-[#02030a] border-4 border-[#a855f7]/60 shadow-[0_0_55px_rgba(168,85,247,0.85),inset_0_0_32px_rgba(0,0,0,1)] flex items-center justify-center">
            <div className="w-36 h-36 rounded-full border-2 border-dashed border-[#f472b6]/55" />
          </div>
        </div>
      )}

      {/* Glowing folded origami star + sparkles during launch */}
      {foldingStar && (
        <div
          ref={starFoldRef}
          aria-hidden="true"
          className="fixed left-1/2 top-1/2 z-40 pointer-events-none text-[#ffd98a] drop-shadow-[0_0_24px_rgba(255,217,138,0.95)]"
        >
          <svg width="56" height="56" viewBox="0 0 56 56" fill="#f3ead8">
            <path d="M28 2L34 22L54 28L34 34L28 54L22 34L2 28L22 22Z" />
            <circle cx="10" cy="14" r="2" fill="#ffd98a" />
            <circle cx="46" cy="42" r="2" fill="#ff9cc8" />
            <circle cx="44" cy="12" r="1.5" fill="#7dd3fc" />
          </svg>
        </div>
      )}

      <div
        ref={pageRef}
        style={{ transform: 'rotate(0.55deg)' }}
        className={`paper-sheet w-full max-w-[520px] ${
          closing ? 'animate-page-out' : 'animate-page-in'
        }`}
      >
        <div className="paper-underlay" />
        <div className="paper-grain" />
        <div className="paper-margin-line" />
        <div
          className="washi-tape"
          style={{ transform: 'translateX(-50%) rotate(1.6deg)' }}
        />
        <div className="paper-curl" />

        {/* Three punched binder holes */}
        <div className="pointer-events-none absolute left-3.5 top-[16%] w-3.5 h-3.5 rounded-full bg-[#070a15] ring-1 ring-[#1f2233]/15 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.65)] z-10" />
        <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#070a15] ring-1 ring-[#1f2233]/15 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.65)] z-10" />
        <div className="pointer-events-none absolute left-3.5 bottom-[16%] w-3.5 h-3.5 rounded-full bg-[#070a15] ring-1 ring-[#1f2233]/15 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.65)] z-10" />

        <div className="relative z-10 max-h-[88vh] overflow-y-auto pt-7 pb-7 pr-5 sm:pr-8 pl-[58px] sm:pl-[66px]">
          <div className="flex items-start justify-between gap-2 mb-1">
            <div className="flex flex-col">
              <span className="font-stamp text-[11px] tracking-wide text-[#1f2233]/55 -rotate-[0.8deg]">
                {fmtDate(Date.now())}
              </span>
              <span className="font-typewriter text-[10px] text-[#1f2233]/48 mt-0.5">
                public galaxy · everyone can read this
              </span>
            </div>
            <button
              type="button"
              aria-label="close page"
              onClick={triggerClose}
              disabled={sending}
              className="w-9 h-9 -mt-2 -mr-1 flex items-center justify-center text-[#1f2233]/60 hover:text-[#1f2233] bg-transparent border-0 cursor-pointer"
            >
              <X className="w-5 h-5" strokeWidth={1.5} />
            </button>
          </div>

          <input
            type="text"
            maxLength={64}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="title (optional)"
            style={{ transform: 'rotate(-0.4deg)' }}
            className="w-full bg-transparent border-0 p-0 font-entry-title text-[32px] leading-tight text-[#1f2233] placeholder:text-[#1f2233]/35 outline-0 mb-1"
          />

          {error && (
            <p className="font-typewriter text-xs text-[#8f2c34] mb-2">{error}</p>
          )}

          <textarea
            ref={textareaRef}
            maxLength={1200}
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            placeholder="write a wish or rant for the galaxy..."
            className={`paper-ruled block w-full h-[200px] border-0 outline-0 resize-none p-0 m-0 bg-transparent placeholder:text-[#1f2233]/38 transition-opacity duration-200 ${
              inkFading ? 'opacity-85' : 'opacity-100'
            }`}
          />

          {/* Handwritten "- from" signature line + anonymous option */}
          <div className="mt-1 flex flex-wrap items-baseline justify-end gap-x-3 gap-y-1">
            <label className="inline-flex items-center gap-1.5 font-typewriter text-[11px] text-[#1f2233]/60 hover:text-[#1f2233] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="accent-[#8f2c34] w-3.5 h-3.5 cursor-pointer"
              />
              <span>post anonymously</span>
            </label>
            <div className="flex items-baseline gap-1.5 font-diary text-[24px] text-[#1f2233]">
              <span className="text-[#1f2233]/75 select-none">- from</span>
              {isAnonymous ? (
                <span className="w-36 sm:w-44 border-b border-dashed border-[#1f2233]/25 px-0.5 font-diary text-[24px] leading-tight text-[#1f2233]/55 italic">
                  anonymous
                </span>
              ) : (
                <input
                  type="text"
                  maxLength={32}
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder={defaultAuthorName || 'you'}
                  className="w-36 sm:w-44 bg-transparent border-0 border-b border-[#1f2233]/25 focus:border-[#1f2233] rounded-none px-0.5 py-0 font-diary text-[24px] leading-tight text-[#1f2233] placeholder:text-[#1f2233]/35 focus:outline-none"
                />
              )}
            </div>
          </div>

          {/* Hand-drawn mood picker with circled selection */}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="font-stamp text-[11px] text-[#1f2233]/60 mr-1">mood:</span>
            {MOOD_ITEMS.map(({ id, label, Icon }) => {
              const selected = mood === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMood(id)}
                  aria-label={label}
                  className="relative min-w-[44px] min-h-[44px] px-2 flex flex-col items-center justify-center gap-0.5 bg-transparent border-0 text-[#1f2233] cursor-pointer"
                >
                  {selected && (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 56 48"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                      fill="none"
                    >
                      <path
                        key={id}
                        d="M28 4C13 4 4 13 4 24C4 35 14 44 29 44C44 44 52 34 52 23C52 12 41 6 24 6"
                        stroke="#1f2233"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        className="animate-draw-circle"
                      />
                    </svg>
                  )}
                  <Icon className="w-4 h-4 text-[#1f2233]" strokeWidth={1.5} />
                  <span className="font-typewriter text-[10px] text-[#1f2233]/80">
                    {label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Paper tab tags */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {tags.map((tag, i) => (
              <span
                key={tag}
                style={{ transform: `rotate(${TAB_TILTS[i % TAB_TILTS.length]})` }}
                className="inline-flex items-center gap-1 bg-[#e5d8be] border border-[#1f2233]/18 px-2 py-0.5 rounded-[2px] shadow-[1px_2px_3px_rgba(0,0,0,0.08)] font-typewriter text-xs text-[#1f2233]"
              >
                #{tag}
                <button
                  type="button"
                  aria-label={`remove ${tag}`}
                  onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                  className="bg-transparent border-0 p-0 text-[#1f2233]/55 hover:text-[#1f2233] cursor-pointer"
                >
                  <X className="w-3 h-3" strokeWidth={1.5} />
                </button>
              </span>
            ))}
            <input
              type="text"
              maxLength={24}
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={handleTagKeyDown}
              onBlur={() => commitTag(tagDraft)}
              placeholder="+ add tag"
              className="min-w-[90px] flex-1 bg-transparent border-0 border-b border-dashed border-[#1f2233]/25 focus:border-[#1f2233] py-0.5 font-typewriter text-xs text-[#1f2233] placeholder:text-[#1f2233]/40 focus:outline-none"
            />
          </div>

          {/* Taped polaroid photo upload */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={handlePhotoChange}
          />

          <div className="mt-3.5">
            {!photoDataUrl ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 min-h-[40px] bg-transparent border-0 p-0 font-typewriter text-xs text-[#1f2233]/70 hover:text-[#1f2233] underline decoration-[#1f2233]/30 underline-offset-4 cursor-pointer"
              >
                <Camera className="w-4 h-4" strokeWidth={1.5} />
                {photoBusy ? 'taping photo...' : 'tape a photo'}
              </button>
            ) : (
              <div
                style={{ transform: 'rotate(1.6deg)' }}
                className="polaroid-card relative inline-block bg-[#fbf8f1] p-2 pb-6 shadow-[0_6px_16px_rgba(31,34,51,0.22)] border border-[#1f2233]/10 mt-2"
              >
                <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-14 h-4 bg-[#d9b892]/80 -rotate-2 pointer-events-none" />
                <img
                  src={photoDataUrl}
                  alt="attached memory"
                  className="w-36 h-28 object-cover block"
                />
                <button
                  type="button"
                  aria-label="untape photo"
                  onClick={() => setPhotoDataUrl(null)}
                  className="absolute bottom-1 right-2 bg-transparent border-0 p-0 font-typewriter text-[10px] text-[#1f2233]/65 hover:text-[#8f2c34] cursor-pointer"
                >
                  untape
                </button>
              </div>
            )}
          </div>

          {/* Footer: Black hole quiet link + Rubber stamp send button */}
          <div className="mt-4 pt-2 flex items-center justify-between gap-3">
            {text.trim() || title.trim() || photoDataUrl ? (
              <button
                type="button"
                disabled={sending}
                onClick={handleBlackHole}
                className="min-h-[40px] bg-transparent border-0 p-0 font-typewriter text-xs text-[#1f2233]/50 hover:text-[#8f2c34] underline decoration-[#1f2233]/20 underline-offset-4 cursor-pointer"
              >
                black hole
              </button>
            ) : (
              <span />
            )}

            <button
              type="button"
              disabled={sending || (!text.trim() && !photoDataUrl)}
              onClick={handleSend}
              style={{ transform: 'rotate(-1.4deg)' }}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] border-2 border-[#1f2233] rounded-[3px] bg-transparent hover:bg-[#1f2233]/8 disabled:opacity-35 font-stamp text-sm tracking-wide text-[#1f2233] shadow-[inset_0_0_0_1px_rgba(31,34,51,0.3)] cursor-pointer transition-colors"
            >
              <Sparkles className="w-4 h-4" strokeWidth={1.5} />
              {sending ? 'sending...' : 'send to galaxy'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
