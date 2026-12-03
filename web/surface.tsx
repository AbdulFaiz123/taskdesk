// A dialog's frame: a modal over the app (scrim), or, inside Settings (⌘,), the right pane of that screen.
// The dialogs keep all their own state and calls; Settings only renders them inside <Embedded value>.
import { createContext, useContext, type HTMLAttributes, type ReactNode, type Ref } from "react";

export const Embedded = createContext(false);
export const useEmbedded = () => useContext(Embedded);

export function Surface({ className = "", onClose, children, ...rest }: { className?: string; onClose: () => void; children: ReactNode; ref?: Ref<HTMLDivElement> } & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children">) {
  const embedded = useEmbedded();
  if (embedded)
    return (
      <div className={`dialog embedded ${className}`} {...rest}>
        {children}
      </div>
    );
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className={`dialog ${className}`} onMouseDown={(e) => e.stopPropagation()} {...rest}>
        {children}
      </div>
    </div>
  );
}

/** "Close esc" at the end of a dialog's bar; Settings has its own close. */
export function CloseButton({ onClose }: { onClose: () => void }) {
  if (useEmbedded()) return null;
  return (
    <button type="button" className="btn ghost" onClick={onClose}>
      Close <kbd>esc</kbd>
    </button>
  );
}
