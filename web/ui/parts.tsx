// The shared React parts (docs/design-system.md). Each one only puts the shared classes (./classes.ts) and the
// accessibility bits on a native element; the look lives in web/styles.css. New UI uses these instead of writing
// `className="btn …"`, its own `role="dialog"` or its own <svg> (scripts/design-lint.mjs counts those).
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref } from "react";
import { I } from "../icons.tsx";
import { badgeClass, buttonClass, iconButtonClass, type BadgeTone, type ButtonSize, type ButtonVariant } from "./classes.ts";

type NativeButton = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & { className?: string; ref?: Ref<HTMLButtonElement> };

/** A button. `variant`: primary (one per area), outline (row actions, the default), ghost (minor), danger,
 *  danger-solid. `kbd` shows its key inside the button; `tip` the tooltip (with the key, docs/ui.md). */
export function Button({ variant = "outline", size = "md", icon, kbd, tip, className, type = "button", children, ...rest }: NativeButton & { variant?: ButtonVariant; size?: ButtonSize; icon?: ReactNode; kbd?: string; tip?: string }) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} data-tip={tip} {...rest}>
      {icon}
      {children}
      {kbd && <Kbd>{kbd}</Kbd>}
    </button>
  );
}

/** A square button with only an icon: `label` is its accessible name and, unless `tip` says otherwise, its tooltip. */
export function IconButton({ label, tip, size = "md", on, danger, className, type = "button", children, ...rest }: NativeButton & { label: string; tip?: string; size?: "sm" | "md"; on?: boolean; danger?: boolean }) {
  return (
    <button type={type} className={iconButtonClass(size, { on, danger }, className)} aria-label={label} aria-pressed={on === undefined ? undefined : on} data-tip={tip ?? label} {...rest}>
      {children}
    </button>
  );
}

/** A state next to a name: neutral, outline, ok (green: live, connected), bad (red: failed), warn, now. */
export function Badge({ tone = "neutral", className, children, title }: { tone?: BadgeTone; className?: string; children: ReactNode; title?: string }) {
  return (
    <span className={badgeClass(tone, className)} title={title}>
      {children}
    </span>
  );
}

/** A key as it shows in buttons, tooltips and the ? help. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>;
}

/** An on/off switch (`input.switch`): the primary color when on. Put it inside a <label> with its text. */
export function Switch({ className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & { className?: string }) {
  return <input type="checkbox" role="switch" className={["switch", className].filter(Boolean).join(" ")} {...rest} />;
}

export type IconName = keyof typeof I;

/** An icon from web/icons.tsx by name. With `label` it is announced (role img), else hidden from screen readers. */
export function Icon({ name, label }: { name: IconName; label?: string }) {
  const Glyph = I[name] as () => ReactNode;
  return label ? (
    <span role="img" aria-label={label} className="icon">
      <Glyph />
    </span>
  ) : (
    <span aria-hidden="true" className="icon">
      <Glyph />
    </span>
  );
}

/** The loading mark (`.spin`). */
export function Spinner({ size = "md", label = "Loading" }: { size?: "sm" | "md"; label?: string }) {
  return <span className={size === "sm" ? "spin sm" : "spin"} role="status" aria-label={label} />;
}
