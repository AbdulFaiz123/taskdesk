// A Bot's icon, like a project's icon in Claude Code for desktop: one drawn glyph in one color, no background tile.
// A face is "g:<glyph>:<color>" (color optional; none = the text color). Older Bots keep their emoji, drawn as before.
// BotFaceEdit adds the inline picker: hover (or focus) the icon and the colors and glyphs open below it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** The glyphs, drawn on a 24 grid. Mostly solid, like the desktop app's set. */
const GLYPHS: Record<string, ReactNode> = {
  flask: <path d="M9 3h6v2l-1 .5V9l5.2 8.6A2 2 0 0 1 17.5 21h-11a2 2 0 0 1-1.7-3.4L10 9V5.5L9 5z" fill="currentColor" />,
  coffee: <><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" fill="currentColor" /><path d="M17 10.5h1.5a2.5 2.5 0 0 1 0 5H17" {...S} /><path d="M8 3.5v2.5M12 3.5v2.5" {...S} /></>,
  bell: <><path d="M3.5 18h17a8.5 8.5 0 0 0-17 0z" fill="currentColor" /><path d="M12 6.5V9" {...S} /><path d="M2.5 20.5h19" {...S} /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="3.5" fill="currentColor" /><path d="M8 3v4M16 3v4" {...S} /><path d="M3.5 10.5h17" stroke="var(--bg, #fff)" strokeWidth="1.6" /></>,
  checklist: <><path d="M3.5 6.5l1.8 1.8 3.2-3.5" {...S} /><circle cx="6" cy="17" r="2.2" {...S} /><path d="M12.5 7h8M12.5 17h8" {...S} /></>,
  timer: <><circle cx="12" cy="13.5" r="7.5" fill="currentColor" /><path d="M9.5 2.5h5M12 13.5l3-3" stroke="var(--bg, #fff)" strokeWidth="1.8" strokeLinecap="round" /><path d="M9.5 2.5h5" {...S} /></>,
  note: <path d="M6.5 3.5h11A3 3 0 0 1 20.5 6.5V14l-6.5 6.5H6.5a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3z" fill="currentColor" />,
  heart: <path d="M12 21s-8.5-5.2-8.5-11.2A4.8 4.8 0 0 1 12 7.1a4.8 4.8 0 0 1 8.5 2.7C20.5 15.8 12 21 12 21z" fill="currentColor" />,
  bolt: <path d="M13.5 2.5L5 13.5h6l-1 8 8.5-11h-6z" fill="currentColor" />,
  star: <path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" fill="currentColor" />,
  smile: <><circle cx="12" cy="12" r="9.5" fill="currentColor" /><circle cx="9" cy="10" r="1.3" fill="var(--bg, #fff)" /><circle cx="15" cy="10" r="1.3" fill="var(--bg, #fff)" /><path d="M8 14c1 2 2.5 2.8 4 2.8s3-.8 4-2.8" stroke="var(--bg, #fff)" strokeWidth="1.7" fill="none" strokeLinecap="round" /></>,
  ghost: <><path d="M5 20.5V11a7 7 0 0 1 14 0v9.5l-2.3-2-2.3 2-2.4-2-2.4 2-2.3-2z" fill="currentColor" /><circle cx="9.5" cy="11" r="1.3" fill="var(--bg, #fff)" /><circle cx="14.5" cy="11" r="1.3" fill="var(--bg, #fff)" /></>,
  owl: <><path d="M4 5l3.5 2h9L20 5v10a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7z" fill="currentColor" /><circle cx="9" cy="11" r="2.3" fill="var(--bg, #fff)" /><circle cx="15" cy="11" r="2.3" fill="var(--bg, #fff)" /><circle cx="9" cy="11" r="0.9" fill="currentColor" /><circle cx="15" cy="11" r="0.9" fill="currentColor" /></>,
  sun: <><circle cx="12" cy="12" r="4" fill="currentColor" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" {...S} /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="currentColor" />,
  cloud: <path d="M7 19a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.9 9.6 4.7 4.7 0 0 1 17.5 19z" fill="currentColor" />,
  home: <path d="M12 3L3 10.5V20a1 1 0 0 0 1 1h5v-6h6v6h5a1 1 0 0 0 1-1v-9.5z" fill="currentColor" />,
  gift: <><rect x="3.5" y="9" width="17" height="11.5" rx="2" fill="currentColor" /><rect x="2.5" y="6.5" width="19" height="4" rx="1.5" fill="currentColor" /><path d="M12 6.5v14" stroke="var(--bg, #fff)" strokeWidth="1.5" /><path d="M12 6.5C10 2.5 6 3.5 7 5.5c.6 1.2 3 1 5 1zm0 0c2-4 6-3 5-1-.6 1.2-3 1-5 1z" {...S} /></>,
  ticket: <path d="M3 7.5A2 2 0 0 1 5 5.5h14a2 2 0 0 1 2 2V10a2 2 0 0 0 0 4v2.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V14a2 2 0 0 0 0-4z" fill="currentColor" />,
  book: <path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.500 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5z" fill="currentColor" />,
  cap: <><path d="M12 4L1.5 9.5 12 15l10.5-5.5z" fill="currentColor" /><path d="M6 13v4c1.5 2 4 2.800 6 2.800s4.500-.8 6-2.800v-4L12 16.500z" fill="currentColor" /></>,
  atom: <><ellipse cx="12" cy="12" rx="9.500" ry="3.800" {...S} /><ellipse cx="12" cy="12" rx="9.500" ry="3.800" transform="rotate(60 12 12)" {...S} /><ellipse cx="12" cy="12" rx="9.500" ry="3.800" transform="rotate(120 12 12)" {...S} /><circle cx="12" cy="12" r="1.600" fill="currentColor" /></>,
  dna: <><path d="M7 3c0 6 10 6 10 12s-10 6-10 6M17 3c0 6-10 6-10 12" {...S} /><path d="M8 7h8M8 17h8" {...S} /></>,
  planet: <><circle cx="12" cy="12" r="6" fill="currentColor" /><path d="M3 17c-1-2 3-6 9-8 6-2 10-1.500 9 .5s-5 5-11 7c-3 1-6 1.200-7 .500z" fill="none" stroke="var(--bg, #fff)" strokeWidth="3" /><path d="M3 17c-1-2 3-6 9-8 6-2 10-1.500 9 .5s-5 5-11 7c-3 1-6 1.200-7 .500z" {...S} /></>,
  bulb: <><path d="M12 2.500a6.500 6.500 0 0 0-3.500 12V17h7v-2.500a6.500 6.500 0 0 0-3.500-12z" fill="currentColor" /><path d="M9.500 20h5M10.500 22.200h3" {...S} /></>,
  palette: <><path d="M12 3a9 9 0 1 0 0 18c1.500 0 2-1 1.500-2.200-.6-1.300.2-2.300 1.500-2.300H17a4 4 0 0 0 4-4C21 6.500 17 3 12 3z" fill="currentColor" /><circle cx="7.500" cy="11.500" r="1.200" fill="var(--bg, #fff)" /><circle cx="10.500" cy="7.500" r="1.200" fill="var(--bg, #fff)" /><circle cx="15.500" cy="8" r="1.200" fill="var(--bg, #fff)" /></>,
  brush: <><path d="M14 4.500l5.500 5.500-5 5-5.500-5.500z" fill="currentColor" /><path d="M8.500 11.500l4 4-3 4.500c-2.500.8-5-.5-6-2.500 2 0 3-1.500 3-3z" fill="currentColor" /></>,
};

export const GLYPH_NAMES = Object.keys(GLYPHS);

/** The colors of the picker (the first row of the desktop app); "" is the text color. */
export const FACE_COLORS: { id: string; css: string }[] = [
  { id: "red", css: "#d65a55" },
  { id: "orange", css: "#d9784a" },
  { id: "yellow", css: "#e5a840" },
  { id: "green", css: "#669f4f" },
  { id: "teal", css: "#54998a" },
  { id: "blue", css: "#5b8fd9" },
  { id: "purple", css: "#7a67cc" },
  { id: "pink", css: "#c25a85" },
];

export function parseFace(face: string): { glyph: string; color: string } | null {
  const m = /^g:([a-z]+)(?::([a-z]*))?$/.exec(face);
  return m && GLYPHS[m[1]] ? { glyph: m[1], color: m[2] ?? "" } : null;
}

export const makeFace = (glyph: string, color: string) => `g:${glyph}${color ? `:${color}` : ""}`;

/** The text form of a face for sentences ("Take over ... ?", titles): empty for a drawn glyph. */
export const faceText = (face: string) => (parseFace(face) ? "" : face);

export function BotFace({ face, size }: { face: string; size?: number }) {
  const g = parseFace(face);
  if (!g) return <>{face}</>;
  const css = FACE_COLORS.find((c) => c.id === g.color)?.css;
  return (
    <svg className="bot-glyph" width={size ?? "1em"} height={size ?? "1em"} viewBox="0 0 24 24" aria-hidden="true" style={{ color: css ?? "currentColor" }}>
      {GLYPHS[g.glyph]}
    </svg>
  );
}

/** The colors and glyphs to pick from. */
export function FacePicker({ face, onPick }: { face: string; onPick: (f: string) => void }) {
  const cur = parseFace(face) ?? { glyph: "", color: "" };
  const glyph = cur.glyph || "ghost";
  return (
    <div className="face-picker">
      <div className="face-colors" role="radiogroup" aria-label="Color">
        {FACE_COLORS.map((c) => (
          <button type="button" key={c.id} role="radio" aria-checked={cur.color === c.id} aria-label={c.id} className={cur.color === c.id ? "on" : ""} style={{ background: c.css }} onClick={() => onPick(makeFace(glyph, c.id))} />
        ))}
        <button type="button" role="radio" aria-checked={!!cur.glyph && !cur.color} aria-label="No color" className={`none ${cur.glyph && !cur.color ? "on" : ""}`} onClick={() => onPick(makeFace(glyph, ""))}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></svg>
        </button>
      </div>
      <div className="face-glyphs" role="radiogroup" aria-label="Icon">
        {GLYPH_NAMES.map((n) => (
          <button type="button" key={n} role="radio" aria-checked={cur.glyph === n} aria-label={n} className={cur.glyph === n ? "on" : ""} onClick={() => onPick(makeFace(n, cur.color))}>
            <BotFace face={makeFace(n, "")} size={20} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** The icon with the inline picker: hover (or focus) the icon and the picker opens below it; a pick is saved at once.
 *  The picker goes to document.body at a fixed place under the icon, so no list or card around it can clip it. */
export function BotFaceEdit({ face, onPick, size, className }: { face: string; onPick: (f: string) => void; size?: number; className?: string }) {
  const [open, setOpen] = useState(false);
  // The face picked here shows at once and is the base of the next pick: the Bot list catches up only after the save.
  const [shown, setShown] = useState(face);
  useEffect(() => setShown(face), [face]);
  const pick = (f: string) => {
    setShown(f);
    onPick(f);
  };
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const t = useRef<number>(0);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const show = () => {
    window.clearTimeout(t.current);
    setOpen(true);
  };
  const hide = () => {
    window.clearTimeout(t.current);
    t.current = window.setTimeout(() => setOpen(false), 180);
  };
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const place = () => {
      const r = btn.current!.getBoundingClientRect();
      const w = pop.current?.offsetWidth ?? 300, h = pop.current?.offsetHeight ?? 200;
      const below = r.bottom + h + 8 <= window.innerHeight;
      setAt({ left: Math.max(8, Math.min(r.left - 6, window.innerWidth - w - 8)), top: below ? r.bottom : Math.max(8, r.top - h) });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const c = (e: MouseEvent) => !btn.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", k);
    window.addEventListener("mousedown", c);
    return () => {
      window.removeEventListener("keydown", k);
      window.removeEventListener("mousedown", c);
    };
  }, [open]);
  useEffect(() => () => window.clearTimeout(t.current), []);
  return (
    <span className="face-edit" onMouseEnter={show} onMouseLeave={hide}>
      <button ref={btn} type="button" className={`face-edit-btn ${className ?? ""}`} aria-haspopup="true" aria-expanded={open} aria-label="Change the icon" onFocus={show} onClick={() => setOpen((o) => !o)}>
        <BotFace face={shown} size={size} />
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="face-pop" style={{ left: at?.left ?? -9999, top: at?.top ?? -9999 }} onMouseEnter={show} onMouseLeave={hide} onClick={(e) => e.stopPropagation()}>
            <FacePicker face={shown} onPick={pick} />
          </div>,
          document.body,
        )}
    </span>
  );
}
