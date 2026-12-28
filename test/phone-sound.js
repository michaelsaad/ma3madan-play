// Sound on the phone: a video that beeps at every whole second plays, a phone page plays its sound,
// and each beep's moment is compared with where the picture is then.
// Run with VP_PHONE_SOUND=1 MA3MADAN_BASE=https://phone-sound.ma3madan-remote.pages.dev.
const { execFileSync } = require('child_process');
const path = require('path');
const { BrowserWindow } = require('electron');
module.exports = async ({ js, ojs, log, wait }) => {
  const dir = path.join(__dirname, 'media');
  const beep = path.join(dir, 'beep.mp4');
  if (!require('fs').existsSync(beep)) execFileSync(require('ffmpeg-static'), ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=60',
    '-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*1000*t)*lt(mod(t\\,1)\\,0.1):d=60:s=48000', '-c:v', 'libx264', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', beep]);
  const ok = (name, yes, ...x) => log((yes ? 'ok   ' : 'FAIL ') + name, ...x);
  await js(`api.remoteStart().then(r => { remote = r; })`);
  for (let i = 0; i < 40 && !(await js(`!!(link.pairUrl && link.online)`)); i++) await wait(300);
  const w = new BrowserWindow({ show: false, width: 390, height: 844, webPreferences: { offscreen: true, partition: 'snd-' + Date.now() } });
  await w.loadURL(await js('link.pairUrl'));
  const p = code => w.webContents.executeJavaScript(code, true);
  for (let i = 0; i < 100 && !(await p(`!document.getElementById('remoteUi').hidden`)); i++) await wait(200);
  await js(`openFiles([${JSON.stringify(beep)}])`); await wait(2500);

  // Listen on the phone: when each beep starts. On the computer: where the picture is, over time.
  const listen = async (sec) => {
    await p(`(() => { const s = window.tst ||= {}; clearInterval(s.t); s.c ||= new AudioContext(); s.src?.disconnect(); s.src = s.c.createMediaStreamSource(sound.el.srcObject); const n = s.c.createAnalyser(); n.fftSize = 256; s.src.connect(n); const b = new Float32Array(256); let last = 0; s.hits = [];
      s.t = setInterval(() => { n.getFloatTimeDomainData(b); if (Math.max(...b) > 0.02) { const now = Date.now(); if (now - last > 300) s.hits.push(now); last = now; } }, 4); })()`);
    await ojs(`(() => { clearInterval(window.tt); window.pos = []; window.tt = setInterval(() => pos.push([Date.now(), v.currentTime, v.paused]), 5); })()`);
    await wait(sec * 1000);
    const hits = await p('window.tst.hits'), pos = JSON.parse(await ojs('JSON.stringify(pos)')), out = await p('sound.ctx.outputLatency || 0');
    return hits.slice(1).map(h => { const at = pos.find(x => x[0] >= h + out * 1000); return at && !at[2] ? Math.round((at[1] - Math.round(at[1])) * 1000) : null; }).filter(x => x != null);
  };
  const mid = a => [...a].sort((x, y) => x - y)[a.length >> 1];
  const judge = (name, e) => ok(name, e.length >= 3 && Math.abs(mid(e)) <= 80, 'picture minus sound, ms:', JSON.stringify(e));

  await p(`document.getElementById('soundBtn').click()`);
  for (let i = 0; i < 60 && (await p('sound.state')) !== 'on'; i++) await wait(200);
  ok('sound connected', (await p('sound.state')) === 'on', await p('sound.state'));
  await wait(7000);
  log('phone:', await p(`document.getElementById('soundStats').textContent`), '| computer:', await ojs(`JSON.stringify({ lead: phoneLead, dup, rate: a.playbackRate, sink: ctx.sinkId?.type || ctx.sinkId, ctx: ctx.state })`));
  judge('in step', await listen(7));
  await js(`cmd('pause')`); await wait(1000); await js(`cmd('play')`); await wait(2500);
  judge('after pause and play', await listen(6));
  await js(`cmd('seek', { t: 40 })`); await wait(3000);
  judge('after a jump', await listen(6));
  log('codec:', await p(`(async () => { let r = {}; (await sound.pc.getStats()).forEach(s => { if (s.type === 'inbound-rtp') r = { ...r, lost: s.packetsLost, nack: s.nackCount, concealed: s.concealedSamples, silent: s.silentConcealedSamples, total: s.totalSamplesReceived, buf: s.jitterBufferTargetDelay / s.jitterBufferEmittedCount }; if (s.type === 'codec') r.fmtp = s.sdpFmtpLine; }); return JSON.stringify(r); })()`));
  require('fs').writeFileSync(path.join(process.env.VP_SELFTEST_DIR, 'phone.png'), (await w.webContents.capturePage()).toPNG());
  await p(`document.getElementById('soundBtn').click()`); await wait(1500);
  ok('off: back on the computer', await ojs(`!phoneOn() && !dup && !followers.length && !v.paused && ctx.sinkId === ''`));
  await p(`document.getElementById('soundBtn').click()`); await wait(4500);
  ok('on again', (await p('sound.state')) === 'on' && await ojs('phoneOn()'));
  await js(`openFiles([${JSON.stringify(path.join(dir, 'tone.mp3'))}])`); await wait(2500);
  await listen(0.1);
  ok('an MP3 is heard on the phone too', (await p(`(() => { const n = tst.c.createAnalyser(); tst.src.connect(n); const b = new Float32Array(n.fftSize); return new Promise(r => setTimeout(() => { n.getFloatTimeDomainData(b); r(Math.max(...b)); }, 300)); })()`)) > 0.01);
  await js(`playItem(items.find(x => x.path === ${JSON.stringify(beep)}))`); await wait(1500);
  w.webContents.forcefullyCrashRenderer(); await wait(10000);
  ok('phone gone: back on the computer', await ojs(`!phone && !v.paused`));
};
