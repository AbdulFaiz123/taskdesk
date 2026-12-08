import path from 'node:path';

/**
 * The upload paths a message names. File names may hold spaces ("Bildschirmfoto 2026-11-20 um 10.51.22.png"), so a
 * path is not cut at the first space: from each start of `root`, the longest stretch up to the end of its line that
 * names an existing file wins (cut back at spaces and quotes/brackets until one does).
 */
export function uploadPaths(message: string, root: string, isFile: (p: string) => boolean): string[] {
  const found = new Set<string>();
  for (let at = message.indexOf(root); at >= 0; at = message.indexOf(root, at + 1)) {
    const line = message.slice(at).split('\n', 1)[0].trimEnd();
    // Candidate ends: the whole line, then every spot before a space or a closing quote/bracket, longest first.
    const ends = [line.length];
    for (let i = line.length - 1; i > root.length; i--) if (/[\s'"`)<>\]]/.test(line[i])) ends.push(i);
    for (const end of ends) {
      const p = line.slice(0, end).replace(/[\s'"`)<>\].,;:]+$/, '');
      if (p.length > root.length && isFile(p)) {
        found.add(p);
        break;
      }
    }
  }
  return [...found];
}

/** The file name an upload gets in the agent's ~/tmp/taskdesk-uploads: its day folder and name, safe for a shell. */
export const uploadCopyName = (real: string): string =>
  `${path.basename(path.dirname(real))}-${path.basename(real)}`.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_').slice(-200);
