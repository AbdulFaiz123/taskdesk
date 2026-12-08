import { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { copyLine } from './copyline.ts';

marked.setOptions({ gfm: true, breaks: true });
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noreferrer');
  }
});

// A copy button on every code block. Added after sanitizing (our own fixed markup), clicks are handled on the wrapper.
const COPY_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>';
const CODE_COPY = `<button type="button" class="code-copy" data-tip="Copy code" aria-label="Copy code">${COPY_SVG}</button>`;

function flash(el: Element, tip: string) {
  el.classList.add('done');
  el.setAttribute('data-tip', 'Copied');
  setTimeout(() => {
    el.classList.remove('done');
    el.setAttribute('data-tip', tip);
  }, 1200);
}

// A click on a code block's button copies the block; a click on inline code copies that code (not while text is selected).
function onCodeCopy(e: React.MouseEvent<HTMLDivElement>) {
  const target = e.target as HTMLElement;
  const btn = target.closest('.code-copy');
  if (btn) {
    const code = btn.parentElement?.querySelector('code') ?? btn.parentElement;
    const text = (code?.textContent ?? '').replace(/\n$/, '');
    void navigator.clipboard.writeText(text).then(() => flash(btn, btn.closest('.copy-line') ? 'Copy' : 'Copy code'));
    return;
  }
  const inline = target.closest('code');
  if (!inline || inline.closest('pre') || inline.closest('a')) return;
  if ((window.getSelection()?.toString() ?? '') !== '') return;
  void navigator.clipboard.writeText(inline.textContent ?? '').then(() => flash(inline, 'Click to copy'));
}

/** A paragraph or list item that is only `code` (+ "(note)"): its own line with a Copy button (copyline.ts). Built with DOM calls, no HTML. */
function toCopyLine(el: Element) {
  let src = '';
  for (const n of el.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) src += n.textContent ?? '';
    else if (n instanceof Element && n.tagName === 'CODE') src += `\`${n.textContent ?? ''}\``;
    else return;
  }
  const line = copyLine(src);
  if (!line) return;
  const box = document.createElement('span');
  box.className = 'copy-line';
  const code = document.createElement('code');
  code.textContent = line.code;
  box.appendChild(code);
  if (line.note) {
    const note = document.createElement('span');
    note.className = 'copy-note';
    note.textContent = line.note;
    box.appendChild(note);
  }
  box.insertAdjacentHTML('beforeend', CODE_COPY.replace('Copy code', 'Copy').replace('Copy code', 'Copy'));
  el.replaceChildren(box);
}

export function Md({ text, className }: { text: string; className?: string }) {
  const html = useMemo(
    () => {
      // Add the copy button to the sanitized DOM, not to the HTML string (a "<pre>" inside text stays text).
      const frag = DOMPurify.sanitize(marked.parse(text, { async: false }) as string, { RETURN_DOM_FRAGMENT: true });
      for (const pre of frag.querySelectorAll('pre')) pre.insertAdjacentHTML('afterbegin', CODE_COPY);
      for (const el of frag.querySelectorAll('p, li')) toCopyLine(el);
      for (const code of frag.querySelectorAll('code')) if (!code.closest('pre') && !code.closest('a') && !code.closest('.copy-line')) code.setAttribute('data-tip', 'Click to copy');
      const box = document.createElement('div');
      box.appendChild(frag);
      return box.innerHTML;
    },
    [text],
  );
  // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized above
  return <div className={`md ${className ?? ''}`} onClick={onCodeCopy} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function ago(ts: number) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function duration(ms: number) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export const folderName = (p: string) => p.split('/').filter(Boolean).slice(-1)[0] ?? p;
export const tildify = (p: string) => p.replace(/^\/Users\/[^/]+/, '~');

/** Token counts (the panel's Context row, a compaction row): 412k, 1.0M. */
export const kTok = (x: number) => (x >= 1_000_000 ? `${(x / 1_000_000).toFixed(1)}M` : `${Math.round(x / 1000)}k`);
