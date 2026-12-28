// Sound on the phone: a video that beeps at every whole second plays, a phone page plays its sound,
// and each beep's moment is compared with where the picture is then.
// Run with VP_PHONE_SOUND=1 (MA3MADAN_BASE: a test copy of the phone app). VP_BAD_WIFI=5 loses 5% of
// the packets on the phone's side.
const { execFileSync } = require('child_process');
const path = require('path');
const { BrowserWindow } = require('electron');
// The computer's own Chrome as the phone, allowed to use the local network (a phone asks once).
async function realChrome(dir, wait) {
  const port = 9400 + Math.floor(Math.random() * 400);
  const c = require('child_process').spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(dir, 'chrome')}`, '--no-first-run', '--autoplay-policy=user-gesture-required', '--mute-audio', 'about:blank']);
  let list = null;
  for (let i = 0; i < 40 && !list; i++) { await wait(300); list = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).catch(() => null); }
  const ws = new WebSocket(list.find(x => x.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => { ws.onopen = r; });
  let n = 0; const waiting = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); waiting.delete(d.id); };
  const call = (method, params = {}) => new Promise(ok => { waiting.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  return {
    async loadURL(url) {
      for (const name of ['local-network-access', 'local-network']) await call('Browser.setPermission', { permission: { name }, setting: 'granted', origin: new URL(url).origin });
      await call('Page.navigate', { url }); await wait(2500);
    },
    async run(code) { const r = await call('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error('in Chrome: ' + (r.result.exceptionDetails.exception?.description || code.slice(0, 80))); return r.result?.result?.value; },
    destroy() { call('Browser.close'); setTimeout(() => c.kill(), 1500); },
  };
}
module.exports = async ({ js, ojs, log, wait }) => {
  const dir = path.join(__dirname, 'media');
  const beep = path.join(dir, 'beep.mp4');
  if (!require('fs').existsSync(beep)) execFileSync(require('ffmpeg-static'), ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=60',
    '-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*1000*t)*lt(mod(t\\,1)\\,0.1):d=60:s=48000', '-c:v', 'libx264', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', beep]);
  const ok = (name, yes, ...x) => log((yes ? 'ok   ' : 'FAIL ') + name, ...x);
  await js(`api.remoteStart().then(r => { remote = r; })`);
  for (let i = 0; i < 40 && !(await js(`!!(link.pairUrl && link.online)`)); i++) await wait(300);
  const w = process.env.VP_ROUTE === 'chrome' ? await realChrome(process.env.VP_SELFTEST_DIR, wait) : new BrowserWindow({ show: false, width: 390, height: 844, webPreferences: { offscreen: true, partition: 'snd-' + Date.now() } });
  // VP_ROUTE: 'lan' = the Wi-Fi page and the straight local line; 'rtc' = WebRTC only; 'chrome' =
  // the phone app from its own (secure) address in the real Chrome, and the straight local line.
  const lan = !['rtc', 'chrome'].includes(process.env.VP_ROUTE), rtc = process.env.VP_ROUTE === 'rtc';
  for (let i = 0; i < 40 && lan && !(await js('!!link.lan?.urls?.length')); i++) await wait(300);
  await w.loadURL(await js(lan ? 'link.lan.urls[0]' : 'link.pairUrl'));
  const p = w.run || (code => w.webContents.executeJavaScript(code, true));
  // Listen right where the page's sound goes to the speakers.
  await p(`(() => { const conn = AudioNode.prototype.connect; AudioNode.prototype.connect = function (d, ...x) { if (d instanceof AudioDestinationNode && d.context === sound.ctx) { if (window.tapNode?.context !== d.context) { window.tapNode = d.context.createAnalyser(); tapNode.fftSize = 2048; } conn.call(this, tapNode); } return conn.call(this, d, ...x); }; if (${rtc}) localStorage.setItem('sound-rtc', 'true'); })()`);
  for (let i = 0; i < 100 && !(await p(`!document.getElementById('remoteUi').hidden`)); i++) await wait(200);
  await js(`openFiles([${JSON.stringify(beep)}])`); await wait(2500);

  // On the phone: the moment each beep is heard (its place in the sound, plus the output's own
  // delay). On the computer: where the picture is, over time (its clock moves in steps, so the
  // furthest reading around a moment is the true one).
  const listen = async (sec) => {
    await p(`(() => { const s = window.tst ||= {}; clearInterval(s.t); let n = window.tapNode; if (sound.pc) { s.src?.disconnect(); s.src = sound.ctx.createMediaStreamSource(sound.el.srcObject); n = sound.ctx.createAnalyser(); n.fftSize = 2048; s.src.connect(n); } s.n = n; const c = n.context, b = new Float32Array(2048); let last = 0; s.hits = [];
      s.t = setInterval(() => { n.getFloatTimeDomainData(b); const now = c.currentTime, i = b.findIndex(x => Math.abs(x) > 0.05); if (i < 0) return; const at = now - (2048 - i) / c.sampleRate; if (at - last > 0.5) { const o = c.getOutputTimestamp(); s.hits.push(performance.timeOrigin + o.performanceTime + (at - o.contextTime) * 1000); } last = now; }, 8); })()`);
    await ojs(`(() => { clearInterval(window.tt); window.pos = []; window.tt = setInterval(() => pos.push([performance.timeOrigin + performance.now(), v.currentTime, v.paused]), 5); })()`);
    await wait(sec * 1000);
    const hits = await p('window.tst.hits'), pos = JSON.parse(await ojs('JSON.stringify(pos)'));
    return hits.slice(1).map(h => { const near = pos.filter(x => Math.abs(x[0] - h) < 150 && !x[2]); if (near.length < 20) return null; const t = Math.max(...near.map(x => x[1] - x[0] / 1000)) + h / 1000; return Math.round((t - Math.round(t)) * 1000); }).filter(x => x != null);
  };
  const mid = a => [...a].sort((x, y) => x - y)[a.length >> 1];
  const judge = (name, e) => ok(name, e.length >= 3 && Math.abs(mid(e)) <= 40, 'picture minus sound, ms:', JSON.stringify(e));

  ok('no button until it is turned on in Settings', await p(`document.getElementById('soundBtn').hidden`));
  await js(`showSettings(); document.querySelector('.switch[data-k="phoneSound"]').click(); closeModal()`); await wait(800);
  ok('then the button shows', !(await p(`document.getElementById('soundBtn').hidden`)));
  if (process.env.VP_BAD_WIFI) { w.webContents.debugger.attach('1.3'); await w.webContents.debugger.sendCommand('Network.enable'); await w.webContents.debugger.sendCommand('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: -1, uploadThroughput: -1, packetLoss: Number(process.env.VP_BAD_WIFI), packetQueueLength: 0, packetReordering: true }); }
  await p(`document.getElementById('soundBtn').click()`);
  for (let i = 0; i < 60 && (await p('sound.state')) !== 'on'; i++) await wait(200);
  ok('sound connected', (await p('sound.state')) === 'on' && (await p('!!sound.pc')) === rtc, await p('sound.state'), (await p('!!sound.pc')) ? 'WebRTC' : 'local line');
  await wait(rtc ? 14000 : 7000); // (WebRTC takes longer to settle)
  log('phone:', await p(`document.getElementById('soundStats').textContent`), '| computer:', await ojs(`JSON.stringify({ lead: phoneLead, dup, rate: a.playbackRate, sink: ctx.sinkId?.type || ctx.sinkId, ctx: ctx.state })`));
  judge('in step', await listen(7));
  // A busy computer: the sound engine is held up for a moment, several times.
  if (!rtc) {
    await ojs(`(async () => { for (let i = 0; i < 5; i++) { const until = performance.now() + 400; while (performance.now() < until); await new Promise(r => setTimeout(r, 200)); } })()`);
    await wait(4000);
    judge('after the computer was busy', await listen(5));
  }
  await js(`cmd('pause')`); await wait(1000); await js(`cmd('play')`); await wait(2500);
  judge('after pause and play', await listen(6));
  await js(`cmd('seek', { t: 40 })`); await wait(3000);
  judge('after a jump', await listen(6));
  if (process.env.VP_ROUTE !== 'rtc') log('line:', await p(`JSON.stringify({ lost: sound.lost, buffer: sound.BUFFER, lead: sound.lead, out: sound.ctx.outputLatency, base: sound.ctx.baseLatency, pc: !!sound.pc })`));
  else log('codec:', await p(`(async () => { let r = {}; (await sound.pc.getStats()).forEach(s => { if (s.type === 'inbound-rtp') r = { ...r, lost: s.packetsLost, nack: s.nackCount, concealed: s.concealedSamples, silent: s.silentConcealedSamples, total: s.totalSamplesReceived, buf: s.jitterBufferTargetDelay / s.jitterBufferEmittedCount }; if (s.type === 'codec') r.fmtp = s.sdpFmtpLine; }); return JSON.stringify(r); })()`));
  if (process.env.VP_STALLS) {
    // The Wi-Fi stops for a moment, again and again: short ones aren't heard; long ones make the
    // buffer grow until they aren't either.
    await js(`cmd('loop', { on: true }); cmd('seek', { t: 1 })`); await wait(1500);
    await p(`(() => { const R = ReadableStreamDefaultReader.prototype, read = R.read; let last = Date.now(); window.stall = 350; R.read = async function () { if (Date.now() - last > 3000) { last = Date.now() + stall; await new Promise(r => setTimeout(r, stall)); } return read.call(this); }; sound.lost = 0; })()`);
    await wait(10000);
    ok('stops of 0.35 s: nothing lost', (await p('sound.lost')) === 0, await p('sound.lost + " s, buffer " + sound.BUFFER'));
    await p('stall = 800'); await wait(24000);
    const a = await p('sound.lost'); await wait(10000);
    ok('stops of 0.8 s: nothing lost once the buffer has grown', (await p('sound.lost')) === a, a + ' s lost at first, buffer', await p('sound.BUFFER'));
    judge('still in step', await listen(5));
    w.destroy(); return;
  }
  if (w.webContents) require('fs').writeFileSync(path.join(process.env.VP_SELFTEST_DIR, 'phone.png'), (await w.webContents.capturePage()).toPNG());
  await p(`document.getElementById('soundBtn').click()`); await wait(1500);
  ok('off: back on the computer', await ojs(`!phoneOn() && !dup && !followers.length && !v.paused && ctx.sinkId === ''`));
  await p(`document.getElementById('soundBtn').click()`); await wait(4500);
  ok('on again', (await p('sound.state')) === 'on' && await ojs('phoneOn()'));
  await js(`openFiles([${JSON.stringify(path.join(dir, 'tone.mp3'))}])`); await wait(2500);
  await listen(0.1);
  ok('an MP3 is heard on the phone too', (await p(`(() => { const n = tst.n; const b = new Float32Array(n.fftSize); return new Promise(r => setTimeout(() => { n.getFloatTimeDomainData(b); r(Math.max(...b)); }, 300)); })()`)) > 0.01);
  await js(`playItem(items.find(x => x.path === ${JSON.stringify(beep)}))`); await wait(1500);
  await js(`showSettings(); document.querySelector('.switch[data-k="phoneSound"]').click(); closeModal()`); await wait(1200);
  ok('turned off in Settings: back on the computer, no button', await ojs('!phone') && await p(`document.getElementById('soundBtn').hidden && !sound.on`));
  await js(`settings.phoneSound = true; pushRemote()`); await wait(700);
  await p(`document.getElementById('soundBtn').click()`); await wait(4000);
  if (w.webContents) w.webContents.forcefullyCrashRenderer(); else w.destroy(); await wait(10000);
  ok('phone gone: back on the computer', await ojs(`!phone && !v.paused`));
};
