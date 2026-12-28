// Standby turned on by hand stays while videos change, until it is turned off (settings.standbyHold,
// on by default); sound only always shows it. Also the phone's aspect ratio.
// Run with VP_STANDBY_HOLD=1 on a one-screen PC (the last part checks the picture in the app's window).
module.exports = async ({ js, ojs, log, wait, getOutputWin }) => {
  const check = async (name, want) => {
    const got = await js('JSON.stringify({ black: !!out.black, button: $("blackBtn").classList.contains("on"), playing: out.loaded && !out.paused })');
    log((got === JSON.stringify(want) ? 'ok   ' : 'FAIL ') + name, got);
  };
  const eq = (name, got, want) => log((got === want ? 'ok   ' : 'FAIL ') + name, got);
  const shown = { black: false, button: false, playing: true }, held = { black: true, button: true, playing: true };
  const ids = JSON.parse(await js(`JSON.stringify(items.filter(x => x.path && !/\\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(x.path)).slice(0, 2).map(x => x.id))`));
  const play = async id => { await js(`playItem(items.find(x => x.id === '${id}'))`); await wait(2500); };
  const press = async () => { await js(`$('blackBtn').click()`); await wait(600); };

  await play(ids[0]); await check('first video from idle shows', shown);
  await press(); await check('standby pressed', held);
  await play(ids[1]); await check('next video: standby stays', held);
  await js(`cmd('pause')`); await wait(400); await js(`cmd('play')`); await wait(600); await check('pause and play: stays', held);
  await js(`cmd('seek', { t: 1 })`); await wait(500); await check('seek: stays', held);
  await press(); await check('pressed again: video shows', shown);
  await play(ids[0]); await check('next video shows', shown);

  await js(`openFiles([${JSON.stringify(require('path').join(__dirname, 'media', process.env.VP_AUDIO || 'sample.mp3'))}])`); await wait(2500);
  await check('sound only: standby shows, button off', { black: true, button: false, playing: true });
  await play(ids[0]); await check('video after it shows', shown);

  await js(`settings.standbyHold = false; cmd('standbyHold', { on: false })`);
  await press(); await play(ids[1]); await check('setting off: next video hides standby', shown);
  await js(`settings.standbyHold = true; cmd('standbyHold', { on: true })`);

  await press(); await js(`cmd('pause'); selectedId = '${ids[0]}'; cmd('countdown', { until: Date.now() + 2000, end: 'play' })`); await wait(5000);
  await check('countdown set to play shows the video', shown);

  await js(`remoteCommand({ action: 'aspect', mode: '4:3' })`); await wait(300);
  eq('aspect from the phone', await ojs('aspect'), '4:3');
  await js(`remoteCommand({ action: 'aspect', mode: 'nonsense' })`); await wait(300);
  eq('unknown aspect ignored', await ojs('aspect'), '4:3');
  await js(`showSettings()`); await wait(400);
  eq('switch in Settings, on', String(await js(`document.querySelector('.switch[data-k="standbyHold"]').checked`)), 'true');
  await js(`closeModal()`);

  // "Standby screen for sound only" with one screen: the picture shows in this window, or doesn't.
  const pic = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="36"><rect width="64" height="36" fill="#0a0"/></svg>`;
  const file = require('path').join(process.env.VP_SELFTEST_DIR, 'standby.svg');
  require('fs').writeFileSync(file, pic);
  await js(`settings.standby = { kind: 'image', image: ${JSON.stringify(file)} }; applyStandby(); playItem(items.find(x => x.path?.endsWith('tone.mp3')))`); await wait(1500);
  const seen = async () => JSON.stringify([await js('modeState.mode'), await ojs(`getComputedStyle(document.getElementById('standbyImg')).visibility === 'visible' && getComputedStyle(standby).opacity === '1'`), await js(`!$('audioBadge').hidden`)]);
  eq('MP3, one screen: the standby picture, no note over it', await seen(), '["player",true,false]');
  await js(`remoteCommand({ action: 'audioStandby', on: false })`); await wait(300);
  eq('off from the phone: no picture, the note', await seen(), '["player",false,true]');
  await js(`showSettings(); document.querySelector('.switch[data-k="audioStandby"]').click()`); await wait(300);
  eq('on from Settings: the picture again', await seen(), '["player",true,false]');
  await js(`settings.standby = { kind: 'black' }`);
};
