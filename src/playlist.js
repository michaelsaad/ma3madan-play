// YouTube playlists (and SoundCloud sets): paste a playlist's link, pick its videos, then add them all to stream, or
// download them all (video or MP3). Uses control.js and features.js globals.

// A playlist's own page has only `list`; a video opened from a playlist has both. Mixes that
// YouTube makes up by itself (RD…) never end, so a video from one is just that video.
function playlistOf(url) {
  try {
    const u = new URL(url);
    if (isSoundCloud(url)) return /^\/[^/]+\/sets\/[^/]+/.test(u.pathname) ? { list: u.pathname, single: false } : null;
    if (!/(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname)) return null;
    const list = u.searchParams.get('list') || '';
    if (!/^[\w-]{10,}$/.test(list) || /^RD/.test(list)) return null;
    const single = /youtu\.be$/.test(u.hostname) ? u.pathname.length > 1 : !!u.searchParams.get('v') || /^\/(shorts|live|embed)\//.test(u.pathname);
    return { list, single };
  } catch { return null; }
}
const isPlaylistPage = url => { const p = playlistOf(url); return !!p && !p.single; };

const videoIdOf = url => String(url || '').match(/(?:[?&]v=|youtu\.be\/|\/(?:shorts|live|embed)\/)([\w-]{11})/)?.[1] || null;

async function showPlaylist(url) {
  const pl = playlistOf(url);
  openModal(`<h2><svg class="h-ico"><use href="#i-yt"/></svg><span class="pl-title" dir="auto">${escapeHtml(t(isSoundCloud(url) ? 'plTitleSc' : 'plTitle'))}</span></h2>
    <div class="pl-body"><p class="muted">${escapeHtml(t('plLoading'))}</p></div>
    <div class="modal-actions pl-actions">
      ${pl.single ? `<button id="plSingle">${escapeHtml(t('plSingle'))}</button>` : ''}<button data-close>${escapeHtml(t('cancel'))}</button></div>`, { cls: 'wide playlist-box' });
  const box = document.querySelector('.modal-box.playlist-box');
  const single = () => { const b = box.querySelector('#plSingle'); if (b) b.onclick = () => { closeModal(); addStream(url); }; };
  single();
  const r = await api.ytPlaylist(url);
  if (!box.isConnected) return; // closed meanwhile
  const body = box.querySelector('.pl-body');
  if (!r.ok || !r.list.length) {
    body.innerHTML = `<p class="muted">${escapeHtml(r.ok ? t(isSoundCloud(url) ? 'plEmptySc' : 'plEmpty') : linkError(r.error))}</p>`;
    return;
  }
  if (r.title) box.querySelector('.pl-title').textContent = r.title;
  body.innerHTML = `
    <label class="pl-row pl-all"><input type="checkbox" checked><b></b></label>
    <div class="pl-list">${r.list.map((v, i) => `<label class="pl-row"><input type="checkbox" checked data-i="${i}"><span dir="auto">${escapeHtml(v.title)}</span><small dir="ltr">${v.duration ? fmt(v.duration) : ''}</small></label>`).join('')}</div>`;
  box.querySelector('.pl-actions').innerHTML = `
    ${pl.single ? `<button id="plSingle">${escapeHtml(t('plSingle'))}</button>` : ''}<div class="spacer"></div>
    <button data-kind="mp3"><svg><use href="#i-music"/></svg>${escapeHtml(t('plMp3'))}</button>
    ${r.list[0].sound ? '' : `<button data-kind="video"><svg><use href="#i-download"/></svg>${escapeHtml(t('plVideo'))}</button>`}
    <button data-kind="stream" class="primary"><svg><use href="#i-add"/></svg>${escapeHtml(t('plStream'))}</button>`;
  single();
  const all = box.querySelector('.pl-all input'), each = [...box.querySelectorAll('.pl-list input')];
  const picked = () => each.filter(c => c.checked).map(c => r.list[c.dataset.i]);
  const refresh = () => {
    const n = picked().length;
    all.checked = n === each.length; all.indeterminate = n > 0 && n < each.length;
    box.querySelector('.pl-all b').textContent = t('plPicked', { n, total: each.length });
    for (const b of box.querySelectorAll('[data-kind]')) b.disabled = !n;
  };
  all.onchange = () => { for (const c of each) c.checked = all.checked; refresh(); };
  for (const c of each) c.onchange = refresh;
  for (const b of box.querySelectorAll('[data-kind]')) b.onclick = () => { const vs = picked(); closeModal(); addPlaylist(vs, b.dataset.kind); };
  refresh();
}

// The phone has no list to pick from: the whole playlist.
async function wholePlaylist(url, kind) {
  const r = await api.ytPlaylist(url);
  if (!r.ok) { toast(linkError(r.error)); return; }
  addPlaylist(r.list, kind);
}

// kind: 'stream', 'video' or 'mp3'. Every video goes in the list right away, in the playlist's
// order; a download then takes its item's place when it's done. Ones already here aren't repeated.
// Also a single result from the search window. Returns the list items' ids.
const sameVideo = (x, v) => x.url === v.url || (!v.sound && videoIdOf(x.url) === v.id);
function addPlaylist(videos, kind) {
  const order = [], jobs = [], fresh = [];
  for (const v of videos) {
    const url = v.url;
    const same = items.filter(x => !x.missing && x.url && sameVideo(x, v));
    const file = same.find(x => x.source !== 'stream' && (v.sound || isAudio(x) === (kind === 'mp3')));
    const online = same.find(x => x.source === 'stream');
    const here = kind === 'stream' ? same[0] : file;
    if (here) { order.push(here.id); continue; }
    if (online) {
      order.push(online.id);
      jobs.push([url, { ...(kind === 'mp3' && !v.sound ? { afterId: online.id } : { replaceId: online.id }), title: online.title }]);
      continue;
    }
    const it = { id: uid(), source: 'stream', url, path: url, title: v.title || url, duration: v.duration || 0, ...(v.sound ? { sound: true } : {}) };
    items.push(it); if (v.thumb) fresh.push([it.id, v.thumb]); order.push(it.id);
    jobs.push([url, { replaceId: it.id, title: it.title, added: true }]);
  }
  addToActiveList(order);
  if (order.length) selectedId = order[0];
  save(); renderList();
  if (kind !== 'stream') for (const [url, o] of jobs) startDownload(url, kind, { ...o, queued: true });
  fetchThumbs(fresh);
  return order;
}
async function fetchThumbs(list) {
  for (const [id, thumb] of list) {
    const u = await api.thumbFetch(id, thumb);
    const now = items.find(x => x.id === id); // a finished download is a new object with the same id
    if (u && now) { now.thumbUrl = u; renderList(); }
  }
}
