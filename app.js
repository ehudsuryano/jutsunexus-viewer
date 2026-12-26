/*
 * JutsuNexus Viewer — opens JutsuNexus packages and technique links entirely in the browser.
 *
 * Nothing is uploaded. A package is read straight from the file the visitor picks: the ZIP's
 * central directory is parsed here, and each entry is a lazy slice of that file. The app writes
 * packages with STORE (no compression), so a video entry is played directly from its slice
 * without copying it into memory — which is what keeps a phone browser (iPhone included) from
 * running out of memory on a package full of clips. DEFLATE entries (older Kotlin-app packages)
 * are inflated with pako.
 *
 * Technique links carry the technique in the URL fragment (#t1.<data>). Browsers never send the
 * fragment to the server, so the page host never sees it. Format: JSON with short keys → raw
 * DEFLATE → base64url, identical to src/utils/techniqueLink.ts in the app. Change both or neither.
 *
 * Syllabus links (#d1.<Drive file id>, the app's "Send by Drive link") open as a page: the package
 * is read piece by piece from the instructor's Google Drive, always in its current version.
 */
'use strict';

// --- language ---------------------------------------------------------------------------------
// An open package is shown in Hebrew to a Hebrew browser; the home page and the hand-over pages
// are English only. The keys are the English texts.

const HEBREW_BROWSER = /^(he|iw)\b/i.test((navigator.languages && navigator.languages[0]) || navigator.language || '');
const HE = {
  'Opening {name}…': 'פותחים את {name}…',
  'the syllabus': 'תוכנית הלימוד',
  'Package': 'חבילה',
  'Open another': 'פתיחת חבילה אחרת',
  'Back': 'חזרה',
  'Technique': 'טכניקה',
  'Nothing in here.': 'אין כאן כלום.',
  'exported {date}': 'יוצא בתאריך {date}',
  'updated {date}': 'עודכן בתאריך {date}',
  'without media': 'ללא מדיה',
  'Beginner': 'מתחילים', 'Intermediate': 'בינוני', 'Advanced': 'מתקדם', 'Expert': 'מומחה',
  'Offense': 'התקפה', 'Defense': 'הגנה', 'Counter': 'התקפת נגד', 'Transition': 'מעבר',
  'Description': 'תיאור', 'Execution steps': 'שלבי ביצוע', 'Notes': 'הערות', 'Links': 'קישורים',
  'Media ({n})': 'מדיה ({n})',
  'This package was shared without media.': 'החבילה שותפה ללא מדיה.',
  'Missing from package': 'חסר בחבילה',
  'Video': 'סרטון',
  'Loading…': 'טוען…',
  'Loading… {n}%': 'טוען… {n}%',
  'Try again': 'ניסיון נוסף',
  'Download {name}': 'הורדת {name}',
  'Search techniques': 'חיפוש טכניקות',
  'No techniques found.': 'לא נמצאו טכניקות.',
  'Follow in JutsuNexus': 'מעקב באפליקציית JutsuNexus',
  'Share': 'שיתוף',
  'Link copied': 'הקישור הועתק',
  'Keep this syllabus': 'לשמור את תוכנית הלימוד',
  'Follow it in the JutsuNexus app to have it offline, get its updates and log your practice.':
    'אפשר לעקוב אחריה באפליקציית JutsuNexus: היא זמינה גם בלי אינטרנט, מתעדכנת, ואפשר לתעד בה אימונים.',
  'Don’t have the app?': 'אין לכם את האפליקציה?',
  'Get JutsuNexus': 'להורדת JutsuNexus',
  'The app is for Android. On an iPhone or a computer, copy this link and paste it under Import in the web app.':
    'האפליקציה מיועדת לאנדרואיד. באייפון או במחשב אפשר להעתיק את הקישור ולהדביק אותו במסך הייבוא של אפליקציית הרשת.',
  'Copy link': 'העתקת הקישור',
  'Open the web app': 'לאפליקציית הרשת',
  'This syllabus couldn’t be opened': 'לא הצלחנו לפתוח את תוכנית הלימוד',
  'You can still open it in the app, or download the .zip from Google Drive and open it here.':
    'עדיין אפשר לפתוח אותה באפליקציה, או להוריד את קובץ ה־zip מ־Google Drive ולפתוח אותו כאן.',
  'Open in Google Drive': 'פתיחה ב־Google Drive',
  'Open a package': 'פתיחת חבילה',
  'Couldn’t connect. Check your internet connection and try again.': 'אין חיבור. בדקו את החיבור לאינטרנט ונסו שוב.',
  'This syllabus is no longer shared, or its link is wrong.': 'תוכנית הלימוד כבר לא משותפת, או שהקישור שגוי.',
  'This syllabus is not shared with everyone who has the link.': 'תוכנית הלימוד לא משותפת עם כל מי שיש לו את הקישור.',
  'Google Drive is limiting downloads right now. Wait a while and try again.':
    'Google Drive מגביל כרגע הורדות. חכו קצת ונסו שוב.',
  'Google Drive answered with an error ({status}).': 'Google Drive החזיר שגיאה ({status}).',
  'The syllabus was just updated. Reload the page to see the new version.':
    'תוכנית הלימוד עודכנה הרגע. רעננו את הדף כדי לראות את הגרסה החדשה.',
  'Reload': 'רענון',
  'Support JutsuNexus: leave a tip with PayPal': 'תמיכה ב-JutsuNexus: השארת טיפ ב-PayPal',
};
let ui = 'en';

function tr(text, vars) {
  let out = (ui === 'he' && HE[text]) || text;
  for (const [k, v] of Object.entries(vars || {})) out = out.split(`{${k}}`).join(String(v));
  return out;
}

/** "1 group", "3 techniques"… in the page's language. */
function countOf(n, what) {
  if (ui === 'he') {
    const [one, many] = { group: ['תיקייה אחת', 'תיקיות'], technique: ['טכניקה אחת', 'טכניקות'], media: ['פריט מדיה אחד', 'פריטי מדיה'] }[what];
    return n === 1 ? one : `${n} ${many}`;
  }
  return `${n} ${what === 'media' ? 'media' : n === 1 ? what : `${what}s`}`;
}

function useLanguage(forPackage) {
  ui = forPackage && HEBREW_BROWSER ? 'he' : 'en';
  document.documentElement.lang = ui;
  document.documentElement.dir = ui === 'he' ? 'rtl' : 'ltr';
  document.getElementById('open-other').textContent = tr('Open another');
  document.getElementById('back').setAttribute('aria-label', tr('Back'));
}

// --- tiny DOM helper --------------------------------------------------------------------------

/** Builds elements from data without ever passing package text through innerHTML. */
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

/** replaceChildren that skips null/false; the DOM's own turns a null into the text "null". */
function fill(el, ...children) {
  el.replaceChildren(...children.flat().filter((c) => c != null && c !== false));
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  folder: 'M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z',
  technique: 'M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z',
  play: 'M8 5v14l11-7z',
  link: 'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z',
  youtube: 'M21.58 7.19c-.23-.86-.91-1.54-1.77-1.77C18.25 5 12 5 12 5s-6.25 0-7.81.42c-.86.23-1.54.91-1.77 1.77C2 8.75 2 12 2 12s0 3.25.42 4.81c.23.86.91 1.54 1.77 1.77C5.75 19 12 19 12 19s6.25 0 7.81-.42c.86-.23 1.54-.91 1.77-1.77C22 15.25 22 12 22 12s0-3.25-.42-4.81zM10 15V9l5.2 3L10 15z',
  doc: 'M6 2c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6H6zm7 7V3.5L18.5 9H13z',
  bookmark: 'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z',
  zip: 'M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-2 6h-2v2h2v2h-2v2h-2v-2h2v-2h-2v-2h2v-2h-2V8h2v2h2v2z',
};
function icon(name, size = 24) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

// --- ZIP reading (central directory + lazy slices) ------------------------------------------

const utf8 = new TextDecoder('utf-8');

// A "source" is where package bytes come from: a file the visitor picked, or a link. The ZIP code
// only ever asks for byte ranges, so a linked package is read the same lazy way as a local one —
// the index first, then each photo or video only when it is looked at.

function fileSource(file) {
  return {
    name: file.name,
    read: async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer()),
    readTail: async (n) =>
      new Uint8Array(await file.slice(Math.max(0, file.size - n), file.size).arrayBuffer()),
    // A zero-copy slice of the picked file: video plays from it without entering memory.
    blob: async (start, end, type) => file.slice(start, end, type || ''),
  };
}

/**
 * The same link rewriting the app does (src/data/transfer/remotePackage.ts): Drive share links →
 * the usercontent download endpoint, Dropbox → dl=1, GitHub blob → raw.
 *
 * Drive's download endpoint answers 403 to any request from a web page (`Sec-Fetch-Site:
 * cross-site`, measured 2026-09-29), so Drive files are read through the Drive API instead: see
 * driveSource. raw.githubusercontent.com does allow web pages, with Range.
 */
function resolveDownloadUrl(input) {
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (/(^|\.)(drive|docs|drive\.usercontent)\.google\.com$/.test(url.hostname)) {
    const m = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(url.pathname);
    const id = m ? m[1] : url.searchParams.get('id');
    if (id) return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
  }
  if (/(^|\.)dropbox\.com$/.test(url.hostname)) {
    url.searchParams.set('dl', '1');
    return url.toString();
  }
  if (url.hostname === 'github.com') {
    const m = /^\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(url.pathname);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  return url.toString();
}

function sourceName(link) {
  try {
    const u = new URL(link);
    if (/google\.com$/.test(u.hostname)) return 'Package from Google Drive';
    if (/dropbox/.test(u.hostname)) return 'Package from Dropbox';
    const last = decodeURIComponent(u.pathname.split('/').pop() || '');
    return last || u.hostname;
  } catch {
    return 'Package';
  }
}

// Google project "JutsuNexus", the web app's key. Public by design: it ships inside this page. Google
// accepts it only from ehudsuryano.github.io (and localhost for testing) and only for the Drive API.
const GOOGLE_API_KEY = 'AIzaSyA6DwiqiYqBY7RsQLrvu5jSf3QDICWAaCE';
const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const VIEWER_URL = 'https://ehudsuryano.github.io/jutsunexus-viewer/';
const TIP_URL = 'https://paypal.me/ehudsuryano';
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.jutsunexus.app';
const WEB_APP_URL = 'https://ehudsuryano.github.io/jutsunexus-webapp/#/import';

/** The Drive file id in a syllabus link (#d1.<id>) or a Drive share or download link, or null. */
function driveIdFrom(text) {
  const own = /#d1\.([A-Za-z0-9_-]{10,})/.exec(text || '');
  if (own) return own[1];
  const m = /^https:\/\/drive\.usercontent\.google\.com\/download\?id=([A-Za-z0-9_-]{10,})/.exec(resolveDownloadUrl(text || '') || '');
  return m ? m[1] : null;
}

/**
 * Google sometimes refuses downloads from an internet connection that made many ("automated
 * queries"). That answer is a page the browser won't let us read, so it looks like no connection:
 * once Drive has answered for the file (`contents`), a failure while online means this refusal.
 */
async function driveFetch(url, init, contents) {
  let r;
  try {
    // no-store: the same link holds a new version after every upload.
    r = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    if (contents && navigator.onLine) throw new Error(tr('Google Drive is limiting downloads right now. Wait a while and try again.'));
    throw new Error(tr('Couldn’t connect. Check your internet connection and try again.'));
  }
  if (r.ok) return r;
  let reason = '';
  try { reason = (await r.json()).error.errors[0].reason || ''; } catch { /* no JSON body */ }
  if (r.status === 404) throw new Error(tr('This syllabus is no longer shared, or its link is wrong.'));
  if (r.status === 429 || /limit|quota/i.test(reason)) {
    throw new Error(tr('Google Drive is limiting downloads right now. Wait a while and try again.'));
  }
  if (r.status === 401 || r.status === 403) throw new Error(tr('This syllabus is not shared with everyone who has the link.'));
  throw new Error(tr('Google Drive answered with an error ({status}).', { status: r.status }));
}

/** Lets at most `max` downloads run at once, so a long list of covers doesn't flood Drive. */
function limiter(max) {
  let running = 0;
  const waiting = [];
  return async (job) => {
    if (running >= max) await new Promise((go) => waiting.push(go));
    else running++;
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next(); // takes over this one's place
      else running--;
    }
  };
}

/** A package in someone's Google Drive ("Anyone with the link"), read in byte ranges. */
async function driveSource(fileId) {
  const file = `${DRIVE_API}/${encodeURIComponent(fileId)}`;
  const common = `supportsAllDrives=true&key=${GOOGLE_API_KEY}`;
  const meta = await (await driveFetch(`${file}?fields=name,size&${common}`)).json();
  const size = Number(meta.size || 0);
  const slot = limiter(4);

  const read = (start, end, onProgress) => slot(async () => {
    const r = await driveFetch(`${file}?alt=media&${common}`, { headers: { Range: `bytes=${start}-${end - 1}` } }, true);
    if (!onProgress || !r.body) return new Uint8Array(await r.arrayBuffer());
    const out = new Uint8Array(end - start);
    const reader = r.body.getReader();
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > out.length) throw new Error(tr('The syllabus was just updated. Reload the page to see the new version.'));
      out.set(value, at);
      at += value.length;
      onProgress(at / out.length);
    }
    return out.subarray(0, at);
  });

  const tailStart = Math.max(0, size - 22 - 65535);
  const tail = await read(tailStart, size);
  return {
    name: meta.name || 'JutsuNexus',
    driveId: fileId,
    remote: true,
    size,
    // The ZIP's index usually sits inside the tail that is already here.
    read: async (start, end, onProgress) =>
      start >= tailStart && end <= size ? tail.slice(start - tailStart, end - tailStart) : read(start, end, onProgress),
    readTail: async () => tail,
  };
}

async function urlSource(link) {
  const url = resolveDownloadUrl(link);
  if (!url) throw new Error('That is not a web link.');
  const driveId = driveIdFrom(link);
  if (driveId) return driveSource(driveId);
  const fetchRange = async (range) => {
    let r;
    try {
      r = await fetch(url, { headers: { Range: range } });
    } catch {
      throw new Error('That link can’t be read from a web page. Download the .zip and open it here instead.');
    }
    if (r.status === 401 || r.status === 403) throw new Error('The link is not public. In Drive, set sharing to “Anyone with the link”.');
    if (r.status === 404) throw new Error('Nothing is at that link any more.');
    if (!r.ok) throw new Error(`The link answered with an error (HTTP ${r.status}).`);
    if (/text\/html/i.test(r.headers.get('content-type') || '')) {
      throw new Error('That link opens a web page, not a package. If it is a Drive link, set sharing to “Anyone with the link”.');
    }
    return r;
  };

  // A server that ignores Range sends the whole file back: then just hold it as a local file.
  const tailResponse = await fetchRange('bytes=-65557');
  if (tailResponse.status === 200) {
    const blob = await tailResponse.blob();
    return fileSource(new File([blob], sourceName(link)));
  }
  const tail = new Uint8Array(await tailResponse.arrayBuffer());
  const read = async (start, end) =>
    new Uint8Array(await (await fetchRange(`bytes=${start}-${end - 1}`)).arrayBuffer());
  return {
    name: sourceName(link),
    link,
    read,
    readTail: async () => tail,
    blob: async (start, end, type) => new Blob([await read(start, end)], { type: type || '' }),
  };
}

/** u64 little-endian as a Number; exact below 2^53, which no phone file approaches. */
function u64(view, at) {
  return view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32;
}

async function openZip(src) {
  const tail = await src.readTail(22 + 65535);
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file is not a ZIP package.');

  let count = tv.getUint16(eocd + 10, true);
  let cdSize = tv.getUint32(eocd + 12, true);
  let cdOffset = tv.getUint32(eocd + 16, true);

  // ZIP64: the real numbers live in a separate record the locator points at.
  if (cdOffset === 0xffffffff || count === 0xffff || cdSize === 0xffffffff) {
    const loc = eocd - 20;
    if (loc < 0 || tv.getUint32(loc, true) !== 0x07064b50) throw new Error('Unsupported ZIP layout.');
    const z64At = u64(tv, loc + 8);
    const zb = await src.read(z64At, z64At + 56);
    const z = new DataView(zb.buffer, zb.byteOffset, zb.byteLength);
    if (z.getUint32(0, true) !== 0x06064b50) throw new Error('Damaged ZIP64 record.');
    count = u64(z, 32);
    cdSize = u64(z, 40);
    cdOffset = u64(z, 48);
  }

  const cd = await src.read(cdOffset, cdOffset + cdSize);
  const v = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const entries = new Map();
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.length; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    let compSize = v.getUint32(p + 20, true);
    let size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    let offset = v.getUint32(p + 42, true);
    const name = utf8.decode(cd.subarray(p + 46, p + 46 + nameLen));
    // ZIP64 extra field: only the values that overflowed are present, in this order.
    let e = p + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = v.getUint16(e, true);
      const len = v.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = u64(v, q); q += 8; }
        if (compSize === 0xffffffff) { compSize = u64(v, q); q += 8; }
        if (offset === 0xffffffff) { offset = u64(v, q); }
      }
      e += 4 + len;
    }
    entries.set(name.replace(/\\/g, '/'), { name, method, compSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** A Blob of one entry's contents. For a picked file, STORE entries are zero-copy slices. */
async function entryBlob(src, entry, type, onProgress) {
  if (src.remote) return remoteEntryBlob(src, entry, type, onProgress);
  const hb = await src.read(entry.offset, entry.offset + 30);
  const head = new DataView(hb.buffer, hb.byteOffset, hb.byteLength);
  if (head.getUint32(0, true) !== 0x04034b50) throw new Error(`Damaged entry: ${entry.name}`);
  const start = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = await src.blob(start, start + entry.compSize, type);
  if (entry.method === 0) return raw;
  if (entry.method === 8) {
    const out = pako.inflateRaw(new Uint8Array(await raw.arrayBuffer()));
    return new Blob([out], { type: type || '' });
  }
  throw new Error(`Unsupported compression in ${entry.name}`);
}

/**
 * The same from a Drive file, in one request: the local header's exact length isn't known before
 * reading it, so a little more is asked for and the contents are cut out of the answer.
 */
async function remoteEntryBlob(src, entry, type, onProgress) {
  const nameLength = new TextEncoder().encode(entry.name).length;
  const wanted = entry.offset + 30 + nameLength + 256 + entry.compSize;
  const b = await src.read(entry.offset, Math.min(src.size, wanted), onProgress);
  const head = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // The index read earlier no longer matches the file: a new version was uploaded meanwhile.
  const changed = () => new Error(tr('The syllabus was just updated. Reload the page to see the new version.'));
  if (b.length < 30 || head.getUint32(0, true) !== 0x04034b50) throw changed();
  const nameLen = head.getUint16(26, true);
  if (utf8.decode(b.subarray(30, 30 + nameLen)).replace(/\\/g, '/') !== entry.name) throw changed();
  const start = 30 + nameLen + head.getUint16(28, true);
  let data = b.subarray(start, start + entry.compSize);
  if (data.length < entry.compSize) {
    data = (await src.read(entry.offset + start, entry.offset + start + entry.compSize, onProgress));
  }
  if (entry.method === 8) data = pako.inflateRaw(data);
  else if (entry.method !== 0) throw new Error(`Unsupported compression in ${entry.name}`);
  return new Blob([data], { type: type || '' });
}

// --- H.264 level fix --------------------------------------------------------------------------
// Clips compressed by the Android app before 1.9.4 are labelled H.264 level 6.0 (the phone's
// encoder picked it), whatever their size. iPhones refuse any level above 5.2 outright ("Error 4"),
// though the picture is well within what they decode. The level is only a label: one byte in the
// avcC box and one in the SPS it carries, both inside `moov`. A video is played from a copy with
// those bytes set to the lowest level it really fits; the copy is the old file's slices around a
// patched `moov` (tens of KB), so nothing large is read or held in memory.
// Same logic as avcfix.js in the web app and AvcLevelFix.kt in the Android app.

const AVC_MAX_PLAYABLE_LEVEL = 52;
/** [level_idc, MaxMBPS, MaxFS, MaxDpbMbs, max bit/s for High profile] (H.264 Tables A-1, A-2). */
const AVC_LEVELS = [
  [31, 108000, 3600, 18000, 17.5e6],
  [40, 245760, 8192, 32768, 25e6],
  [51, 983040, 36864, 184320, 300e6],
  [52, 2073600, 36864, 184320, 300e6],
];

const fourccAt = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
const be16 = (b, i) => (b[i] << 8) | b[i + 1];
const be32 = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const blobBytes = async (blob, start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer());

/** { start, end } of a top-level MP4 box, reading only box headers. */
async function topBox(blob, type) {
  let off = 0;
  for (let n = 0; n < 64 && off + 8 <= blob.size; n++) {
    const hd = await blobBytes(blob, off, Math.min(blob.size, off + 16));
    let len = be32(hd, 0);
    let hdr = 8;
    if (len === 1) {
      if (hd.length < 16) return null;
      len = be32(hd, 8) * 4294967296 + be32(hd, 12);
      hdr = 16;
    } else if (len === 0) {
      len = blob.size - off;
    }
    if (len < hdr) return null;
    if (fourccAt(hd, 4) === type) return { start: off, end: off + len };
    off += len;
  }
  return null;
}

/**
 * The lowest level whose limits the video stays within (frame size at up to 60 fps, the average
 * bitrate with 2x headroom, every declared reference frame plus one and never fewer than 5), or 0
 * when none up to 5.2 fits — then the label is honest and stays.
 */
function avcLevelFor(width, height, bitsPerSecond, refFrames) {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  if (!mbs) return 0;
  const frames = Math.max(5, refFrames + 1);
  for (const [level, maxMbps, maxFs, maxDpb, maxBr] of AVC_LEVELS) {
    const dpbFrames = Math.min(Math.floor(maxDpb / mbs), 16);
    if (mbs <= maxFs && mbs * 60 <= maxMbps && dpbFrames >= frames && bitsPerSecond * 2 <= maxBr) return level;
  }
  return 0;
}

/** max_num_ref_frames from an SPS NAL unit, or 16 when it can't be read. */
function spsRefFrames(nal) {
  try {
    const rbsp = [];
    for (let i = 1; i < nal.length; i++) {
      if (i >= 3 && nal[i] === 3 && nal[i - 1] === 0 && nal[i - 2] === 0) continue;
      rbsp.push(nal[i]);
    }
    let bit = 24;
    const u1 = () => { const v = (rbsp[bit >> 3] >> (7 - (bit & 7))) & 1; bit++; return v; };
    const ue = () => {
      let zeros = 0;
      while (u1() === 0) { if (++zeros > 31) throw new Error('bad ue'); }
      let v = 0;
      for (let k = 0; k < zeros; k++) v = v * 2 + u1();
      return 2 ** zeros - 1 + v;
    };
    const profile = rbsp[0];
    ue();
    if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
      if (ue() === 3) u1();
      ue(); ue(); u1();
      if (u1()) return 16;
    }
    ue();
    const pocType = ue();
    if (pocType === 0) ue();
    else if (pocType === 1) {
      u1(); ue(); ue();
      for (let k = 0, n = ue(); k < n; k++) ue();
    }
    const refs = ue();
    return refs >= 0 && refs <= 16 ? refs : 16;
  } catch {
    return 16;
  }
}

/** The video relabelled to a level iPhones accept, or null when it needs nothing. Never throws. */
async function relabelledVideo(blob) {
  try {
    if (!blob || blob.size < 16) return null;
    const moov = await topBox(blob, 'moov');
    if (!moov || moov.end - moov.start > 16 * 1024 * 1024) return null;
    const b = await blobBytes(blob, moov.start, moov.end);
    let seconds = 0;
    for (let i = 4; i + 36 <= b.length; i++) {
      if (b[i] !== 0x6d || fourccAt(b, i) !== 'mvhd') continue;
      const v1 = b[i + 4] === 1;
      const scale = v1 ? be32(b, i + 24) : be32(b, i + 16);
      const dur = v1 ? be32(b, i + 28) * 4294967296 + be32(b, i + 32) : be32(b, i + 20);
      seconds = scale ? dur / scale : 0;
      break;
    }
    const bitsPerSecond = seconds > 0 ? (blob.size * 8) / seconds : 0;
    let changed = false;
    for (let i = 4; i + 4 <= b.length; i++) {
      if (b[i] !== 0x61 || fourccAt(b, i) !== 'avc1') continue;
      const entryEnd = i - 4 + be32(b, i - 4);
      if (entryEnd > b.length || entryEnd < i + 82) continue;
      const width = be16(b, i + 28);
      const height = be16(b, i + 30);
      for (let j = i + 82; j + 4 <= entryEnd; j++) {
        if (b[j] !== 0x61 || fourccAt(b, j) !== 'avcC') continue;
        const p = j + 4;
        if (b[p] !== 1 || b[p + 3] <= AVC_MAX_PLAYABLE_LEVEL) break;
        const at = [p + 3];
        let refFrames = 0;
        let s = p + 6;
        for (let k = 0, n = b[p + 5] & 0x1f; k < n && s + 2 <= entryEnd; k++) {
          const len = be16(b, s);
          if (len >= 4 && s + 2 + len <= entryEnd) {
            at.push(s + 5);
            refFrames = Math.max(refFrames, spsRefFrames(b.subarray(s + 2, s + 2 + len)));
          }
          s += 2 + len;
        }
        if (at.length === 1) refFrames = 16;
        const level = avcLevelFor(width, height, bitsPerSecond, refFrames);
        if (level) {
          for (const a of at) if (b[a] > AVC_MAX_PLAYABLE_LEVEL) b[a] = level;
          changed = true;
        }
        break;
      }
    }
    if (!changed) return null;
    return new Blob([blob.slice(0, moov.start), b, blob.slice(moov.end)], { type: blob.type || 'video/mp4' });
  } catch {
    return null;
  }
}

// --- state ------------------------------------------------------------------------------------

const $main = document.getElementById('main');
const $crumbs = document.getElementById('crumbs');
const $back = document.getElementById('back');
const $openOther = document.getElementById('open-other');
const $fileInput = document.getElementById('file-input');

/** The open package, or null. */
let pkg = null;
/** Object URLs handed out for the open package; revoked when another one is opened. */
let objectUrls = new Map();
/** Videos relabelled for playback (see the level fix above): entry name -> the relabelled Blob. */
let relabelled = new Map();
/** URLs replaced by a whole copy, revoked with the rest. */
let staleUrls = [];

/** Downloads under way: entry name -> promise of its URL, so a tile and the viewer share one. */
let pendingUrls = new Map();

function urlFor(entryName, type, onProgress) {
  if (objectUrls.has(entryName)) return Promise.resolve(objectUrls.get(entryName));
  if (pendingUrls.has(entryName)) return pendingUrls.get(entryName);
  const pending = pendingUrls;
  const job = makeUrl(entryName, type, onProgress).finally(() => pending.delete(entryName));
  pending.set(entryName, job);
  return job;
}

async function makeUrl(entryName, type, onProgress) {
  const from = pkg;
  const entry = from.entries.get(entryName);
  if (!entry) return null;
  let blob = await entryBlob(from.source, entry, type, onProgress);
  let fixed = null;
  if (/^video\//.test(type || '')) {
    fixed = await relabelledVideo(blob);
    if (fixed) blob = fixed;
  }
  if (pkg !== from) return null; // another package was opened meanwhile
  if (fixed) relabelled.set(entryName, fixed);
  const url = URL.createObjectURL(blob);
  objectUrls.set(entryName, url);
  return url;
}

/**
 * For a relabelled video that still fails to load: the same bytes as one block in memory, in case
 * a browser won't play a Blob stitched from slices. Null when there is nothing to retry.
 */
async function wholeCopyUrl(entryName) {
  const fixed = relabelled.get(entryName);
  if (!fixed) return null;
  relabelled.delete(entryName); // one retry
  const url = URL.createObjectURL(new Blob([await fixed.arrayBuffer()], { type: fixed.type }));
  // The old URL stays valid: a thumbnail may still be showing it. It goes with the package.
  staleUrls.push(objectUrls.get(entryName));
  objectUrls.set(entryName, url);
  return url;
}

function releaseUrls() {
  for (const url of objectUrls.values()) URL.revokeObjectURL(url);
  objectUrls = new Map();
  pendingUrls = new Map();
  relabelled = new Map();
  for (const url of staleUrls) if (url) URL.revokeObjectURL(url);
  staleUrls = [];
}

function guessMime(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    heic: 'image/heic', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime',
    webm: 'video/webm', '3gp': 'video/3gpp', pdf: 'application/pdf',
  }[ext] || '';
}

/** Counts openings, so one that finishes after the visitor went elsewhere is dropped. */
let loadCount = 0;
/** The Drive file being opened, if any. */
let loadingDriveId = null;

/** Opens a syllabus from Drive. `arrived`: the visitor came by its link, so Back leaves the page. */
function openDrive(fileId, arrived) {
  loadingDriveId = fileId;
  useLanguage(true);
  return loadPackage(driveSource(fileId), tr('the syllabus'), { driveId: fileId, arrived });
}

/** `open` is a source, or a promise of one (a link still being resolved). */
async function loadPackage(open, label, { driveId = null, arrived = false } = {}) {
  const turn = ++loadCount;
  if (!driveId) loadingDriveId = null;
  useLanguage(true);
  showLoading(tr('Opening {name}…', { name: label }));
  try {
    const source = await open;
    const entries = await openZip(source);
    const read = async (name) => {
      const entry = entries.get(name);
      if (!entry) return null;
      return JSON.parse(await (await entryBlob(source, entry)).text());
    };
    const manifest = await read('manifest.json');
    if (!manifest) throw new Error('This ZIP is not a JutsuNexus package (manifest.json is missing).');
    const content = (await read('content.json')) || {};

    const groups = content.groups || [];
    const techniques = content.techniques || [];
    const media = content.media || [];
    const groupIds = new Set(groups.map((g) => g.id));
    const parentOf = (g) => (g.parentId != null && groupIds.has(g.parentId) ? g.parentId : null);
    const groupOf = (t) => (t.groupId != null && groupIds.has(t.groupId) ? t.groupId : null);

    const childGroups = new Map();
    for (const g of groups) push(childGroups, parentOf(g), g);
    const childTechniques = new Map();
    for (const t of techniques) push(childTechniques, groupOf(t), t);
    const mediaByTechnique = new Map();
    for (const m of media) push(mediaByTechnique, m.techniqueId, m);
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    for (const list of childGroups.values()) list.sort(byName);
    for (const list of childTechniques.values()) list.sort(byName);
    for (const [id, list] of mediaByTechnique) mediaByTechnique.set(id, videosFirst(list));

    if (turn !== loadCount) return;
    loadingDriveId = null;
    releaseUrls();
    pkg = {
      source,
      name: source.name,
      entries,
      manifest,
      groups: new Map(groups.map((g) => [g.id, g])),
      techniques: new Map(techniques.map((t) => [t.id, t])),
      childGroups,
      childTechniques,
      mediaByTechnique,
      parentOf,
      groupOf,
    };

    // A single-technique package opens on the technique; everything else on its top level.
    const roots = childGroups.get(null) || [];
    const rootTechs = childTechniques.get(null) || [];
    const start =
      roots.length === 0 && rootTechs.length === 1
        ? { view: 'technique', id: rootTechs[0].id }
        : roots.length === 1 && rootTechs.length === 0
          ? { view: 'group', id: roots[0].id }
          : { view: 'group', id: null };
    pkg.start = start;
    // A linked package keeps its link in the address, so the page can be bookmarked or shared.
    const address = source.link ? `${location.pathname}?open=${encodeURIComponent(source.link)}` : pageAddress();
    if (arrived) history.replaceState(start, '', address);
    else history.pushState(start, '', address);
    render(start);
  } catch (err) {
    if (turn !== loadCount) return;
    loadingDriveId = null;
    pkg = null;
    if (driveId) renderDriveError(driveId, err.message || String(err));
    else renderHome(err.message || String(err));
  }
}

/** The address of the open package: a syllabus keeps its link, so a reload or a bookmark works. */
function pageAddress() {
  return pkg && pkg.source.driveId ? `${location.pathname}#d1.${pkg.source.driveId}` : location.pathname;
}

function push(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Same order as the app's grid: videos, then photos, then documents; stored order within. */
function videosFirst(list) {
  const rank = { VIDEO: 0, IMAGE: 1 };
  return list
    .map((m, i) => ({ m, i }))
    .sort((a, b) =>
      (rank[a.m.type] ?? 2) - (rank[b.m.type] ?? 2) ||
      (a.m.sortOrder ?? 0) - (b.m.sortOrder ?? 0) ||
      a.i - b.i)
    .map((x) => x.m);
}

// --- rendering --------------------------------------------------------------------------------

function showLoading(text) {
  $crumbs.hidden = true;
  fill($main, h('p', { class: 'loading' }, text));
}

function setChrome({ back, other }) {
  $back.hidden = !back;
  $openOther.hidden = !other;
}

function render(state) {
  window.scrollTo(0, 0);
  useLanguage(!!pkg && !!state && state.view !== 'link' && state.view !== 'home');
  if (state && state.view === 'link') return renderLink(state.token);
  if (!pkg || !state || state.view === 'home') return renderHome();
  if (state.view === 'technique' && pkg.techniques.has(state.id)) return renderTechnique(pkg.techniques.get(state.id));
  return renderGroup(state.id != null && pkg.groups.has(state.id) ? state.id : null);
}

function renderHome(error) {
  useLanguage(false);
  document.title = 'JutsuNexus Viewer';
  setChrome({ back: false, other: false });
  $crumbs.hidden = true;
  const drop = h('div', { class: 'dropzone', id: 'dropzone' },
    h('button', { class: 'btn', type: 'button', onclick: () => $fileInput.click() },
      icon('zip', 20), 'Open a package'),
    h('p', {}, 'Pick the .zip someone sent you. You can also drop it here.'));
  fill($main, 
    h('section', { class: 'hero' },
      h('img', { src: 'logo.png', alt: 'JutsuNexus', width: 600, height: 307 }),
      h('p', {}, 'Look through martial-arts techniques shared from the JutsuNexus app: groups, steps, notes, links, photos and videos.')),
    error ? h('div', { class: 'card error-box' }, h('p', {}, error)) : null,
    linkForm(),
    drop,
    h('div', { class: 'card' },
      h('h2', {}, 'Nothing leaves your device'),
      h('p', {}, 'The package is opened by this page inside your browser. It is never uploaded — this site has no server that could receive it.')),
    h('div', { class: 'card' },
      h('h2', {}, 'On an iPhone'),
      h('ol', {},
        h('li', {}, 'Got a link? Paste it above.'),
        h('li', {}, 'Got a .zip in WhatsApp or Mail? Open it and tap Share → Save to Files.'),
        h('li', {}, 'Come back here, tap “Open a package” and pick it in Files.'),
        h('li', {}, 'Don’t tap the .zip inside the Files app first — iOS unzips it into a folder, and a folder can’t be opened here.')),
      h('p', { class: 'small' }, 'Big packages can be too much for a phone browser. Ask for a single technique or group rather than a whole library.')),
    h('div', { class: 'card' },
      h('h2', {}, 'Have the app?'),
      h('p', {}, 'On Android, open the .zip with JutsuNexus instead to keep it in your own library.')),
    tipLine());
  wireDrop(drop);
}

function linkForm() {
  const input = h('input', {
    type: 'url', id: 'link-input', class: 'link-input', inputmode: 'url', autocomplete: 'off',
    placeholder: 'https://… link to a .zip', 'aria-label': 'Package link',
  });
  const submit = (e) => {
    e.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    const token = /(t1\.[A-Za-z0-9_-]+)/.exec(value);
    if (token) { location.hash = token[1]; return; }
    const driveId = driveIdFrom(value);
    if (driveId) { openDrive(driveId, false); return; }
    loadPackage(urlSource(value), sourceName(resolveDownloadUrl(value) || value));
  };
  return h('form', { class: 'card link-form', onsubmit: submit },
    h('h2', {}, 'Got a link?'),
    h('p', {}, 'Paste a link to a package on Google Drive, GitHub, Dropbox or another open web address. Only the parts you look at are downloaded.'),
    h('div', { class: 'link-row' }, input, h('button', { class: 'btn', type: 'submit' }, 'Open')));
}

function wireDrop(zone) {
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  ['dragenter', 'dragover'].forEach((t) => zone.addEventListener(t, (e) => { stop(e); zone.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((t) => zone.addEventListener(t, (e) => { stop(e); zone.classList.remove('drag'); }));
  zone.addEventListener('drop', (e) => {
    const file = e.dataTransfer && e.dataTransfer.files[0];
    if (file) loadPackage(fileSource(file), file.name);
  });
}

function crumbsFor(groupId, leaf) {
  const chain = [];
  let id = groupId;
  let guard = 0;
  while (id != null && guard++ < 64) {
    const g = pkg.groups.get(id);
    if (!g) break;
    chain.unshift(g);
    id = pkg.parentOf(g);
  }
  // A syllabus that is one folder starts at that folder, so nothing is shown above it.
  const parts = pkg.source.driveId && pkg.start.id != null
    ? []
    : [h('button', { type: 'button', onclick: () => go({ view: 'group', id: null }) }, tr('Package'))];
  chain.forEach((g, i) => {
    if (parts.length) parts.push(h('span', { 'aria-hidden': 'true' }, '›'));
    const isLast = i === chain.length - 1 && !leaf;
    parts.push(isLast
      ? h('span', { class: 'current', dir: 'auto' }, g.name)
      : h('button', { type: 'button', dir: 'auto', onclick: () => go({ view: 'group', id: g.id }) }, g.name));
  });
  if (leaf) {
    if (parts.length) parts.push(h('span', { 'aria-hidden': 'true' }, '›'));
    parts.push(h('span', { class: 'current', dir: 'auto' }, leaf));
  }
  $crumbs.replaceChildren(...parts);
  $crumbs.hidden = parts.length < 2;
}

function go(state) {
  history.pushState(state, '', pageAddress());
  render(state);
}

function countTechniques(groupId) {
  let n = (pkg.childTechniques.get(groupId) || []).length;
  for (const g of pkg.childGroups.get(groupId) || []) n += countTechniques(g.id);
  return n;
}

function thumbFor(coverEntry, kind) {
  const box = h('span', { class: `thumb ${kind}` }, icon(kind === 'group' ? 'folder' : 'technique', 28));
  if (coverEntry) {
    whenSeen(box, () => urlFor(coverEntry, guessMime(coverEntry)).then((url) => {
      if (url) box.replaceChildren(h('img', { src: url, alt: '', loading: 'lazy' }));
    }).catch(() => {}));
  }
  return box;
}

/** Runs `load` now for a local file; for a linked one, when the element comes near the screen. */
function whenSeen(el, load) {
  if (!pkg.source.remote || !('IntersectionObserver' in window)) { load(); return; }
  const observer = new IntersectionObserver((seen) => {
    if (!seen.some((x) => x.isIntersecting)) return;
    observer.disconnect();
    load();
  }, { rootMargin: '200px' });
  observer.observe(el);
}

function groupRow(g) {
  const sub = (pkg.childGroups.get(g.id) || []).length;
  return h('button', { class: 'item', type: 'button', onclick: () => go({ view: 'group', id: g.id }) },
    thumbFor(g.coverEntry, 'group'),
    h('span', { class: 'item-body' },
      h('span', { class: 'item-title', dir: 'auto' }, g.name),
      h('span', { class: 'item-meta' }, `${countOf(sub, 'group')} • ${countOf(countTechniques(g.id), 'technique')}`)));
}

function techniqueRow(t) {
  const count = (pkg.mediaByTechnique.get(t.id) || []).length;
  return h('button', { class: 'item', type: 'button', onclick: () => go({ view: 'technique', id: t.id }) },
    thumbFor(t.coverEntry, 'technique'),
    h('span', { class: 'item-body' },
      h('span', { class: 'item-title', dir: 'auto' }, t.name),
      h('span', { class: 'item-meta' },
        [tr('Technique'), count > 0 ? countOf(count, 'media') : null, t.position || null].filter(Boolean).join(' • ')),
      difficultyBar(t.difficulty)));
}

function matchingTechniques(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return [...pkg.techniques.values()]
    .filter((t) => {
      const text = [t.name, t.position, t.description, ...(t.tags || [])].filter(Boolean).join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

function renderGroup(groupId) {
  const atStart = pkg.start.view === 'group' && pkg.start.id === groupId;
  const syllabus = !!pkg.source.driveId;
  setChrome({ back: groupId != null && !(syllabus && atStart), other: !syllabus });
  crumbsFor(groupId);
  const group = groupId != null ? pkg.groups.get(groupId) : null;
  const groups = pkg.childGroups.get(groupId) || [];
  const techniques = pkg.childTechniques.get(groupId) || [];
  const m = pkg.manifest;
  const packageName = pkg.name.replace(/\.zip$/i, '').replace(/_/g, ' ');
  if (syllabus) document.title = `${group ? group.name : packageName} · JutsuNexus`;

  const date = m.exportedAt ? new Date(m.exportedAt).toLocaleDateString(ui === 'he' ? 'he' : undefined) : null;
  const summary = h('p', { class: 'pkg-summary' }, [
    // The syllabus's own folder isn't one of the groups inside it.
    countOf(Math.max(0, pkg.groups.size - (group ? 1 : 0)), 'group'),
    countOf(pkg.techniques.size, 'technique'),
    countOf(m.mediaCount ?? 0, 'media'),
    date ? tr(syllabus ? 'updated {date}' : 'exported {date}', { date }) : null,
    m.includesMedia === false ? tr('without media') : null,
  ].filter(Boolean).join(' • '));

  const cover = group && atStart && group.coverEntry ? h('img', { class: 'cover', alt: '' }) : null;
  if (cover) {
    urlFor(group.coverEntry, guessMime(group.coverEntry))
      .then((u) => { if (u) cover.src = u; else cover.remove(); }).catch(() => cover.remove());
  }
  const header = h('div', { class: 'tech-head' },
    h('h1', { dir: 'auto' }, group ? group.name : packageName),
    !group || (syllabus && atStart) ? summary : null,
    group && group.description ? h('p', { class: 'muted pre', dir: 'auto' }, group.description) : null,
    group ? tagChips(group.tags) : null,
    syllabus && atStart ? syllabusActions() : null);

  const results = h('div', {});
  const show = (query) => {
    if (query.trim()) {
      const found = matchingTechniques(query);
      fill(results, found.length
        ? h('div', { class: 'list' }, found.map(techniqueRow))
        : h('p', { class: 'empty' }, tr('No techniques found.')));
      return;
    }
    fill(results, groups.length === 0 && techniques.length === 0
      ? h('p', { class: 'empty' }, tr('Nothing in here.'))
      : h('div', { class: 'list' }, groups.map(groupRow), techniques.map(techniqueRow)));
  };
  // Searches the whole package, so only on its first page. What was typed survives going back.
  const search = atStart && pkg.techniques.size > 5
    ? h('input', {
        type: 'search', class: 'link-input search', autocomplete: 'off', value: pkg.query || null,
        placeholder: tr('Search techniques'), 'aria-label': tr('Search techniques'),
        oninput: (e) => { pkg.query = e.target.value; show(pkg.query); },
      })
    : null;
  show(search ? pkg.query || '' : '');
  fill($main, cover, header, search, results, syllabus && atStart ? keepCard() : null, syllabus && atStart ? tipLine() : null);
}

// --- syllabus page (#d1.…) ----------------------------------------------------------------------

const IS_ANDROID = /Android/i.test(navigator.userAgent);

/** The syllabus's one permanent link, whatever page of it is open. */
function syllabusLink(fileId) {
  return `${VIEWER_URL}#d1.${fileId}`;
}

function openInApp(fileId) {
  return `jutsunexus://open?url=${encodeURIComponent(syllabusLink(fileId))}`;
}

async function copyLink(button, link) {
  try {
    await navigator.clipboard.writeText(link);
    button.textContent = tr('Link copied');
  } catch {
    window.prompt('', link);
  }
}

function syllabusActions() {
  const link = syllabusLink(pkg.source.driveId);
  const share = h('button', {
    class: 'btn tonal', type: 'button',
    onclick: () => {
      if (navigator.share) navigator.share({ title: document.title, url: link }).catch(() => {});
      else copyLink(share, link);
    },
  }, tr('Share'));
  return h('div', { class: 'actions' },
    IS_ANDROID ? h('a', { class: 'btn', href: openInApp(pkg.source.driveId) }, tr('Follow in JutsuNexus')) : null,
    share);
}

function keepCard() {
  const link = syllabusLink(pkg.source.driveId);
  if (IS_ANDROID) {
    return h('div', { class: 'card add-box' },
      h('h2', {}, tr('Keep this syllabus')),
      h('p', {}, tr('Follow it in the JutsuNexus app to have it offline, get its updates and log your practice.')),
      h('p', {}, tr('Don’t have the app?'), ' ', h('a', { href: PLAY_URL }, tr('Get JutsuNexus'))));
  }
  const copy = h('button', { class: 'btn tonal block', type: 'button', onclick: () => copyLink(copy, link) }, tr('Copy link'));
  return h('div', { class: 'card add-box' },
    h('h2', {}, tr('Keep this syllabus')),
    h('p', {}, tr('The app is for Android. On an iPhone or a computer, copy this link and paste it under Import in the web app.')),
    h('div', { class: 'row', style: 'margin-top:12px' }, copy,
      h('a', { class: 'btn tonal block', href: WEB_APP_URL, target: '_blank', rel: 'noopener' }, tr('Open the web app'))));
}

/** The guide website's PayPal line, on the home page and a syllabus's first page. */
function tipLine() {
  return h('p', { class: 'tip' },
    h('a', { href: TIP_URL, target: '_blank', rel: 'noopener noreferrer' }, tr('Support JutsuNexus: leave a tip with PayPal')));
}

/** A syllabus link that can't be shown: the app and the download still work, so offer both. */
function renderDriveError(fileId, message) {
  useLanguage(true);
  setChrome({ back: false, other: false });
  $crumbs.hidden = true;
  document.title = 'JutsuNexus';
  fill($main,
    h('div', { class: 'card error-box' },
      h('h2', {}, tr('This syllabus couldn’t be opened')),
      h('p', {}, message),
      h('p', {}, tr('You can still open it in the app, or download the .zip from Google Drive and open it here.')),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => openDrive(fileId, true) }, tr('Try again')),
        IS_ANDROID ? h('a', { class: 'btn tonal', href: openInApp(fileId) }, tr('Follow in JutsuNexus')) : null,
        h('a', { class: 'btn tonal', href: `https://drive.google.com/file/d/${fileId}/view`, target: '_blank', rel: 'noopener' }, tr('Open in Google Drive')),
        h('button', { class: 'btn tonal', type: 'button', onclick: () => $fileInput.click() }, tr('Open a package')))));
}

const DIFFICULTY = { BEGINNER: 1, INTERMEDIATE: 2, ADVANCED: 3, EXPERT: 4 };
const DIFFICULTY_LABEL = { BEGINNER: 'Beginner', INTERMEDIATE: 'Intermediate', ADVANCED: 'Advanced', EXPERT: 'Expert' };
const CLASSIFICATION = { OFFENSE: 'Offense', DEFENSE: 'Defense', COUNTER: 'Counter', TRANSITION: 'Transition' };

function difficultyBar(d, withLabel) {
  const level = DIFFICULTY[d];
  if (!level) return null;
  return h('span', { class: 'difficulty', title: tr(DIFFICULTY_LABEL[d]) },
    [1, 2, 3, 4].map((i) => h('i', { class: i <= level ? 'on' : '' })),
    withLabel ? h('span', { style: 'margin-inline-start:6px' }, tr(DIFFICULTY_LABEL[d])) : null);
}

function tagChips(tags) {
  if (!tags || tags.length === 0) return null;
  return h('div', { class: 'chips' }, tags.map((t) => h('span', { class: 'chip', dir: 'auto' }, t)));
}

function formatDuration(ms) {
  if (!ms || ms <= 0) return null;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function safeHref(url) {
  const u = String(url || '').trim();
  if (/^https?:\/\//i.test(u)) return u;
  if (/^[\w-]+(\.[\w-]+)+/.test(u)) return `https://${u}`;
  return null;
}

function isYouTube(url) {
  return /(^|\/\/)(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(url || '');
}

function linkTitle(l) {
  if (l.title && l.title.trim()) return l.title;
  try { return new URL(safeHref(l.url)).hostname.replace(/^www\./, ''); } catch { return l.url; }
}

/** The text part of a technique, shared by package techniques and technique links. */
function techniqueSections(t) {
  const out = [];
  if (t.description) out.push(section(tr('Description'), h('p', { dir: 'auto' }, t.description)));
  if (t.steps && t.steps.length) {
    out.push(section(tr('Execution steps'),
      h('ol', { class: 'steps' }, t.steps.map((s, i) => h('li', {}, h('span', { class: 'n' }, i + 1), h('span', { dir: 'auto' }, s))))));
  }
  if (t.notes) out.push(section(tr('Notes'), h('p', { dir: 'auto' }, t.notes)));
  if (t.links && t.links.length) {
    out.push(section(tr('Links'), h('div', { class: 'links' }, t.links.map((l) => {
      const href = safeHref(l.url);
      const yt = isYouTube(l.url);
      return h(href ? 'a' : 'div', { class: `link${yt ? ' yt' : ''}`, href, target: '_blank', rel: 'noopener noreferrer' },
        icon(yt ? 'youtube' : 'link', 22),
        h('div', {}, h('b', {}, linkTitle(l)), h('small', {}, l.url)));
    }))));
  }
  return out;
}

function section(title, body) {
  return h('section', { class: 'section' }, h('h2', {}, title), body);
}

function techniqueHead(t) {
  const meta = [
    CLASSIFICATION[t.classification] ? tr(CLASSIFICATION[t.classification]) : null,
    t.position || null,
  ].filter(Boolean);
  return h('div', { class: 'tech-head' },
    h('h1', { dir: 'auto' }, t.name),
    h('div', { class: 'meta-row' }, meta.map((m) => h('span', {}, m)), difficultyBar(t.difficulty, true)),
    tagChips(t.tags));
}

function renderTechnique(t) {
  const syllabus = !!pkg.source.driveId;
  const atStart = pkg.start.view === 'technique';
  setChrome({ back: !(syllabus && atStart), other: !syllabus });
  crumbsFor(pkg.groupOf(t), t.name);
  if (syllabus) document.title = `${t.name} · JutsuNexus`;
  const media = pkg.mediaByTechnique.get(t.id) || [];

  const cover = t.coverEntry ? h('img', { class: 'cover', alt: '' }) : null;
  if (cover) urlFor(t.coverEntry, guessMime(t.coverEntry)).then((u) => { if (u) cover.src = u; else cover.remove(); }).catch(() => cover.remove());

  const parts = [cover, techniqueHead(t)];
  if (media.length > 0) {
    parts.push(section(tr('Media ({n})', { n: media.length }), h('div', { class: 'media-grid' },
      media.map((m, i) => mediaTile(m, () => openLightbox(media, i))))));
  } else if (pkg.manifest.includesMedia === false) {
    parts.push(h('p', { class: 'muted small section' }, tr('This package was shared without media.')));
  }
  parts.push(...techniqueSections(t));
  if (syllabus && atStart) parts.push(syllabusActions(), keepCard(), tipLine());
  fill($main, ...parts);
}

function mediaTile(m, onOpen) {
  const tile = h('button', { class: 'tile', type: 'button', 'aria-label': m.fileName, onclick: onOpen });
  const type = m.mimeType || guessMime(m.fileName);
  if (!pkg.entries.has(m.zipEntry)) {
    tile.append(h('span', { class: 'doc' }, tr('Missing from package')));
    tile.disabled = true;
    return tile;
  }
  if (m.type === 'IMAGE') {
    whenSeen(tile, () => urlFor(m.zipEntry, type)
      .then((u) => u && tile.prepend(h('img', { src: u, alt: '', loading: 'lazy' }))).catch(() => {}));
  } else if (m.type === 'VIDEO') {
    if (pkg.source.remote && !objectUrls.has(m.zipEntry)) {
      // A frame would mean downloading the whole clip, so a linked one loads only when opened.
      tile.append(h('span', { class: 'play-face' }, icon('play', 36)));
    } else {
      // "#t=0.1" makes Safari paint a first frame instead of a black box.
      urlFor(m.zipEntry, type).then((u) => u && tile.prepend(
        h('video', { src: `${u}#t=0.1`, muted: true, playsinline: true, preload: 'metadata' }))).catch(() => {});
    }
    tile.append(h('span', { class: 'badge' }, icon('play', 12), formatDuration(m.durationMs) || tr('Video')));
  } else {
    tile.append(h('span', { class: 'doc' }, icon('doc', 28), h('br'), m.fileName));
  }
  return tile;
}

// --- video markers (same data as the app: media `markers: [{ id, timeMs, note }]`) ------------

/** Drops anything malformed and sorts by time, as the app does. */
function cleanMarkers(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((x) => x && typeof x.timeMs === 'number' && Number.isFinite(x.timeMs) && x.timeMs >= 0)
    .map((x, i) => ({ id: typeof x.id === 'string' && x.id ? x.id : `m${i}`, timeMs: Math.round(x.timeMs), note: typeof x.note === 'string' ? x.note.trim() : '' }))
    .sort((a, b) => a.timeMs - b.timeMs);
}

/** Milliseconds -> "m:ss". */
function formatClock(ms) {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// --- lightbox --------------------------------------------------------------------------------

const $lightbox = document.getElementById('lightbox');
const $stage = document.getElementById('lightbox-stage');
const $caption = document.getElementById('lightbox-caption');
let lightboxItems = [];
let lightboxIndex = 0;

/** Counts what the lightbox was asked to show, so a slow download can't replace a later choice. */
let lightboxTurn = 0;

async function showLightboxItem() {
  const turn = ++lightboxTurn;
  const m = lightboxItems[lightboxIndex];
  const type = m.mimeType || guessMime(m.fileName);
  $caption.textContent = `${lightboxIndex + 1}/${lightboxItems.length} · ${m.fileName}`;
  document.getElementById('lightbox-prev').hidden = lightboxItems.length < 2;
  document.getElementById('lightbox-next').hidden = lightboxItems.length < 2;
  const status = h('p', { class: 'muted' }, tr('Loading…'));
  $stage.replaceChildren(status);
  let url;
  try {
    url = await urlFor(m.zipEntry, type, (part) => {
      status.textContent = tr('Loading… {n}%', { n: Math.min(100, Math.round(part * 100)) });
    });
  } catch (err) {
    if (turn !== lightboxTurn) return;
    $stage.replaceChildren(h('div', { class: 'lb-error' },
      h('p', {}, err.message || String(err)),
      h('button', { class: 'btn', type: 'button', onclick: showLightboxItem }, tr('Try again')),
      h('button', { class: 'btn tonal', type: 'button', onclick: () => location.reload() }, tr('Reload'))));
    return;
  }
  if (turn !== lightboxTurn) return;
  if (!url) { $stage.replaceChildren(h('p', { class: 'muted' }, tr('Missing from package'))); return; }
  if (m.type === 'VIDEO') {
    const video = h('video', { src: url, controls: true, playsinline: true, autoplay: true });
    video.addEventListener('error', async () => {
      const retry = await wholeCopyUrl(m.zipEntry).catch(() => null);
      if (retry && video.isConnected) video.src = retry;
    });
    const markers = cleanMarkers(m.markers);
    if (!markers.length) { $stage.replaceChildren(video); return; }
    // Markers the sender pinned on this clip: chips to jump to each moment, and the note shown
    // over the picture for a few seconds as the clip passes it (as in the app).
    const note = h('div', { class: 'lb-note', hidden: true });
    const chips = h('div', { class: 'lb-markers' }, ...markers.map((mk) => h('button', {
      class: 'lb-mchip', type: 'button', title: mk.note,
      onclick: () => { video.currentTime = mk.timeMs / 1000; },
    }, h('b', {}, formatClock(mk.timeMs)), mk.note ? h('span', { dir: 'auto' }, mk.note.length > 32 ? `${mk.note.slice(0, 31)}…` : mk.note) : null)));
    video.addEventListener('timeupdate', () => {
      const now = video.currentTime * 1000;
      const windowMs = Math.max(800, 3000 * (video.playbackRate || 1));
      let found = null;
      for (const mk of markers) { if (mk.timeMs <= now + 50) found = mk; else break; }
      const show = !!(found && found.note && now - found.timeMs <= windowMs);
      if (show && note.dataset.id !== found.id) {
        fill(note, icon('bookmark', 16), h('span', { dir: 'auto' }, found.note));
        note.dataset.id = found.id;
      }
      if (!show) note.dataset.id = '';
      note.hidden = !show;
    });
    $stage.replaceChildren(h('div', { class: 'lb-videowrap' }, h('div', { class: 'lb-videobox' }, video, note), chips));
  } else if (m.type === 'IMAGE') {
    $stage.replaceChildren(h('img', { src: url, alt: m.fileName }));
  } else {
    $stage.replaceChildren(h('a', { class: 'btn', href: url, download: m.fileName }, tr('Download {name}', { name: m.fileName })));
  }
}

function openLightbox(items, index) {
  lightboxItems = items;
  lightboxIndex = index;
  $lightbox.hidden = false;
  document.body.style.overflow = 'hidden';
  showLightboxItem();
}

function closeLightbox() {
  lightboxTurn++;
  $lightbox.hidden = true;
  $stage.replaceChildren();
  document.body.style.overflow = '';
}

document.getElementById('lightbox-close').addEventListener('click', closeLightbox);
document.getElementById('lightbox-prev').addEventListener('click', () => {
  lightboxIndex = (lightboxIndex - 1 + lightboxItems.length) % lightboxItems.length;
  showLightboxItem();
});
document.getElementById('lightbox-next').addEventListener('click', () => {
  lightboxIndex = (lightboxIndex + 1) % lightboxItems.length;
  showLightboxItem();
});
document.addEventListener('keydown', (e) => {
  if ($lightbox.hidden) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') document.getElementById('lightbox-prev').click();
  if (e.key === 'ArrowRight') document.getElementById('lightbox-next').click();
});

// --- technique links (#t1.…) -------------------------------------------------------------------

function fromBase64Url(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeTechniqueToken(token) {
  if (!token.startsWith('t1.')) throw new Error('This technique link was made by a newer version of JutsuNexus.');
  let p;
  try {
    p = JSON.parse(pako.inflateRaw(fromBase64Url(token.slice(3)), { to: 'string' }));
  } catch {
    throw new Error('This technique link is damaged — it may have been cut off when it was copied.');
  }
  if (!p || typeof p.n !== 'string') throw new Error('This technique link has no technique in it.');
  return {
    name: p.n,
    description: p.d || '',
    steps: Array.isArray(p.s) ? p.s : [],
    difficulty: p.df || 'UNSPECIFIED',
    position: p.p || '',
    classification: p.c || 'UNSPECIFIED',
    tags: Array.isArray(p.tg) ? p.tg : [],
    notes: p.no || '',
    links: Array.isArray(p.l) ? p.l.map(([title, url]) => ({ title, url })) : [],
  };
}

// --- direct-send links (#s1.…) -------------------------------------------------------------------

/**
 * A link sent from the app's "Send by link". Messaging apps only make web addresses tappable, so
 * this page is the step between WhatsApp and the app. The download itself happens in the app,
 * straight from the sender's phone; the code stays in the fragment, which browsers never send.
 */
function renderDirectLink(code) {
  useLanguage(false);
  setChrome({ back: false, other: false });
  $crumbs.hidden = true;
  document.title = 'Techniques for you · JutsuNexus';
  const isAndroid = /Android/i.test(navigator.userAgent);
  fill($main,
    h('div', { class: 'card add-box' },
      h('h2', {}, 'Someone is sending you techniques'),
      h('p', {}, isAndroid
        ? 'Open this in JutsuNexus 1.3 or newer to download it straight from the sender’s phone. Their phone has to be online with the send still running.'
        : 'This comes straight from the sender’s phone into the JutsuNexus app, which is Android only. Open this link on an Android phone.'),
      isAndroid ? h('div', { class: 'row', style: 'margin-top:12px' },
        h('a', { class: 'btn block', href: `jutsunexus://receive?c=${code}` }, 'Open in JutsuNexus')) : null),
    h('p', { class: 'section' },
      'Don’t have the app, or nothing happens? ',
      h('a', { href: 'https://ehudsuryano.github.io/jutsunexus-app/' }, 'Get the latest JutsuNexus'), '.'));
}

function renderLink(token) {
  useLanguage(false);
  setChrome({ back: false, other: false });
  $crumbs.hidden = true;
  let t;
  try {
    t = decodeTechniqueToken(token);
  } catch (err) {
    fill($main, h('div', { class: 'card error-box' }, h('p', {}, err.message)));
    return;
  }
  document.title = `${t.name} · JutsuNexus`;
  const isAndroid = /Android/i.test(navigator.userAgent);
  const copyBtn = h('button', {
    class: 'btn tonal block', type: 'button',
    onclick: async () => {
      try { await navigator.clipboard.writeText(location.href); copyBtn.textContent = 'Link copied'; }
      catch { copyBtn.textContent = 'Copy the address bar instead'; }
    },
  }, 'Copy link');
  fill($main, 
    techniqueHead(t),
    ...techniqueSections(t),
    h('div', { class: 'card add-box' },
      h('h2', {}, 'Keep this technique'),
      h('p', {}, isAndroid
        ? 'With JutsuNexus installed, “Add to JutsuNexus” opens it in the app so you can save it to your library.'
        : 'JutsuNexus is an Android app. On this device you can keep the link and open it here any time.'),
      h('div', { class: 'row', style: 'margin-top:12px' },
        isAndroid ? h('a', { class: 'btn block', href: `jutsunexus://technique?d=${token}` }, 'Add to JutsuNexus') : null,
        copyBtn)),
    h('p', { class: 'muted small section' },
      'Shared from JutsuNexus as text only — photos and videos travel in a package. ',
      'The technique is inside the link itself; this page never sends it anywhere.'),
    h('p', { class: 'section' }, h('a', { href: location.pathname }, 'Open a package instead')));
}

// --- boot ---------------------------------------------------------------------------------------

$fileInput.addEventListener('change', () => {
  const file = $fileInput.files && $fileInput.files[0];
  $fileInput.value = '';
  if (file) loadPackage(fileSource(file), file.name);
});
$openOther.addEventListener('click', () => $fileInput.click());
$back.addEventListener('click', () => history.back());
document.getElementById('home-link').addEventListener('click', (e) => {
  e.preventDefault();
  history.pushState({ view: 'home' }, '', location.pathname);
  loadCount++; // drops a package still opening
  loadingDriveId = null;
  pkg = null;
  releaseUrls();
  renderHome();
});
window.addEventListener('popstate', (e) => {
  if (!$lightbox.hidden) closeLightbox();
  if (location.hash.startsWith('#d1.')) { boot(); return; }
  render(e.state);
});
window.addEventListener('hashchange', boot);

function boot() {
  const drive = /^#?d1\.([A-Za-z0-9_-]{10,})$/.exec(location.hash);
  if (drive) {
    if (pkg && pkg.source.driveId === drive[1]) {
      render(history.state || pkg.start);
    } else if (loadingDriveId !== drive[1]) {
      pkg = null;
      openDrive(drive[1], true);
    }
    return;
  }
  const direct = /^#?s1\.([0-9a-f]{64})$/.exec(location.hash);
  if (direct) {
    renderDirectLink(direct[1]);
    return;
  }
  const token = /^#?(t1\.[A-Za-z0-9_-]+)/.exec(location.hash);
  if (token) {
    history.replaceState({ view: 'link', token: token[1] }, '', location.href);
    renderLink(token[1]);
  } else {
    document.title = 'JutsuNexus Viewer';
    const open = new URLSearchParams(location.search).get('open');
    if (open && !pkg && driveIdFrom(open)) {
      openDrive(driveIdFrom(open), true);
    } else if (open && !pkg) {
      loadPackage(urlSource(open), sourceName(resolveDownloadUrl(open) || open));
    } else {
      render(pkg ? history.state : null);
    }
  }
}

boot();
