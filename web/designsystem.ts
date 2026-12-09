// The design gallery's data (#/design, web/DesignGallery.tsx): the tokens of design/tokens.json sorted into the
// groups the page shows. Pure, tested in designsystem.test.ts.
import tokens from "../design/tokens.json" with { type: "json" };

export type TokenRow = { name: string; light: string; dark: string; phone?: string };
export type TokenGroups = { colors: TokenRow[]; type: TokenRow[]; radii: TokenRow[]; space: TokenRow[]; shadows: TokenRow[]; layers: TokenRow[]; motion: TokenRow[]; other: TokenRow[] };

type Tokens = { theme: Record<string, { light: string; dark: string }>; static: Record<string, string>; mobile: Record<string, { light?: string; dark?: string; why?: string }> };

/** Sort every token into one group by its name. Colors: the themed ones that are not shadows or the scrim's rgb. */
export function groupTokens(t: Tokens = tokens as Tokens): TokenGroups {
  const g: TokenGroups = { colors: [], type: [], radii: [], space: [], shadows: [], layers: [], motion: [], other: [] };
  const rows: TokenRow[] = [
    ...Object.entries(t.theme).map(([name, v]) => ({ name, light: v.light, dark: v.dark })),
    ...Object.entries(t.static).map(([name, v]) => ({ name, light: v, dark: v })),
  ];
  for (const r of rows) {
    const m = t.mobile[r.name];
    if (m?.light) r.phone = `${m.light} / ${m.dark}`;
    const n = r.name;
    if (n.startsWith("shadow-") || n === "focus-ring") g.shadows.push(r);
    else if (n.startsWith("fs-") || n.startsWith("font-")) g.type.push(r);
    else if (n.startsWith("radius-")) g.radii.push(r);
    else if (n.startsWith("space-") || n.startsWith("control-h")) g.space.push(r);
    else if (n.startsWith("z-")) g.layers.push(r);
    else if (n.startsWith("dur") || n === "ease") g.motion.push(r);
    else if (/^#|^rgb|^hsl/.test(r.light)) g.colors.push(r);
    else g.other.push(r);
  }
  return g;
}
