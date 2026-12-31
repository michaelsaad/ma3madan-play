// Standby "Off": the projector window steps aside entirely (the desktop or slides show through)
// whenever the standby screen would show. Run with VP_STANDBY_OFF=1 VP_FAKE_PROJECTOR=1, which
// treats the main screen as the projector so Presenter mode works on a one-screen PC.
module.exports = async ({ js, log, wait, getMode, getOutputWin, screensChanged }) => {
  const visible = () => getOutputWin().isVisible();
  log('mode:', getMode().mode, '| projector visible with standby Black and nothing playing:', visible());

  await js(`settings.standby = { kind: 'off' }; api.setSetting('standby', settings.standby); applyStandby()`);
  await wait(800);
  log('Off, nothing playing → projector visible:', visible());

  // A screen change (or picking screens) places the projector again: it must stay hidden.
  screensChanged(); await wait(800);
  log('after a screen change → visible:', visible());

  await js('playItem(items[0])'); await wait(2500);
  log('playing a video → visible:', visible());

  await js(`cmd('black', { on: true })`); await wait(2500);
  log('B (standby) while playing → visible:', visible());

  await js(`cmd('black', { on: false })`); await wait(1200);
  log('B again → visible:', visible());

  await js(`cmd('stop')`); await wait(2500);
  log('stop → visible:', visible());

  // Sound files have a screen of their own: it shows even with standby Off, and has its own switch.
  const eq = (name, want) => log((visible() === want ? 'ok   ' : 'FAIL ') + name, visible());
  const mp3 = "playItem(items.find(x => x.path?.endsWith('tone.mp3')))";
  await js(`$('loopChk').checked = true; cmd('loop', { on: true }); setScreen('audioScreen', { kind: 'text', text: 'Hymn' }); ${mp3}`); await wait(1500);
  eq('MP3 with its own screen, standby Off: shows', true);
  await js(`$('audioScreenBtn').click()`); await wait(2000);
  eq('its button off: projector steps aside', false);
  await js(`cmd('black', { on: true })`); await wait(1000);
  eq('B is a separate thing: still aside', false);
  await js(`cmd('black', { on: false }); $('audioScreenBtn').click()`); await wait(800);
  eq('its button on: shows again', true);
  await js(`setScreen('audioScreen', { kind: 'same' })`); await wait(2000);
  eq('same as standby (Off): aside', false);

  await js(`settings.standby = { kind: 'black' }; api.setSetting('standby', settings.standby); applyStandby()`);
  await wait(800);
  log('back to Black → visible:', visible());
};
