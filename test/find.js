// The search window (needs the internet): YouTube and SoundCloud, playing, adding, and a SoundCloud
// track online and as an MP3. Run with VP_FIND=1.
module.exports = async ({ js, log, wait, shot }) => {
  const ok = (name, good, got) => log((good ? 'ok   ' : 'FAIL ') + name, JSON.stringify(got));
  const until = async (code, s) => { for (let i = 0; i < s * 2; i++) { if (await js(code)) return true; await wait(500); } return false; };
  await js(`$('ytUrl').value = 'silent night piano'; $('ytForm').requestSubmit($('streamBtn')); 1`);
  await until(`!found.busy`, 90);
  let n = await js('found.list.length'); ok('words in the box search YouTube', n >= 8, [n, await js('found.error')]);
  await wait(2500); await shot('find-youtube');
  ok('pictures load', await js(`[...document.querySelectorAll('.find-pic img')].filter(i => i.naturalWidth).length`) >= 4, n);
  const before = await js('items.length');
  await js(`document.querySelectorAll('.find-card [data-do=add]')[1].click()`);
  ok('added, window stays', await js(`items.length === ${before + 1} && !!document.querySelector('.modal-box.find') && document.querySelectorAll('.find-foot .on').length >= 1`), await js('items.at(-1).title'));
  await js(`document.querySelector('.find-more').click()`); await until(`!found.busy`, 60);
  ok('show more', await js('found.list.length') > n, await js('found.list.length'));
  await js(`document.querySelector('.find-pic').click()`);
  ok('plays', await until(`out.loaded && !out.paused && out.time > 1 && items.find(x => x.id === playingId)?.source === 'stream'`, 60), await js('out.quality'));

  await js(`showFind(); document.querySelector('[data-site=soundcloud]').click()`); await until(`!found.busy`, 60);
  n = await js('found.list.length'); ok('SoundCloud search', n >= 5, [n, await js('found.error')]);
  await wait(2000); await shot('find-soundcloud');
  let track = null; // some are locked (DRM): take the first short one that plays
  for (let i = 0; i < n && !track; i++) {
    if (!(await js(`(v => v.duration > 20 && v.duration < 400)(found.list[${i}])`))) continue;
    await js(`(async v => { const [id] = addPlaylist([v], 'stream'); window._sc = id; await playItem(items.find(x => x.id === id)); })(found.list[${i}])`);
    if (await until(`playingId === _sc && out.audioOnly && !out.paused && out.time > 1`, 8)) track = i;
    else log('  not playable:', await js(`$('toast').textContent`));
  }
  ok('a SoundCloud track plays as a sound file', track != null, await js(`JSON.stringify([out.audioOnly, out.duration, items.find(x => x.id === _sc)?.title])`));
  if (track != null) {
    await js(`cmd('seek', { t: 15 })`); await wait(1500);
    ok('seeks', await js('out.time') >= 15, await js('out.time'));
    await js(`closeModal(); addPlaylist([found.list[${track}]], 'mp3')`);
    await until(`![...downloads.values()].some(d => d.status !== 'error')`, 60);
    log('  downloads left:', await js(`JSON.stringify([...downloads.values()].map(d => [d.status, d.percent, d.error]))`));
    ok('downloads as MP3, in its place', await js(`(it => it.source === 'youtube' && /\\.mp3$/.test(it.path) && isAudio(it))(items.find(x => x.id === _sc))`), await js(`items.find(x => x.id === _sc).path.split(/[\\\\/]/).pop()`));
  }
};
