/** A Bot's task title with its face in front, as the Bot list shows it: a Bot may rename its task, and the face is
 *  the Bot's own, not part of the title. A title that already starts with the face keeps one. */
export function withFace(title: string, bot?: { face?: string } | null): string {
  const face = bot?.face?.trim();
  if (!face || title.startsWith(face)) return title;
  return `${face} ${title}`;
}
