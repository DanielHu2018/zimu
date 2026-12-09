// WebVTT + TTML parsing and cue lookup. Pure functions, no DOM, so they run in node tests too.
// A cue is { start, end, text } with times in seconds.

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '',
};
const BIDI = /[‎‏‪-‮⁦-⁩؜]/g;

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return all;
      return String.fromCodePoint(code);
    }
    const v = NAMED_ENTITIES[body.toLowerCase()];
    return v === undefined ? all : v;
  });
}

function cleanText(raw) {
  return decodeEntities(raw.replace(/<[^>]*>/g, ''))
    .replace(BIDI, '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/** "01:02:03.456", "02:03.456" or "02:03,456" -> seconds. */
export function parseVttTime(s) {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/.exec(s.trim());
  if (!m) return NaN;
  const [, h, mm, ss, frac] = m;
  return (Number(h || 0) * 3600) + Number(mm) * 60 + Number(ss) + Number(frac.padEnd(3, '0')) / 1000;
}

const VTT_TIMING = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s+-->\s+((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;

export function parseVTT(text) {
  const cues = [];
  const blocks = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const first = lines[0].trim();
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(first)) continue;
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const m = VTT_TIMING.exec(lines[ti]);
    if (!m) continue;
    const start = parseVttTime(m[1]);
    const end = parseVttTime(m[2]);
    const body = cleanText(lines.slice(ti + 1).join('\n'));
    if (!body || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    cues.push({ start, end, text: body });
  }
  return mergeCues(cues);
}

/** TTML time: "123t" (ticks), "1.5s", "500ms", "2m", "1h", "00:01:02.500", "00:01:02:12" (frames). */
export function parseTtmlTime(s, tickRate = 10_000_000, frameRate = 30) {
  if (s == null) return NaN;
  const v = String(s).trim();
  let m = /^(\d+(?:\.\d+)?)(t|ms|s|m|h|f)$/.exec(v);
  if (m) {
    const n = Number(m[1]);
    switch (m[2]) {
      case 't': return n / tickRate;
      case 'ms': return n / 1000;
      case 's': return n;
      case 'm': return n * 60;
      case 'h': return n * 3600;
      case 'f': return n / frameRate;
    }
  }
  m = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/.exec(v);
  if (m) {
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? Number(m[4]) / frameRate : 0);
  }
  return NaN;
}

function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)(?:[\\w-]+:)?${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? (m[2] ?? m[3]) : undefined;
}

export function parseTTML(xml) {
  const src = xml.replace(/^﻿/, '');
  const tickRate = Number(/ttp:tickRate\s*=\s*["'](\d+)["']/.exec(src)?.[1]) || 10_000_000;
  const frameRate = Number(/ttp:frameRate\s*=\s*["'](\d+)["']/.exec(src)?.[1]) || 30;
  const cues = [];
  const P = /<((?:[\w-]+:)?p)\b([^>]*)>([\s\S]*?)<\/\1\s*>/g;
  let m;
  while ((m = P.exec(src))) {
    const attrs = m[2];
    const start = parseTtmlTime(attr(attrs, 'begin'), tickRate, frameRate);
    let end = parseTtmlTime(attr(attrs, 'end'), tickRate, frameRate);
    if (!Number.isFinite(end)) {
      const dur = parseTtmlTime(attr(attrs, 'dur'), tickRate, frameRate);
      end = start + dur;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const body = cleanText(m[3].replace(/<(?:[\w-]+:)?br\b[^>]*\/?>/g, '\n').replace(/\r?\n(?=\s*<)/g, ''));
    if (!body) continue;
    cues.push({ start, end, text: body });
  }
  return mergeCues(cues);
}

/** Merge cues that share start and end (joined with a newline), then sort by start. */
export function mergeCues(cues) {
  const byKey = new Map();
  for (const c of cues) {
    const key = `${c.start.toFixed(3)}|${c.end.toFixed(3)}`;
    const prev = byKey.get(key);
    if (prev) {
      if (!prev.text.split('\n').includes(c.text)) prev.text += '\n' + c.text;
    } else {
      byKey.set(key, { start: c.start, end: c.end, text: c.text });
    }
  }
  return [...byKey.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Detect the format and parse. Returns [] for anything unrecognised. */
export function parseSubtitles(text) {
  if (!text) return [];
  const head = text.slice(0, 2000);
  if (/^﻿?WEBVTT/.test(head) || (head.includes('-->') && !head.includes('<tt'))) return parseVTT(text);
  if (/<(?:[\w-]+:)?tt\b/.test(head) || text.includes('<p ')) return parseTTML(text);
  return [];
}

/** Index of the last cue with start <= t, or -1. Keeps the last line during gaps. */
export function cueIndexAt(cues, t) {
  let lo = 0;
  let hi = cues.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
  }
  return ans;
}

/** Text of every cue overlapping [start, end), joined with spaces. Used for the English line. */
export function overlappingText(cues, start, end) {
  const out = [];
  const EPS = 0.05;
  for (const c of cues) {
    if (c.start >= end - EPS) break;
    if (c.end > start + EPS) out.push(c.text.replace(/\n/g, ' '));
  }
  return out.join(' ');
}

/** 725.3 -> "12:05"; 3725 -> "1:02:05". */
export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
