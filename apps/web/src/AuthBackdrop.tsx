import React from "react";
import type { UserLanguage } from "@smart-church/contracts";

function AuthDove({ className }: { className: string }) {
  return <svg className={className} viewBox="0 0 180 215" aria-hidden="true">
    <path d="M82 130c-16 20-38 33-69 38 1 18 13 34 32 43 16-13 26-33 30-54" fill="#d7e0fb" stroke="#0b307d" strokeWidth="8" strokeLinejoin="round" />
    <g className="auth-dove-wing">
      <path d="M91 108C83 79 62 64 39 64c-13 0-23-3-32-9v24c0 12 8 20 21 21-2 10 5 18 17 19-2 10 6 18 18 18h25" fill="#d7e0fb" stroke="#0b307d" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M28 100h25M40 119h24M62 137h26" fill="none" stroke="#0b307d" strokeWidth="8" strokeLinecap="round" />
    </g>
    <path d="M81 105c16-18 31-40 47-42 13-2 22 7 21 18-1 8-8 14-18 23l-12 11c4 20-3 38-18 51-14 12-32 16-54 15 20-15 33-34 34-55 0-8-2-15-7-21z" fill="#fff" stroke="#0b307d" strokeWidth="8" strokeLinejoin="round" />
    <path d="M137 78l28 8-25 12" fill="#ffc83d" stroke="#0b307d" strokeWidth="7" strokeLinejoin="round" />
    <circle cx="137" cy="78" r="4.5" fill="#0b307d" />
    <path d="M133 62l-8-23M135 58l8-20" fill="none" stroke="#0b307d" strokeWidth="5" strokeLinecap="round" />
    <path d="M127 42c-13-1-21-10-21-23 12 0 20 7 23 18M140 39c2-13 11-20 24-19 0 12-7 20-20 23" fill="#9bd13d" stroke="#0b307d" strokeWidth="5" strokeLinejoin="round" />
  </svg>;
}

export function AuthBackdrop({ language, bookAsBackground = false }: { language: UserLanguage; bookAsBackground?: boolean }) {
  const words: Record<UserLanguage, [string, string, string]> = {
    en: ["Faith", "Hope", "Love"],
    de: ["Glaube", "Hoffnung", "Liebe"],
    fr: ["Foi", "Espérance", "Amour"],
    it: ["Fede", "Speranza", "Amore"],
  };
  const [faith, hope, love] = words[language];
  return <>
    <svg className="auth-cross" viewBox="0 0 240 400" aria-hidden="true">
      <path d="M89 10h17l5 27 5-27h11l7 20 4-20h13v94h85l-7 7 7 3v41l-40 5 40 5v11h-85v214h-13l-4-20-7 20h-11l-5-27-5 27H89V176H4v-11l40-5-40-5v-41l12-3-7-7h80V10z" fill="currentColor" />
    </svg>
    <svg className="auth-cross auth-cross-secondary" viewBox="0 0 240 400" aria-hidden="true">
      <path d="M89 10h17l5 27 5-27h11l7 20 4-20h13v94h85l-7 7 7 3v41l-40 5 40 5v11h-85v214h-13l-4-20-7 20h-11l-5-27-5 27H89V176H4v-11l40-5-40-5v-41l12-3-7-7h80V10z" fill="currentColor" />
    </svg>
    <AuthDove className="auth-dove auth-dove-main" />
    <AuthDove className="auth-dove auth-dove-follower" />
    <span className="auth-word auth-word-faith" aria-hidden="true">{faith}</span>
    <span className="auth-word auth-word-hope" aria-hidden="true">{hope}</span>
    <span className="auth-word auth-word-love" aria-hidden="true">{love}</span>
    <span className="auth-word auth-word-faith auth-word-duplicate" aria-hidden="true">{faith}</span>
    <span className="auth-word auth-word-hope auth-word-duplicate" aria-hidden="true">{hope}</span>
    <span className="auth-word auth-word-love auth-word-duplicate" aria-hidden="true">{love}</span>
    {bookAsBackground ? <><span className="auth-book" aria-hidden="true" /><span className="auth-book auth-book-secondary" aria-hidden="true" /></> : <>
      <img className="auth-book" src="/auth-cartoon-bible-flat.png" alt="" aria-hidden="true" />
      <img className="auth-book auth-book-secondary" src="/auth-cartoon-bible-flat.png" alt="" aria-hidden="true" />
    </>}
  </>;
}
