// Vocal remover UI: the engine choice (online / this PC), separation jobs, playlist menu entries,
// and the live mixer for an item whose music and vocals have been separated.
// Uses control.js globals: items, out, settings, $, t, toast, cmd, api, save, renderList, playItem,
// showMenu, escapeHtml, uid, isAudio, LANG.

const vocalJobs = new Map(); // job id -> { itemId, title, stage, progress, position, error }
const MVSEP_KEY_PAGE = 'https://mvsep.com/user-api';

const jobFor = it => [...vocalJobs.values()].find(j => j.itemId === it.id && !['done', 'error', 'canceled'].includes(j.stage));

// ---------- engine choice ----------
function showVocalSettings(onDone) {
  const engine = settings.vocalEngine || 'online';
  const box = openModal(`
      <h2>${escapeHtml(t('vdTitle'))}</h2>
      <p class="muted">${escapeHtml(t('vdIntro'))}</p>
      <label class="choice"><input type="radio" name="veng" value="online" ${engine === 'online' ? 'checked' : ''}>
        <span><b>${escapeHtml(t('vdOnline'))}</b><small>${escapeHtml(t('vdOnlineDesc'))}</small></span></label>
      <div class="key-row">
        <input id="mvsepKey" type="password" dir="ltr" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(t('vdKey'))}" value="${escapeHtml(settings.mvsepToken || '')}">
        <button id="mvsepGetKey" class="ghost small">${escapeHtml(t('vdGetKey'))}</button>
      </div>
      <label class="choice"><input type="radio" name="veng" value="local" ${engine === 'local' ? 'checked' : ''}>
        <span><b>${escapeHtml(t('vdLocal'))}</b><small>${escapeHtml(t('vdLocalDesc'))}</small></span></label>
      <div class="modal-actions">
        <button id="vdCancel" class="ghost" data-close>${escapeHtml(t('vdCancel'))}</button>
        <button id="vdOk" class="primary" data-primary>${escapeHtml(t(onDone ? 'vdStart' : 'vdSave'))}</button>
      </div>`);
  $('mvsepGetKey').onclick = () => api.openExternal(MVSEP_KEY_PAGE);
  $('vdOk').onclick = () => {
    const choice = box.querySelector('input[name=veng]:checked').value;
    const key = $('mvsepKey').value.trim();
    if (choice === 'online' && !key) { toast(t('vdNeedKey')); $('mvsepKey').focus(); return; }
    settings.vocalEngine = choice; api.setSetting('vocalEngine', choice);
    settings.mvsepToken = key; api.setSetting('mvsepToken', key);
    closeModal();
    onDone?.();
  };
  (engine === 'online' ? $('mvsepKey') : box.querySelector('input[value=local]')).focus();
}
// Dialog keys: Esc closes, Enter in a text box presses the main button. The player's shortcuts
// must not fire while typing in a dialog.
$('modal').addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
  if (e.key === 'Enter' && e.target.tagName === 'INPUT') $('modal').querySelector('[data-primary]')?.click();
});

// ---------- jobs ----------
function removeVocals(it) {
  if (jobFor(it)) return;
  if (!vocalEngineReady()) { showVocalSettings(() => removeVocals(it)); return; }
  const id = uid();
  vocalJobs.set(id, { itemId: it.id, title: it.title, stage: 'waiting' });
  // A YouTube download keeps its sound in a separate .m4a; separate that rather than the video.
  api.vocalsStart({ id, input: it.audioPath || it.path, title: it.title, engine: settings.vocalEngine });
  renderVocalJobs();
}

api.onVocalsEvent(ev => {
  const job = vocalJobs.get(ev.id);
  if (!job) return;
  Object.assign(job, ev);
  if (ev.stage === 'done') {
    const it = items.find(x => x.id === job.itemId);
    if (it) {
      it.stems = { music: ev.music, vocals: ev.vocals };
      it.stemsOn = true;
      it.mix = { music: 1, vocals: 0 }; // karaoke to start with
      save(); renderList();
      if (out.loaded && it.id === playingId) reloadKeepingPlace(it);
    }
    toast(t('vjDone', { t: job.title }));
    vocalJobs.delete(ev.id);
  } else if (ev.stage === 'canceled') {
    vocalJobs.delete(ev.id);
  } else if (ev.stage === 'error' && (ev.error === 'NO_TOKEN' || /invalid token/i.test(ev.error))) {
    // Missing or wrong MVSEP key: show the error briefly, then let them fix the key.
    if (ev.error === 'NO_TOKEN') vocalJobs.delete(ev.id);
    showVocalSettings();
  }
  renderVocalJobs();
});

function jobText(j) {
  switch (j.stage) {
    case 'waiting': return t('vjWaiting');
    case 'uploading': return t('vjUploading');
    case 'queued': return j.position ? t('vjQueued', { p: j.position }) : t('vjQueuedNoPos');
    case 'processing': return j.progress != null ? t('vjProcessing', { n: Math.round(j.progress * 100) }) : t('vjProcessingNoPct');
    case 'downloading': return t('vjDownloading');
    case 'error': return t('vjError', { e: j.error || '' });
    default: return t('vjWaiting');
  }
}

function renderVocalJobs() {
  const box = $('vocalJobs');
  if (!box) return;
  renderKaraokeBtn();
  redrawJobs(box, () => fillVocalJobs(box)); // control.js
}
function fillVocalJobs(box) {
  for (const [id, j] of vocalJobs) {
    const el = document.createElement('div');
    el.className = 'dl' + (j.stage === 'error' ? ' error' : '');
    const pct = j.stage === 'processing' && j.progress != null ? j.progress * 100 : j.stage === 'downloading' ? 100 * (j.progress || 0) : null;
    el.innerHTML = `
      <div class="dl-top"><svg class="mic-ico"><use href="#i-mic"/></svg>
        <span class="dl-title" dir="auto">${escapeHtml(j.title)}</span>
        <button title="${escapeHtml(j.stage === 'error' ? t('remove') : t('cancel'))}"><svg><use href="#i-x"/></svg></button></div>
      ${j.stage === 'error' ? '' : `<div class="bar${pct == null ? ' busy' : ''}"><i style="width:${pct ?? 30}%"></i></div>`}
      <div class="dl-meta" dir="auto">${escapeHtml(jobText(j))}</div>`;
    el.querySelector('button').onclick = () => {
      if (j.stage === 'error') { vocalJobs.delete(id); renderVocalJobs(); }
      else api.vocalsCancel(id);
    };
    box.appendChild(el);
  }
}

// ---------- playlist menu ----------
const vocalEngineReady = () => settings.vocalEngine === 'local' || (settings.vocalEngine === 'online' && !!settings.mvsepToken);

// An online video is downloaded first (it becomes a saved file in place), then separated.
function removeVocalsFromStream(it) {
  if (!vocalEngineReady()) { showVocalSettings(() => removeVocalsFromStream(it)); return; }
  startDownload(it.url, 'video', { replaceId: it.id, title: it.title, then: 'vocals' });
}

function vocalMenuEntries(it) {
  if (it.missing) return [];
  if (it.source === 'stream') {
    return ['-',
      { label: t('menuRemoveVocals'), icon: 'i-mic', action: () => removeVocalsFromStream(it) },
      { label: t('menuVocalSettings'), icon: 'i-gear', action: () => showVocalSettings() }];
  }
  const entries = ['-'];
  const job = jobFor(it);
  if (job) {
    entries.push({ label: t('menuCancelVocals'), icon: 'i-mic', action: () => api.vocalsCancel([...vocalJobs].find(([, j]) => j === job)[0]) });
  } else if (it.stems) {
    entries.push({ label: t(it.stemsOn ? 'menuKaraokeOff' : 'menuKaraokeOn'), icon: 'i-mic', action: () => setStemsOn(it, !it.stemsOn) });
    entries.push({ label: t('menuSaveMix'), icon: 'i-music', action: () => saveMix(it) });
  } else {
    entries.push({ label: t('menuRemoveVocals'), icon: 'i-mic', action: () => removeVocals(it) });
  }
  entries.push({ label: t('menuVocalSettings'), icon: 'i-gear', action: () => showVocalSettings() });
  return entries;
}

function reloadKeepingPlace(it) {
  playItem(it, { autoplay: !out.paused, startAt: out.time });
}

function setStemsOn(it, on) {
  it.stemsOn = on;
  save(); renderList();
  if (out.loaded && it.id === playingId) reloadKeepingPlace(it);
}

async function saveMix(it, gains = it.mix || { music: 1, vocals: 0 }) {
  const name = gains.vocals === 0 ? `${it.title} (${t('presetKaraoke')})`
    : gains.music === 0 ? `${it.title} (${t('presetVocals')})`
    : `${it.title} (${t('mixLabel')})`;
  const r = await api.saveMix({ music: it.stems.music, vocals: it.stems.vocals, gains, title: name, dialogTitle: t('menuSaveMix') });
  if (r.ok) toast(t('mixSaved', { f: r.path.split(/[\\/]/).pop() }));
  else if (!r.canceled) toast(t('vjError', { e: r.error }));
}

// ---------- mixer (shown while a separated item plays) ----------
const PRESETS = { karaoke: { music: 1, vocals: 0 }, original: { music: 1, vocals: 1 }, vocals: { music: 0, vocals: 1 } };
const playingItem = () => items.find(x => x.id === playingId);

function renderMixer() {
  const it = playingItem();
  const show = !!(out.loaded && out.stems && it?.stems && it.stemsOn);
  $('mixer').hidden = !show;
  if (!show) return;
  const m = it.mix || PRESETS.karaoke;
  for (const [k, input, label] of [['vocals', $('mixVocals'), $('mixVocalsPct')], ['music', $('mixMusic'), $('mixMusicPct')]]) {
    if (document.activeElement !== input) input.value = Math.round(m[k] * 100);
    setFill(input);
    label.textContent = Math.round(m[k] * 100) + '%';
  }
  for (const b of document.querySelectorAll('#mixer [data-preset]')) {
    const p = PRESETS[b.dataset.preset];
    b.classList.toggle('on', Math.abs(p.music - m.music) < 0.01 && Math.abs(p.vocals - m.vocals) < 0.01);
  }
}

function setMix(m) {
  const it = playingItem();
  if (!it) return;
  it.mix = { music: Math.max(0, Math.min(1, m.music)), vocals: Math.max(0, Math.min(1, m.vocals)) };
  cmd('mix', it.mix);
  save();
  renderMixer();
}
$('mixVocals').addEventListener('input', e => setMix({ ...(playingItem()?.mix || PRESETS.karaoke), vocals: e.target.value / 100 }));
$('mixMusic').addEventListener('input', e => setMix({ ...(playingItem()?.mix || PRESETS.karaoke), music: e.target.value / 100 }));
for (const input of [$('mixVocals'), $('mixMusic')]) input.addEventListener('change', e => e.target.blur());
for (const b of document.querySelectorAll('#mixer [data-preset]')) b.addEventListener('click', () => setMix(PRESETS[b.dataset.preset]));
$('mixSave').onclick = () => { const it = playingItem(); if (it?.stems) saveMix(it); };

// ---------- the karaoke button (Sound group) ----------
// One button for the whole feature, like the other controls:
// - a separated video: karaoke on / off (lit when on)
// - not separated yet: remove the vocals (an online video is downloaded first)
// - separating: shows the progress around the icon; a click offers to cancel
function karaokeState() {
  const it = playingItem();
  if (!it || !out.loaded || it.missing) return { kind: 'none' };
  if (it.source === 'stream') return { kind: 'stream', it };
  const job = jobFor(it);
  if (job) return { kind: 'job', it, job };
  if (it.stems) return { kind: 'stems', it };
  return { kind: 'plain', it };
}
function renderKaraokeBtn() {
  const b = $('karaokeBtn'), s = karaokeState();
  b.disabled = s.kind === 'none';
  b.classList.toggle('on', s.kind === 'stems' && !!s.it.stemsOn);
  b.classList.toggle('busy', s.kind === 'job');
  const p = s.kind === 'job' ? (s.job.stage === 'processing' && s.job.progress != null ? s.job.progress : s.job.stage === 'downloading' ? 0.95 : 0.05) : 0;
  b.style.setProperty('--p', Math.round(p * 100) + '%');
  const tip = s.kind === 'stems' ? t(s.it.stemsOn ? 'menuKaraokeOff' : 'menuKaraokeOn')
    : s.kind === 'job' ? jobText(s.job)
    : s.kind === 'stream' ? t('tKaraokeStream')
    : s.kind === 'plain' ? t('menuRemoveVocals') : t('tKaraoke');
  if (b.dataset.tip !== undefined) b.dataset.tip = tip; else b.title = tip;
}
$('karaokeBtn').onclick = () => {
  const s = karaokeState();
  if (s.kind === 'stems') setStemsOn(s.it, !s.it.stemsOn);
  else if (s.kind === 'plain') removeVocals(s.it);
  else if (s.kind === 'stream') removeVocalsFromStream(s.it);
  else if (s.kind === 'job') {
    const r = $('karaokeBtn').getBoundingClientRect();
    showMenu(r.left, r.top - 90, [
      { heading: jobText(s.job) },
      { label: t('menuCancelVocals'), icon: 'i-x', danger: true, action: () => api.vocalsCancel([...vocalJobs].find(([, j]) => j === s.job)[0]) },
      { label: t('menuVocalSettings'), icon: 'i-gear', action: () => showVocalSettings() },
    ]);
  }
  renderKaraokeBtn();
};
$('karaokeBtn').addEventListener('contextmenu', e => {
  e.preventDefault();
  const s = karaokeState();
  const entries = [{ label: t('menuVocalSettings'), icon: 'i-gear', action: () => showVocalSettings() }];
  if (s.kind === 'stems') entries.unshift({ label: t('menuSaveMix'), icon: 'i-music', action: () => saveMix(s.it) });
  showMenu(e.clientX, e.clientY - 80, entries);
});
