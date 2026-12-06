import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { api, type Upload } from './api.ts';
import { I } from './icons.tsx';
import { Lightbox } from './Lightbox.tsx';
import { fileLine, refParts } from './imagerefs.ts';

type Item = { key: string; name: string; size: number; preview?: string; upload?: Upload; error?: string };

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** What the composer does when images come and go: put "[image #n]" into its text, take it out again (imagerefs.ts). */
type RefHooks = { onImage?: (n: number) => void; onImageRemoved?: (n: number) => void };

/** Files the person drops, pastes or picks for a message. They upload at once; the message then names their paths
 *  (images with their number, so "[image #2]" in the text names one file). */
export function useAttachments(hooks: RefHooks = {}) {
  const hooksRef = useRef(hooks);
  hooksRef.current = hooks;
  // How many images are attached now: an image added gets the next number at once (before React renders).
  const imageCount = useRef(0);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  // The composer's image open in the lightbox (its index among the images) and where its tile sits.
  const [open, setOpen] = useState<{ i: number; from: DOMRect } | null>(null);
  const depth = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  // Each upload's promise: a message can be sent before its uploads end (see `settled`).
  const uploads = useRef(new Map<string, Promise<Upload | null>>());

  const add = useCallback((files: FileList | File[] | null) => {
    for (const file of Array.from(files ?? [])) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
      setItems((list) => [...list, { key, name: file.name || 'Pasted image', size: file.size, preview }]);
      if (preview) hooksRef.current.onImage?.(++imageCount.current);
      const p = api.upload(file).then(
        (u) => (setItems((list) => list.map((it) => (it.key === key ? { ...it, upload: u } : it))), u),
        (e: Error) => (setItems((list) => list.map((it) => (it.key === key ? { ...it, error: e.message } : it))), null),
      );
      uploads.current.set(key, p);
    }
  }, []);

  const remove = (key: string) => {
    setOpen(null);
    const images = items.filter((x) => x.preview);
    const n = images.findIndex((x) => x.key === key) + 1;
    if (n > 0) {
      imageCount.current = Math.max(0, imageCount.current - 1);
      hooksRef.current.onImageRemoved?.(n);
    }
    setItems((list) => {
      const it = list.find((x) => x.key === key);
      if (it?.preview) URL.revokeObjectURL(it.preview);
      uploads.current.delete(key);
      return list.filter((x) => x.key !== key);
    });
  };
  const clear = () => {
    setOpen(null);
    imageCount.current = 0;
    items.forEach((it) => it.preview && URL.revokeObjectURL(it.preview));
    uploads.current.clear();
    setItems([]);
  };

  const uploading = items.some((it) => !it.upload && !it.error);
  const ready = items.filter((it) => it.upload);

  /** The message text with the uploaded files listed for the agent. */
  // An image's number is its place among the images, as on its tile.
  const numberOf = (it: Item) => (it.preview ? items.filter((x) => x.preview).indexOf(it) + 1 : undefined);
  const compose = (text: string) => {
    if (!ready.length) return text;
    const list = ready.map((it) => fileLine(it.upload!.path, numberOf(it))).join('\n');
    return `${text}\n\nAttached files (open them with the Read tool):\n${list}`.trim();
  };

  /**
   * The message text once every file is uploaded (failed ones left out). For a message that goes before its uploads
   * end: the UI moves on at once, the send waits for this in the background.
   */
  const settled = () => {
    const pending = items
      .filter((it) => !it.error)
      .map((it) => {
        const n = numberOf(it);
        return Promise.resolve(it.upload ?? uploads.current.get(it.key) ?? null).then((u) => (u ? fileLine(u.path, n) : null));
      });
    return async (text: string) => {
      const done = (await Promise.all(pending)).filter((l): l is string => !!l);
      if (!done.length) return text;
      return `${text}\n\nAttached files (open them with the Read tool):\n${done.join('\n')}`.trim();
    };
  };

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const dropProps = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current += 1;
      setDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setDragging(false);
    },
    onDragOver: (e: React.DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      add(e.dataTransfer.files);
    },
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (!e.clipboardData.files.length) return;
    e.preventDefault();
    add(e.clipboardData.files);
  };

  const pick = () => input.current?.click();

  const picker = <input ref={input} type="file" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />;

  // Images show as tiles like in the chat (a click opens them full size, numbered in order); other files as chips.
  const images = items.filter((it) => it.preview);
  const chips = items.length ? (
    <div className="attach-row">
      {items.map((it) => {
        const status = it.error ?? (it.upload ? kb(it.size) : 'Uploading…');
        if (it.preview) {
          const n = images.indexOf(it);
          return (
            <span key={it.key} className={`attach-tile${it.error ? ' bad' : ''}${it.upload || it.error ? '' : ' busy'}`}>
              <button
                type="button"
                className="attach-tile-open"
                onClick={(e) => setOpen({ i: n, from: e.currentTarget.getBoundingClientRect() })}
                data-tip={`${it.name} · ${status}`}
                aria-label={`Open ${it.name} full size`}
              >
                <img src={it.preview} alt="" draggable={false} />
              </button>
              <span className="attach-tile-n" aria-hidden="true">{n + 1}</span>
              <button type="button" className="attach-tile-x" onClick={() => remove(it.key)} data-tip="Remove" aria-label={`Remove ${it.name}`}>
                <I.close />
              </button>
            </span>
          );
        }
        return (
          <span key={it.key} className={`attach ${it.error ? 'bad' : ''}`} title={it.error ?? it.upload?.path ?? 'Uploading…'}>
            <span className="attach-icon"><I.clip /></span>
            <span className="attach-text">
              <span className="attach-name">{it.name}</span>
              <span className="attach-meta">{status}</span>
            </span>
            <button type="button" className="attach-x" onClick={() => remove(it.key)} aria-label={`Remove ${it.name}`}>
              <I.close />
            </button>
          </span>
        );
      })}
      {open && images[open.i] && (
        <Lightbox paths={images.map((it) => it.preview!)} names={images.map((it) => it.name)} start={open.i} from={open.from} onClose={() => setOpen(null)} />
      )}
    </div>
  ) : null;

  const overlay = dragging ? <div className="drop-overlay">Drop files to attach</div> : null;

  const previews = images.map((it) => it.preview!);
  return { add, items, ready, uploading, compose, settled, clear, dropProps, onPaste, pick, picker, chips, overlay, previews };
}

/**
 * Send a message with its files without waiting for their uploads: the typed text shows at once and the full text
 * (with the file list) follows when the uploads end. Only files, no text: it goes when they are uploaded.
 */
export function deferSend(files: ReturnType<typeof useAttachments>, typed: string, send: (t: string, full?: () => Promise<string>) => void) {
  const uploading = files.uploading;
  const full = files.settled();
  const now = uploading ? "" : files.compose(typed);
  files.clear();
  if (!uploading) return send(now);
  if (typed) return send(typed, () => full(typed));
  void full("").then((t) => t && send(t));
}

// The textarea's styles a copy of its text needs to wrap exactly like it.
const MIRROR = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderLeftWidth', 'borderRightWidth', 'borderBottomWidth', 'textIndent', 'wordSpacing', 'tabSize'] as const;

/**
 * "[image #n]" in the composer shows as a chip with the image's thumbnail, like Conductor's. The textarea stays a plain
 * textarea (typing, the cursor, selection, undo, dictation work as before): while the text names an attached image, its
 * own text turns transparent and a copy of it lies on top (same place, same wrapping, clicks go through) that draws the
 * text and puts a chip over each label, exactly as wide as the label. A label split over two lines shows as tinted text.
 * `images`: the attached images' previews, in their numbers' order.
 */
export function RefChips({ target, text, images }: { target: React.RefObject<HTMLTextAreaElement | null>; text: string; images: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const parts = refParts(text);
  const on = parts.some((p) => typeof p !== 'string' && images[p.n - 1]);
  useLayoutEffect(() => {
    const ta = target.current;
    const el = box.current;
    if (!ta) return;
    ta.classList.toggle('refs-on', on);
    if (!on || !el) return () => ta.classList.remove('refs-on');
    const place = () => {
      const cs = getComputedStyle(ta);
      for (const k of MIRROR) el.style[k] = cs[k];
      el.style.borderStyle = 'solid';
      el.style.borderColor = 'transparent';
      el.style.top = `${ta.offsetTop}px`;
      el.style.left = `${ta.offsetLeft}px`;
      // Without a scrollbar the copy must wrap at the same width as the textarea's text.
      el.style.width = `${ta.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth)}px`;
      el.style.height = `${ta.offsetHeight}px`;
      el.scrollTop = ta.scrollTop;
      for (const m of el.querySelectorAll('mark')) m.classList.toggle('split', m.getClientRects().length > 1);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(ta);
    const onScroll = () => (el.scrollTop = ta.scrollTop);
    ta.addEventListener('scroll', onScroll);
    return () => {
      ro.disconnect();
      ta.removeEventListener('scroll', onScroll);
      ta.classList.remove('refs-on');
    };
  });
  if (!on) return null;
  return (
    <div ref={box} className="ref-chips" aria-hidden="true">
      {parts.map((p, i) => {
        if (typeof p === 'string') return p;
        const label = `[image #${p.n}]`;
        const src = images[p.n - 1];
        if (!src) return label;
        return (
          <mark key={i}>
            <span className="ref-label">{label}</span>
            <span className="ref-chip">
              <img src={src} alt="" />
              {`image #${p.n}`}
            </span>
          </mark>
        );
      })}
      {/* A last line break in a textarea still makes a line: keep the copy as tall. */}
      {text.endsWith('\n') ? ' ' : null}
    </div>
  );
}
