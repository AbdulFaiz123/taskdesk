// Files: uploads (dropped or pasted into a message) and the agents' videos and images shown in the chat.
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream';
import type { Ctx } from '../ctx.ts';
import type { Router } from './router.ts';
import { allowedHost, json, route } from './router.ts';
import { DATA_DIR } from '../store.ts';
import { personHome } from '../authz.ts';
import { isMultiplayer, listPeople } from '../people.ts';
import { voiceAudio } from '../voice.ts';

const UPLOAD_LIMIT = 50 * 1024 * 1024;

/** Saves a dropped or pasted file under ~/.taskdesk/uploads/<day>/ so the agent can read it by path. */
async function saveUpload(req: http.IncomingMessage, name: string): Promise<{ path: string; name: string; size: number }> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > UPLOAD_LIMIT) throw new Error('The file is larger than 50 MB.');
    chunks.push(chunk as Buffer);
  }
  const safe = path.basename(name).replace(/[^\w.\- ]+/g, '_').slice(-120) || 'file';
  const dir = path.join(DATA_DIR, 'uploads', new Date().toISOString().slice(0, 10));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now().toString(36)}-${safe}`);
  fs.writeFileSync(file, Buffer.concat(chunks));
  return { path: file, name: safe, size };
}

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[1] === 'upload' && method === 'POST') {
      try {
        return json(res, 200, await saveUpload(req, url.searchParams.get('name') ?? 'file'));
      } catch (e) {
        return json(res, 413, { error: (e as Error).message });
      }
    }
    return false;
  });
}

const MEDIA_MIME: Record<string, string> = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
/** Where an agent puts card media in its home: the folders the `media` field of its tools names (tools.ts). */
export const homeMediaRoots = (home: string) => [path.join(home, 'ui-walkthroughs'), path.join(home, '.taskdesk', 'uploads')];

/** Multiplayer: the agents run as each person's own user, so their videos and images are in that person's home. Both
 *  people see all tasks, so the media of both play for both. */
const mediaRoots = () => [
  path.join(os.homedir(), 'ui-walkthroughs'),
  path.join(DATA_DIR, 'uploads'),
  ...(isMultiplayer() ? listPeople().flatMap((p) => homeMediaRoots(personHome(p))) : []),
];

/** Whether a card can show this file: a media file (by its extension) in one of mediaRoots(). Same check as sendMedia. */
export function mediaServable(f: string): boolean {
  try {
    const file = fs.realpathSync(path.resolve(f));
    const roots = mediaRoots().filter((r) => fs.existsSync(r)).map((r) => fs.realpathSync(r));
    return !!MEDIA_MIME[path.extname(file).toLowerCase()] && roots.some((r) => file.startsWith(r + path.sep)) && fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Plays videos and images from the agents (UI walkthroughs) inline in the chat. Only from mediaRoots(), only media files.
 *  The caller resolved the person (index.ts refuses unknown people before this). */
export function serveMedia(ctx: Ctx, req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  // <video>/<img> cannot send the x-taskdesk header; Sec-Fetch-Site stops other websites from embedding the files.
  const site = req.headers['sec-fetch-site'];
  if (!allowedHost(req) || (site && site !== 'same-origin' && site !== 'none')) {
    res.writeHead(403);
    res.end();
    return;
  }
  sendMedia(req, res, url);
}

/** Sends one media file (with ranges for video). The caller has checked who asks. */
export function sendMedia(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  let file: string;
  // `?voice=<id>`: a voice message's recording, to play it in the chat (voice.ts).
  const voice = url.searchParams.has('voice') ? voiceAudio(url.searchParams.get('voice') ?? '') : undefined;
  try {
    file = voice ?? fs.realpathSync(path.resolve(url.searchParams.get('path') ?? ''));
    if (voice === null) throw new Error('no such recording');
  } catch {
    res.writeHead(404);
    res.end();
    return;
  }
  const type = voice ? 'audio/wav' : MEDIA_MIME[path.extname(file).toLowerCase()];
  const roots = mediaRoots().filter((r) => fs.existsSync(r)).map((r) => fs.realpathSync(r));
  if (!type || (!voice && !roots.some((r) => file.startsWith(r + path.sep))) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    res.end();
    return;
  }
  const size = fs.statSync(file).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    // pipeline: a read error (the file went away) ends the response instead of an unhandled 'error' event.
    pipeline(fs.createReadStream(file, { start, end }), res, () => {});
    return;
  }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size });
  pipeline(fs.createReadStream(file), res, () => {});
}
