// A page with its own address (web/route.ts): the big screens that were dialogs (Hire a Bot, a Bot's settings). It
// takes the chat's place, the sidebar stays. A back link on top, the title, and the content in one card. Esc and Back go back; the page's
// own component handles Esc (it may close something inside first) and calls onBack.
import type { ReactNode } from "react";
import { I } from "./icons.tsx";

export function Page({
  title,
  lede,
  onBack,
  label,
  className = "",
  children,
}: {
  title: ReactNode;
  lede?: ReactNode;
  onBack: () => void;
  /** For screen readers when the title is not plain text. */
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`page ${className}`} aria-label={label ?? (typeof title === "string" ? title : undefined)}>
      <header className="page-top">
        <button type="button" className="page-back" onClick={onBack} data-tip="Back · esc">
          <I.back />
          <span>Back</span>
        </button>
      </header>
      <div className="page-scroll">
        <div className="page-col">
          <div className="page-head">
            <h1>{title}</h1>
            {lede && <p className="page-lede">{lede}</p>}
          </div>
          <div className="page-card">{children}</div>
        </div>
      </div>
    </section>
  );
}
