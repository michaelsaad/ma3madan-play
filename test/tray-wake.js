// Closed to the tray, then a video or a countdown started from the phone: the video comes up by
// itself, full screen. Run with VP_TRAY_WAKE=1 (one screen: the window, full screen), and again
// with VP_FAKE_PROJECTOR=1 too (two screens: the projector, while this screen stays as it was).
module.exports = async ({ js, log, wait, shot, getMode, getControl, getOutputWin }) => {
  const look = () => JSON.stringify({ mode: getMode().mode, window: getControl().isVisible(), fullscreen: getMode().playerFullscreen, projector: getOutputWin().isVisible() });
  const toTray = async () => { getControl().emit('close', { preventDefault() {} }); await wait(1500); };

  log('before:', look());
  await toTray();
  log('closed to the tray:', look());
  await js(`remoteCommand({ action: 'play', id: viewItems()[0].id })`); await wait(2500);
  log('phone played a video:', look(), '| playing:', await js('!out.paused'));
  await shot('tray-wake-video');

  await toTray();
  log('closed to the tray again:', look());
  await js(`remoteCommand({ action: 'countdown', seconds: 20, text: 'We start in' })`); await wait(2000);
  log('phone started a countdown:', look());
  await shot('tray-wake-countdown');
  await js(`cmd('countdown', { until: 0 })`);

  await toTray();
  await js(`cmd('seek', { t: 1 })`); await wait(1200);
  log('nothing played (a seek) → stays in the tray:', look());
};
