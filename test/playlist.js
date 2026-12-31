// A YouTube playlist's link: the videos to pick, adding them to stream, and the download queue.
// VP_PLAYLIST=<a public playlist's link>. Downloads are faked, except with VP_PLAYLIST_REAL=1 (one MP3).
module.exports = async ({ js, log, wait, shot }) => {
  const url = process.env.VP_PLAYLIST;
  const eq = (name, got, want) => log((JSON.stringify(got) === JSON.stringify(want) ? 'ok   ' : 'FAIL ') + name, JSON.stringify(got));
  const id = new URL(url).searchParams.get('list');
  eq('links', await js(`[${JSON.stringify(url)}, 'https://www.youtube.com/watch?v=aaaaaaaaaaa&list=${id}', 'https://youtu.be/aaaaaaaaaaa?list=${id}', 'https://www.youtube.com/watch?v=aaaaaaaaaaa&list=RDaaaaaaaaaaa', 'https://youtu.be/aaaaaaaaaaa'].map(u => playlistOf(u)?.single ?? null)`), [false, true, true, null, null]);

  await js(`{ const c = closeModal, o = openModal; closeModal = (...x) => { window._closed = 'close ' + new Error().stack; return c(...x); }; openModal = (h, ...x) => { window._opened = (window._opened || '') + ' | ' + h.replace(/<[^>]+>/g, ' ').trim().slice(0, 60); return o(h, ...x); }; } 1`);
  await js(`$('ytUrl').value = ${JSON.stringify(url)}; $('ytForm').requestSubmit($('streamBtn')); 1`);
  for (let i = 0; i < 80 && !(await js(`!!document.querySelector('.pl-list') || /:/.test(document.querySelector('.pl-body')?.textContent || '')`)); i++) await wait(1000);
  log('windows opened:', await js('_opened'), '| closed by:', await js('window._closed || null'));
  const n = await js(`document.querySelectorAll('.pl-list input').length`);
  log((n > 2 ? 'ok   ' : 'FAIL ') + 'videos found', n, await js(`document.querySelector('.playlist-box').innerText.slice(0, 200)`));
  await shot('playlist'); 
  await js(`document.querySelector('.pl-list input').click()`);
  const before = await js('items.length');
  await js(`document.querySelector('[data-kind=stream]').click()`); await wait(500);
  eq('added to stream, all but the unticked one', await js('items.length') - before, n - 1);
  await js(`addPlaylist([{ id: videoIdOf(items.at(-1).url), title: 'again', url: items.at(-1).url }], 'stream')`);
  eq('again: not repeated', await js('items.length') - before, n - 1);

  if (process.env.VP_PLAYLIST_REAL) {
    await js(`addPlaylist([{ id: videoIdOf(items.at(-1).url), title: 'x', url: items.at(-1).url }], 'mp3')`);
    for (let i = 0; i < 120 && await js(`[...downloads.values()].some(d => d.status !== 'error')`); i++) await wait(1000);
    eq('a real MP3 lands after its video', await js(`[downloads.size, isAudio(items.at(-1))]`), [0, true]);
    return;
  }
  // The queue, with nothing really downloading (main.js gets no real link).
  await js(`addPlaylist([...'abcdefg'].map(c => ({ id: c.repeat(11), title: 'Fake ' + c, url: 'https://www.youtube.com/watch?v=' + c.repeat(11) })), 'mp3')`);
  const st = () => js(`(c => [c('waiting'), downloads.size])(s => [...downloads.values()].filter(d => d.status === s).length)`);
  eq('seven: three run, four wait', await st(), [4, 7]);
  await shot('playlist-queue');
  await js(`cancelAllDownloads()`);
  for (let i = 0; i < 40 && await js('downloads.size'); i++) await wait(500);
  eq('cancel all: none left, and their items are gone', [await js('downloads.size'), await js(`items.filter(x => /Fake/.test(x.title)).length`)], [0, 0]);
};
