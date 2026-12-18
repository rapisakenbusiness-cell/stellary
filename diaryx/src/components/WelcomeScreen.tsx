import React, { useState } from 'react';
import { isValidEmailFormat } from '../lib/localStore';

interface WelcomeScreenProps {
  onEnter: (profile: { username: string; email: string }) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onEnter }) => {
  const [step, setStep] = useState<'username' | 'email'>('username');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = username.trim();

    if (step === 'username') {
      if (!cleanName) {
        setError('hey. what should we call you?');
        return;
      }
      setError(null);
      setStep('email');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName) {
      setStep('username');
      setError('hey. what should we call you?');
      return;
    }
    if (!isValidEmailFormat(cleanEmail)) {
      setError('that email needs an @ and a domain');
      return;
    }

    setError(null);
    onEnter({ username: cleanName, email: cleanEmail });
  };

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center p-3 sm:p-6 bg-[#02030a]/55">
      <div
        style={{ transform: 'rotate(-0.75deg)' }}
        className="paper-sheet animate-page-in w-full max-w-[460px] pt-8 pb-9 pr-6 sm:pr-9 pl-[64px] sm:pl-[70px]"
      >
        <div className="paper-underlay" />
        <div className="paper-grain" />
        <div className="paper-margin-line" />
        <div
          className="washi-tape"
          style={{ transform: 'translateX(-50%) rotate(-2.2deg)' }}
        />
        <div className="paper-curl" />

        {/* Three punched binder holes */}
        <div className="pointer-events-none absolute left-3.5 top-[18%] w-3.5 h-3.5 rounded-full bg-[#070a15] ring-1 ring-[#1f2233]/15 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.65)]" />
        <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#070a15] ring-1 ring-[#1f2233]/15 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.65)]" />
        <div className="pointer-events-none absolute left-3.5 bottom-[18%] w-3.5 h-3.5 rounded-full bg-[#070a15] ring-1 ring-[#1f2233]/15 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.65)]" />

        <div className="relative z-10">
          <div className="flex items-center justify-between mb-3">
            <span className="font-stamp text-[11px] tracking-widest text-[#1f2233]/55 -rotate-1 inline-block">
              {step === 'username' ? 'page 01' : 'page 02'}
            </span>
            <span className="font-typewriter text-[11px] text-[#1f2233]/45 rotate-1 inline-block">
              rant galaxy
            </span>
          </div>

          <h1 className="font-serif-title text-[#1f2233] leading-tight">
            <span className="block text-base font-normal italic text-[#1f2233]/75 -rotate-[0.4deg]">
              {step === 'username' ? 'this diary' : `hey, ${username.trim()}`}
            </span>
            <span className="block text-3xl sm:text-[34px] font-semibold tracking-tight mt-0.5">
              {step === 'username' ? 'belongs to' : 'where should we save it?'}
            </span>
          </h1>

          {error && (
            <p
              role="alert"
              className="mt-4 font-typewriter text-xs text-[#8f2c34]"
            >
              {error}
            </p>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-6">
            {step === 'username' ? (
              <div>
                <label
                  htmlFor="welcome-username"
                  className="block font-stamp text-xs text-[#1f2233]/65 mb-1"
                >
                  your name
                </label>
                <input
                  id="welcome-username"
                  type="text"
                  autoFocus
                  maxLength={32}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="hey. what should we call you?"
                  className="w-full bg-transparent border-0 border-b border-[#1f2233]/25 focus:border-[#1f2233] rounded-none px-0 py-1.5 font-diary text-[24px] leading-snug text-[#1f2233] placeholder:text-[#1f2233]/35 focus:outline-none transition-colors"
                />
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="welcome-email"
                    className="block font-stamp text-xs text-[#1f2233]/65"
                  >
                    email
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setStep('username');
                    }}
                    className="font-typewriter text-[11px] text-[#1f2233]/50 hover:text-[#1f2233] underline underline-offset-4 cursor-pointer"
                  >
                    change name
                  </button>
                </div>
                <input
                  id="welcome-email"
                  type="email"
                  autoFocus
                  maxLength={80}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="you@domain.com"
                  className="w-full bg-transparent border-0 border-b border-[#1f2233]/25 focus:border-[#1f2233] rounded-none px-0 py-1.5 font-typewriter text-base text-[#1f2233] placeholder:text-[#1f2233]/35 focus:outline-none transition-colors"
                />
                <p className="mt-1.5 font-typewriter text-[11px] text-[#1f2233]/55">
                  no password or verification, goes straight to your sky
                </p>
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                aria-label={step === 'username' ? 'Next step' : 'Enter the diary'}
                style={{ transform: 'rotate(-3deg)' }}
                className="relative w-20 h-20 rounded-full bg-[#8f2c34] hover:bg-[#7d242c] active:scale-95 text-[#f3ead8] flex items-center justify-center shadow-[0_6px_14px_rgba(31,34,51,0.38),inset_0_2px_4px_rgba(255,255,255,0.18),inset_0_-3px_6px_rgba(0,0,0,0.3)] border-2 border-dashed border-[#f3ead8]/35 transition-transform cursor-pointer"
              >
                <span className="w-[62px] h-[62px] rounded-full border border-[#f3ead8]/45 flex items-center justify-center font-serif-title text-sm font-medium tracking-wide">
                  {step === 'username' ? 'next' : 'enter'}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
