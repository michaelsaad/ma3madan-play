// The search window: look something up in YouTube or SoundCloud, then play it, add it to the list or
// download it, without leaving the app. Uses control.js and playlist.js globals.
const found = { site: 'youtube', q: '', list: [], n: 12, busy: false, error: null }; // stays for the next time it opens
let findTurn = 0; // only the latest search's answer counts

function showFind(q = '') {
  const seg = [['youtube', 'YouTube'], ['soundcloud', 'SoundCloud']].map(([k, label]) => `<button type="button" data-site="${k}">${label}</button>`).join('');
  openModal(`<form class="find-bar"><div class="seg">${seg}</div>
      <input type="text" dir="auto" placeholder="${escapeHtml(t('findPh'))}" autocomplete="off" spellcheck="false">
      <button class="primary" type="submit" title="${escapeHtml(t('tSearch'))}"><svg><use href="#i-search"/></svg></button>
      <button type="button" class="ib" data-close title="${escapeHtml(t('close'))}"><svg><use href="#i-x"/></svg></button></form>
    <div class="find-body"></div>`, { cls: 'find' });
  const box = document.querySelector('.modal-box.find'), input = box.querySelector('input');
  input.value = q || found.q;
  box.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const text = input.value.trim();
    if (/^https?:\/\//i.test(text)) { closeModal(); if (playlistOf(text)) showPlaylist(text); else addStream(text); return; }
    runFind(text);
  };
  for (const b of box.querySelectorAll('[data-site]')) b.onclick = () => {
    if (found.site === b.dataset.site) return;
    found.site = b.dataset.site; found.list = [];
    runFind(input.value.trim());
  };
  input.focus(); input.select();
  if (q && (q !== found.q || !found.list.length)) runFind(q); else renderFind();
}
$('ytSearchBtn').onclick = () => { const q = $('ytUrl').value.trim(); showFind(/^https?:/i.test(q) ? '' : q); };

async function runFind(q, n = 12) {
  const turn = ++findTurn;
  if (n === 12) found.list = [];
  Object.assign(found, { q, n, error: null, busy: q.length >= 2 });
  renderFind();
  if (!found.busy) return;
  const r = await api.ytSearch(q, { site: found.site, n });
  if (turn !== findTurn) return;
  found.busy = false;
  if (r.ok) found.list = r.list; else found.error = r.error;
  renderFind();
}

function renderFind() {
  const box = document.querySelector('.modal-box.find');
  if (!box) return;
  for (const b of box.querySelectorAll('[data-site]')) b.classList.toggle('on', b.dataset.site === found.site);
  const body = box.querySelector('.find-body'), top = body.scrollTop;
  const { list, busy, error, q, n } = found;
  const note = error ? linkError(error) : busy && !list.length ? t('findBusy') : !list.length && q.length >= 2 ? t('findNone') : '';
  body.innerHTML = `${note ? `<p class="muted">${escapeHtml(note)}</p>` : ''}<div class="find-list">${list.map((v, i) => {
    const added = items.some(x => x.url && sameVideo(x, v));
    return `<div class="find-card" data-i="${i}">
      <button class="find-pic" data-do="play" title="${escapeHtml(t('findPlay'))}">${v.thumb ? `<img src="${escapeHtml(v.thumb)}" alt="" loading="lazy">` : ''}<svg><use href="#i-play"/></svg>${v.duration ? `<i dir="ltr">${fmt(v.duration)}</i>` : ''}</button>
      <div class="find-name" dir="auto" title="${escapeHtml(v.title)}">${escapeHtml(v.title)}</div>
      <div class="find-foot"><small dir="auto">${escapeHtml(v.channel)}</small>
        <button data-do="add" class="${added ? 'on' : ''}" title="${escapeHtml(t(added ? 'findAdded' : 'findAdd'))}"><svg><use href="#${added ? 'i-check' : 'i-add'}"/></svg></button>
        <button data-do="download" title="${escapeHtml(t('download'))}"><svg><use href="#i-download"/></svg></button></div></div>`;
  }).join('')}</div>${list.length >= n && n < 60 ? `<button class="find-more" ${busy ? 'disabled' : ''}>${escapeHtml(t(busy ? 'findBusy' : 'findMore'))}</button>` : ''}`;
  body.scrollTop = top;
  const more = body.querySelector('.find-more');
  if (more) more.onclick = () => runFind(q, n + 12);
  for (const b of body.querySelectorAll('[data-do]')) b.onclick = () => {
    const v = list[b.closest('.find-card').dataset.i];
    if (b.dataset.do === 'play') { closeModal(); const [id] = addPlaylist([v], 'stream'); playItem(items.find(x => x.id === id)); }
    else if (b.dataset.do === 'add') { addPlaylist([v], 'stream'); renderFind(); }
    else if (v.sound) { addPlaylist([v], 'mp3'); renderFind(); }
    else {
      const r = b.getBoundingClientRect();
      showMenu(r.left, r.bottom + 4, [['video', 'downloadVideoOpt', 'i-download'], ['mp3', 'downloadMp3Opt', 'i-music']]
        .map(([kind, key, icon]) => ({ label: t(key), icon, action: () => { addPlaylist([v], kind); renderFind(); } })));
    }
  };
}
