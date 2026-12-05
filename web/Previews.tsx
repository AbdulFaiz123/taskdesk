// Previews: the pages agents opened in the preview next to the chat (`ui` open_artifact, kept on the task as
// `previews` by the server). The details panel lists the task's own at its top; a click opens the page in the
// preview again, also after it was closed.
import type { Task } from './api.ts';
import { I } from './icons.tsx';
import { previewAgo, previewName } from './previews.ts';

/** The top of the details panel: this task's previews, always. */
export function PreviewsPanel({ task, onOpen }: { task: Task; onOpen: (p: { url: string; label: string }) => void }) {
  const list = task.previews ?? [];
  if (!list.length) return null;
  const now = Date.now();
  return (
    <section className="pv-panel">
      <h3>
        Previews <span className="pcount">{list.length}</span>
      </h3>
      <div className="out-list">
        {list.map((p) => (
          <button type="button" key={p.url} className="pv-prow" onClick={() => onOpen(p)} data-tip={`${p.url} · opens next to the chat`}>
            <span className="pv-icon">
              <I.globe />
            </span>
            <span className="pv-name">{previewName(p)}</span>
            <span className="pv-ago">{previewAgo(p.at, now)}</span>
            <span className="pv-open">Open</span>
          </button>
        ))}
      </div>
    </section>
  );
}
