import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { I } from "./icons.tsx";

export const mediaSrc = (p: string) => `/media?path=${encodeURIComponent(p)}`;
export const isVideo = (p: string) => /\.(mp4|webm|mov)$/i.test(p);

const MAX = 5;

/** Full-screen view of a message's images and videos: zoom (wheel, double-click, + / −), drag to pan while zoomed,
 *  ← → between them, Esc or a click on the backdrop closes. Its keys win over the app's while it is open. */
/** `from`: where the clicked preview sits; the image grows out of it. */
export function Lightbox({ paths, start, from, onClose }: { paths: string[]; start: number; from?: DOMRect | null; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);
  const path = paths[index];
  const grown = useRef(false);
  /** The first image grows from the preview to its place (only once, only without reduced motion). */
  const grow = (img: HTMLImageElement) => {
    if (grown.current || !from || index !== start || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    grown.current = true;
    const to = img.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const s = from.width / to.width;
    img.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: "translate(0, 0) scale(1)" }], { duration: 260, easing: "cubic-bezier(.2, .8, .2, 1)" });
  };
  const many = paths.length > 1;

  const go = (d: number) => {
    setIndex((i) => (i + d + paths.length) % paths.length);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  const zoomTo = (z: number) => {
    const next = Math.min(MAX, Math.max(1, z));
    setZoom(next);
    if (next === 1) setPan({ x: 0, y: 0 });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && many) go(1);
      else if (e.key === "ArrowLeft" && many) go(-1);
      else if (e.key === "+" || e.key === "=") zoomTo(zoom * 1.5);
      else if (e.key === "-") zoomTo(zoom / 1.5);
      else if (e.key === "0") zoomTo(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const name = path.split("/").pop() ?? path;
  return createPortal(
    <div className="lightbox" role="dialog" aria-label={name} onClick={onClose}>
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span className="lightbox-name" title={path}>
          {name}
          {many && <span className="lightbox-count">{index + 1} / {paths.length}</span>}
        </span>
        {!isVideo(path) && (
          <>
            <button type="button" className="lightbox-btn" onClick={() => zoomTo(zoom / 1.5)} data-tip="Zoom out · −" aria-label="Zoom out">−</button>
            <button type="button" className="lightbox-btn" onClick={() => zoomTo(1)} data-tip="Fit · 0" aria-label="Fit">{Math.round(zoom * 100)}%</button>
            <button type="button" className="lightbox-btn" onClick={() => zoomTo(zoom * 1.5)} data-tip="Zoom in · +" aria-label="Zoom in">+</button>
          </>
        )}
        <a className="lightbox-btn" href={mediaSrc(path)} download={name} data-tip="Download" aria-label="Download">
          <I.download />
        </a>
        <button type="button" className="lightbox-btn" onClick={onClose} data-tip="Close · esc" aria-label="Close">
          <I.close />
        </button>
      </div>
      {many && (
        <>
          <button type="button" className="lightbox-nav prev" onClick={(e) => (e.stopPropagation(), go(-1))} data-tip="Previous · ←" aria-label="Previous">
            <I.back />
          </button>
          <button type="button" className="lightbox-nav next" onClick={(e) => (e.stopPropagation(), go(1))} data-tip="Next · →" aria-label="Next">
            <I.back />
          </button>
        </>
      )}
      <div
        className="lightbox-stage"
        onWheel={(e) => {
          if (isVideo(path)) return;
          zoomTo(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
        }}
      >
        {isVideo(path) ? (
          <video key={path} src={mediaSrc(path)} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} />
        ) : (
          <img
            key={path}
            src={mediaSrc(path)}
            alt={name}
            draggable={false}
            onLoad={(e) => grow(e.currentTarget)}
            className={zoom > 1 ? "zoomed" : ""}
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={() => zoomTo(zoom > 1 ? 1 : 2.5)}
            onPointerDown={(e) => {
              if (zoom === 1) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              d.moved = true;
              setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
            }}
            onPointerUp={() => (drag.current = null)}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
