// YouTube and SoundCloud support through yt-dlp: downloading to disk, and resolving stream URLs.
//
// Neither tool is bundled with the installer; each is fetched the first time it's needed, checked
// against a SHA-256 hash, and kept in userData/bin:
// - yt-dlp, on first YouTube use, from its official release (hash from the release's SHA2-256SUMS).
//   Keeping it in userData lets `yt-dlp -U` update it in place.
// - FFmpeg, only for "Download as MP3", from a pinned ffmpeg-static build (hashes pinned below).
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { proxyUrl } = require('./stream-proxy');

const binPath = name => path.join(app.getPath('userData'), 'bin', name);

const YTDLP_RELEASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
const FFMPEG = {
  url: 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64.gz',
  gzSha256: '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77',
  exeSha256: '04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00',
};

// onSetupProgress(tool, fraction) drives the "Setting up…" toast in the control window.
let onSetupProgress = () => {};
function setSetupListener(fn) { onSetupProgress = fn; }

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

async function fetchWithProgress(url, tool) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${tool} download failed (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const chunks = [];
  let received = 0, lastPct = -1;
  for await (const chunk of res.body) {
    chunks.push(chunk);
    received += chunk.length;
    const pct = total ? Math.floor((received / total) * 100) : 0;
    if (pct !== lastPct && pct < 100) { lastPct = pct; onSetupProgress(tool, pct / 100); }
  }
  return Buffer.concat(chunks);
}

function install(name, data) {
  const target = binPath(name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target + '.part', data);
  fs.renameSync(target + '.part', target);
  return target;
}

const installing = new Map(); // tool -> pending install
function ensureTool(tool, name, installer) {
  if (fs.existsSync(binPath(name))) return Promise.resolve(binPath(name));
  if (!installing.has(tool)) {
    installing.set(tool, (async () => {
      onSetupProgress(tool, 0);
      const target = await installer();
      onSetupProgress(tool, 1);
      return target;
    })().finally(() => installing.delete(tool)));
  }
  return installing.get(tool);
}

const ensureYtdlp = () => ensureTool('ytdlp', 'yt-dlp.exe', async () => {
  const sums = await fetch(YTDLP_RELEASE + 'SHA2-256SUMS').then(r => (r.ok ? r.text() : ''));
  const expected = sums.split('\n').map(l => l.trim().split(/\s+/)).find(([, name]) => name === 'yt-dlp.exe')?.[0];
  if (!expected) throw new Error("Couldn't reach GitHub to set up YouTube support");
  const exe = await fetchWithProgress(YTDLP_RELEASE + 'yt-dlp.exe', 'ytdlp');
  if (sha256(exe) !== expected.toLowerCase()) throw new Error('yt-dlp failed its checksum check');
  return install('yt-dlp.exe', exe);
});

const ensureFfmpeg = () => ensureTool('ffmpeg', 'ffmpeg.exe', async () => {
  const gz = await fetchWithProgress(FFMPEG.url, 'ffmpeg');
  if (sha256(gz) !== FFMPEG.gzSha256) throw new Error('FFmpeg failed its checksum check');
  const exe = zlib.gunzipSync(gz);
  if (sha256(exe) !== FFMPEG.exeSha256) throw new Error('FFmpeg failed its checksum check');
  return install('ffmpeg.exe', exe);
});

// YouTube needs a JavaScript runtime to solve its player challenges; Electron itself can act as Node.
const baseArgs = () => [
  '--ignore-config', '--no-playlist', '--encoding', 'utf-8',
  '--js-runtimes', 'node:' + process.execPath,
  '-S', 'res:1080,vcodec:h264,ext:mp4:m4a',
];
const env = () => ({ ...process.env, ELECTRON_RUN_AS_NODE: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' });
const runYtdlp = async args => spawn(await ensureYtdlp(), args, { windowsHide: true, env: env() });

function lastError(stderr, code) {
  const lines = stderr.split(/\r?\n/);
  const msg = lines.filter(l => /ERROR/.test(l)).pop() || lines.filter(Boolean).pop() || `exit ${code}`;
  // SoundCloud tracks that are locked (DRM), or that only offer a 30-second preview: not playable.
  if (/DRM protected/i.test(stderr) || (/soundcloud/i.test(stderr) && /Requested format is not available/i.test(stderr))) return 'PROTECTED';
  return msg.replace(/^ERROR:\s*/, '');
}
const isSoundCloud = url => /^https?:\/\/(?:[\w-]+\.)?soundcloud\.com\//i.test(url);
const SOUND_FORMAT = 'ba[format_id!*=preview]'; // never SoundCloud's 30-second previews

// ---------- downloads ----------
// kind 'video': one ordinary MP4 (picture and sound merged by FFmpeg, fetched on first use), so the
// file can be copied anywhere and played by any player. The sound is only split out by the vocal remover.
// kind 'mp3': the sound only, converted to MP3 with FFmpeg (fetched on first use).
const downloads = new Map(); // id -> child process
const canceled = new Set();

// onUpdate receives { status, title?, percent?, speed?, eta?, path?, audioPath?, error? }
async function download(id, url, outDir, kind, onUpdate) {
  fs.mkdirSync(outDir, { recursive: true });
  onUpdate({ status: 'starting' });
  const mp3 = kind === 'mp3';
  let proc;
  try {
    const format = mp3
      ? ['-f', isSoundCloud(url) ? SOUND_FORMAT : 'ba', '-N', '4', '-x', '--audio-format', 'mp3', '--audio-quality', '0', '--ffmpeg-location', await ensureFfmpeg()]
      : ['-f', 'bv*+ba/b', '--merge-output-format', 'mp4', '--ffmpeg-location', await ensureFfmpeg()];
    proc = await runYtdlp([
      ...baseArgs(),
      ...format,
      '-o', path.join(outDir, '%(title).120B [%(id)s].%(ext)s'),
      '--newline', '--progress', '--no-simulate',
      '--progress-template', 'download:PROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
      '--print', 'before_dl:TITLE|%(title)s',
      '--print', 'after_move:FILE|%(vcodec)s|%(filepath)s',
      '--', url, // after "--": a link can never be read as an option
    ]);
  } catch (e) {
    return onUpdate({ status: 'error', error: e.message });
  }
  if (canceled.delete(id)) { proc.kill(); return onUpdate({ status: 'canceled' }); }
  downloads.set(id, proc);

  let title = null, video = null, audio = null, stderr = '', buf = '';
  let part = 0, lastP = 0; // a video download is two parts (picture, then sound) before the merge
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', chunk => {
    buf += chunk;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const line of lines) {
      if (line.startsWith('TITLE|')) { title = line.slice(6).trim(); onUpdate({ title }); }
      else if (line.startsWith('FILE|')) {
        const [, vcodec, ...rest] = line.split('|');
        if (vcodec === 'none') audio = rest.join('|').trim(); else video = rest.join('|').trim();
      } else if (line.startsWith('PROG|')) {
        const [, pct, speed, eta] = line.split('|');
        const p = parseFloat(pct);
        if (p + 30 < lastP) part++;
        lastP = p;
        // Video: the picture is most of the size, the sound next, and the merge takes the last few %.
        // MP3: the last 10% is left for the conversion.
        const percent = mp3 ? p * 0.9 : part === 0 ? p * 0.85 : 85 + p * 0.12;
        if (!isNaN(p)) onUpdate({ status: 'downloading', percent, speed: speed?.trim(), eta: eta?.trim() });
      }
    }
  });
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', d => { stderr += d; });
  proc.on('error', e => onUpdate({ status: 'error', error: e.message }));
  proc.on('close', code => {
    downloads.delete(id);
    if (proc.canceled) onUpdate({ status: 'canceled' });
    else if (code === 0 && mp3 && audio && fs.existsSync(audio)) {
      onUpdate({ status: 'done', path: audio, audioPath: null, title: title || path.basename(audio) });
    } else if (code === 0 && video && fs.existsSync(video)) {
      onUpdate({ status: 'done', path: video, audioPath: null, title: title || path.basename(video) });
    } else onUpdate({ status: 'error', error: lastError(stderr, code) });
  });
}

function cancelDownload(id) {
  const proc = downloads.get(id);
  if (proc) { proc.canceled = true; proc.kill(); } else canceled.add(id);
}

// ---------- streaming ----------
// YouTube serves video and audio as separate files, so each quality rung is a { video, audio } pair.
// The output window starts at 720p and steps down the ladder when the connection can't keep up.
const LADDER_HEIGHTS = [1080, 720, 480, 360, 240];
const codecRank = c => (c.startsWith('avc1') ? 0 : /^vp0?9/.test(c) ? 1 : 2);

function buildLadder(formats) {
  const direct = formats.filter(f => f.protocol === 'https' && f.url && !/drc/.test(f.format_id));
  const audios = direct
    .filter(f => f.vcodec === 'none' && f.acodec && f.acodec !== 'none' && f.ext === 'm4a')
    .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));
  const bestAudio = audios[0];
  const lightAudio = audios[audios.length - 1] || bestAudio;
  // One proxy address per sound track, shared by every quality that uses it: the player can then
  // tell that two qualities share the sound, and switch only the picture.
  const audioUrls = new Map();
  const audioUrl = f => { if (!audioUrls.has(f)) audioUrls.set(f, proxyUrl(f)); return audioUrls.get(f); };
  const ladder = [];
  if (bestAudio) {
    for (const h of LADDER_HEIGHTS) {
      const video = direct
        .filter(f => f.height === h && f.vcodec && f.vcodec !== 'none' && (!f.acodec || f.acodec === 'none'))
        .sort((a, b) => codecRank(a.vcodec) - codecRank(b.vcodec) || (a.fps || 30) - (b.fps || 30))[0];
      if (!video) continue;
      const audio = h <= 240 ? lightAudio : bestAudio;
      // The pair's bitrate (kbit/s), so the player can tell whether the connection can carry it.
      const kbps = Math.round((video.tbr || video.vbr || h * 3) + (audio.abr || audio.tbr || 128));
      ladder.push({ label: h + 'p', height: h, kbps, video: proxyUrl(video), audio: audioUrl(audio) });
    }
  }
  // A single file with both tracks is the most robust fallback when YouTube still offers one.
  const muxed = direct
    .filter(f => f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none')
    .sort((a, b) => (b.height || 0) - (a.height || 0))[0];
  if (muxed) ladder.push({ label: (muxed.height || 360) + 'p·', height: muxed.height || 360, kbps: Math.round(muxed.tbr || 700), video: proxyUrl(muxed), audio: null });
  return ladder;
}

const streamCache = new Map(); // url -> { at, info }
const STREAM_TTL = 2 * 60 * 60 * 1000; // YouTube links expire after ~6h

// SoundCloud serves a track in small pieces the player can't seek in, so playing one online fetches
// it first (a few seconds, small files) into a folder that empties itself after a week.
const soundDir = () => path.join(app.getPath('userData'), 'sound-cache');
let soundPruned = false;
function pruneSounds() {
  if (soundPruned) return;
  soundPruned = true;
  try {
    for (const f of fs.readdirSync(soundDir())) {
      const p = path.join(soundDir(), f);
      if (Date.now() - fs.statSync(p).mtimeMs > 7 * 24 * 60 * 60 * 1000) fs.unlinkSync(p);
    }
  } catch {}
}
function runText(args, seconds) {
  return runYtdlp(args).then(proc => new Promise((resolve, reject) => {
    let out = '', stderr = '';
    const kill = setTimeout(() => proc.kill(), seconds * 1000);
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', d => { stderr += d; });
    proc.on('error', e => { clearTimeout(kill); reject(e); });
    proc.on('close', code => { clearTimeout(kill); if (code === 0) resolve(out); else reject(Object.assign(new Error(lastError(stderr, code)), { out })); });
  }));
}
const soundFetching = new Map(); // url -> pending, so two clicks don't fetch it twice
// play false: only its name and length (adding it to the list).
async function resolveSound(url, force, play) {
  const hit = streamCache.get(url);
  if (hit && !force && (hit.info.file ? fs.existsSync(hit.info.file) : !play)) return hit.info;
  if (soundFetching.has(url)) { await soundFetching.get(url).catch(() => {}); return resolveSound(url, false, play); }
  const work = (async () => {
    pruneSounds();
    const base = ['--ignore-config', '--no-playlist', '--encoding', 'utf-8', '-f', SOUND_FORMAT];
    const more = play ? ['--no-simulate', '-N', '8', '--ffmpeg-location', await ensureFfmpeg(), ...(force ? ['--force-overwrites'] : []), '--print', 'after_move:FILE|%(filepath)s', '-o', path.join(soundDir(), '%(id)s.%(ext)s')] : [];
    const out = await runText([...base, '--print', 'INFO|%(.{title,duration,thumbnail})j', ...more, '--', url], play ? 300 : 40);
    const line = k => out.split(/\r?\n/).find(l => l.startsWith(k + '|'))?.slice(k.length + 1);
    const i = JSON.parse(line('INFO')), file = play ? line('FILE')?.trim() : null;
    if (play && !(file && fs.existsSync(file))) throw new Error('No playable format');
    const info = { title: i.title, duration: i.duration || 0, file, thumbnail: soundThumb(i.thumbnail) };
    streamCache.set(url, { at: Date.now(), info });
    return info;
  })();
  soundFetching.set(url, work);
  try { return await work; } finally { soundFetching.delete(url); }
}
const soundThumb = u => (u ? u.replace(/-(?:original|large|mini|t\d+x\d+)\.\w+$/, '-t300x300.jpg') : null);

async function resolveStream(url, force, play = true) {
  if (isSoundCloud(url)) return resolveSound(url, force, play);
  const hit = streamCache.get(url);
  if (!force && hit && Date.now() - hit.at < STREAM_TTL) return hit.info;
  const proc = await runYtdlp(['-j', ...baseArgs(), '--', url]);
  return new Promise((resolve, reject) => {
    let out = '', stderr = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', d => { stderr += d; });
    proc.on('error', reject);
    proc.on('close', code => {
      if (code !== 0) return reject(new Error(lastError(stderr, code)));
      try {
        const info = JSON.parse(out);
        if (info.is_live) return reject(new Error('LIVE'));
        const ladder = buildLadder(info.formats || []);
        if (!ladder.length) return reject(new Error('No playable format'));
        // A small 16:9 JPEG for the list. YouTube's listed thumbnails often come back as WebP even
        // when the address says .jpg; the standard mqdefault.jpg is always a 320×180 JPEG.
        const thumbnail = /^[\w-]{11}$/.test(info.id || '') ? `https://i.ytimg.com/vi/${info.id}/mqdefault.jpg` : null;
        const result = { title: info.title, duration: info.duration || 0, ladder, thumbnail };
        streamCache.set(url, { at: Date.now(), info: result });
        resolve(result);
      } catch (e) { reject(e); }
    });
  });
}

// ---------- search (the search window, and the phone) and playlists ----------
// What each entry becomes: { id, url, title, duration, channel, thumb, sound? }.
function toEntry(e) {
  const title = String(e?.title || '').slice(0, 200), duration = Math.round(e?.duration || 0), channel = String(e?.channel || e?.uploader || '').slice(0, 80);
  const page = e?.webpage_url || e?.url || '';
  if (isSoundCloud(page)) {
    const art = (e.thumbnails || []).find(x => x.id === 't300x300')?.url || soundThumb(e.thumbnail);
    // Exactly 30 s: only the preview is free, so it can't be played here.
    return title && duration !== 30 ? { id: String(e.id), url: page, title, duration, channel, thumb: art || null, sound: true } : null;
  }
  if (!/^[\w-]{11}$/.test(e?.id || '') || e.live_status === 'is_live' || /^\[(Private|Deleted) video\]$/i.test(title)) return null;
  return { id: e.id, url: 'https://www.youtube.com/watch?v=' + e.id, title, duration, channel, thumb: `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg` };
}
// Only the list (no video details), so it's quick: { title, list }.
async function getList(target, seconds, extra = ['--flat-playlist']) {
  let out;
  try { out = await runText(['--ignore-config', '--encoding', 'utf-8', '-J', '--no-warnings', ...extra, '--', target], seconds); }
  catch (e) { if (!e.out?.trim().startsWith('{')) throw e; out = e.out; } // some entries failed, the rest are fine
  const info = JSON.parse(out), seen = new Set();
  return { title: String(info.title || ''), list: (info.entries || []).map(toEntry).filter(e => e && !seen.has(e.url) && seen.add(e.url)) };
}

// A playlist's videos (the first 500), without the private and deleted ones. A SoundCloud set comes
// without names, so each track is looked up (the first 100; the locked ones drop out).
async function playlist(url) {
  if (isSoundCloud(url)) return getList(url, 180, ['-i', '--playlist-end', '100', '-f', SOUND_FORMAT]);
  const id = new URL(url).searchParams.get('list') || '';
  if (!/^[\w-]{10,}$/.test(id)) throw new Error('bad link');
  return getList('https://www.youtube.com/playlist?list=' + id, 60, ['--flat-playlist', '--playlist-end', '500']);
}

// The first results for the words. Kept a few minutes: the same words again are instant.
const searchCache = new Map();
async function search(q, { site = 'youtube', n = 12 } = {}) {
  q = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (q.length < 2) return [];
  n = Math.max(1, Math.min(60, Number(n) || 12));
  const target = (site === 'soundcloud' ? 'scsearch' : 'ytsearch') + n + ':' + q, key = target.toLowerCase();
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.list;
  const { list } = await getList(target, 30);
  searchCache.set(key, { at: Date.now(), list });
  if (searchCache.size > 50) searchCache.delete(searchCache.keys().next().value);
  return list;
}

async function updateYtdlp() {
  let exe;
  try { exe = await ensureYtdlp(); } catch (e) { return e.message; }
  return new Promise(resolve => {
    let out = '';
    const proc = spawn(exe, ['-U'], { windowsHide: true });
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.on('data', d => { out += d; });
    proc.on('close', () => resolve(out.trim().split(/\r?\n/).pop() || 'Done'));
    proc.on('error', e => resolve(e.message));
  });
}

const isInstalled = () => fs.existsSync(binPath('yt-dlp.exe'));

module.exports = { download, cancelDownload, resolveStream, search, playlist, updateYtdlp, setSetupListener, ensureFfmpeg, isInstalled };
