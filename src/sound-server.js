// The video's sound, straight to a phone over the local network ("Sound on the phone" in Settings).
// Plain sound over plain HTTP: no internet, nothing lost on the way, and it works when the phone
// is itself the hotspot, where WebRTC finds no direct path. Runs only while a phone asks for it.
//
// Every phone that asks gets a new key (over the paired, encrypted link), and only the phone
// app's own pages may read from here.
const http = require('http');
const crypto = require('crypto');
const { lanAddresses } = require('./lan');

const PRIVATE = /^(::ffff:)?(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/;
const OURS = /^https:\/\/([\w-]+\.)?ma3madan-remote\.pages\.dev$|^http:\/\/(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+(:\d+)?$/;
const MAX_BEHIND = 1.5; // seconds of sound waiting to go out before new pieces are dropped
const GIVE_UP_MS = 3000; // nothing got through for this long: the phone is gone

// options: { onOpen(id), onClose(id) }
function createSoundServer({ onOpen, onClose }) {
  let server = null, port = 0, grant = null; // { id, key, res, rate, sentAt }
  const headers = origin => ({
    'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Private-Network': 'true',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  });
  function handle(req, res) {
    const no = code => { res.writeHead(code); res.end(); };
    const origin = req.headers.origin || '';
    if (!PRIVATE.test(req.socket.remoteAddress || '') || !OURS.test(origin)) return no(403);
    if (!/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(req.headers.host || '')) return no(400);
    if (req.method === 'OPTIONS') { res.writeHead(204, headers(origin)); return res.end(); }
    const url = new URL(req.url, 'http://lan');
    const key = Buffer.from(url.searchParams.get('k') || ''), want = Buffer.from(grant?.key || '');
    if (req.method !== 'GET' || !grant || key.length !== want.length || !crypto.timingSafeEqual(key, want)) return no(403);
    // The two clocks are compared with this.
    if (url.pathname === '/t') { res.writeHead(200, { ...headers(origin), 'Content-Type': 'text/plain' }); return res.end(String(Date.now())); }
    if (url.pathname !== '/s') return no(404);
    const g = grant;
    if (g.res) g.res.destroy();
    req.socket.setNoDelay(true);
    res.writeHead(200, { ...headers(origin), 'Content-Type': 'application/octet-stream' });
    res.flushHeaders();
    g.res = res; g.head = false; g.okAt = Date.now();
    res.on('close', () => { if (g.res === res) { g.res = null; onClose(g.id); } });
    onOpen(g.id);
  }
  async function allow(id) {
    if (!server) {
      server = http.createServer((req, res) => { try { handle(req, res); } catch { try { res.destroy(); } catch {} } });
      server.on('clientError', (_e, sock) => sock.destroy());
      await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '0.0.0.0', ok); }).catch(e => { server = null; throw e; });
      port = server.address().port;
    }
    const old = grant;
    grant = { id, key: crypto.randomBytes(18).toString('base64url'), res: null };
    old?.res?.destroy();
    return { port, key: grant.key, hosts: lanAddresses().map(a => a.address).slice(0, 6) };
  }
  // One piece: when it was made (this computer's clock, ms), then the sound itself.
  function piece({ rate, at, pcm }) {
    const res = grant?.res;
    if (!res) return;
    const body = Buffer.from(pcm.buffer || pcm), now = Date.now();
    if (!grant.head) { grant.head = true; const h = Buffer.alloc(8); h.writeUInt32LE(rate, 0); h.writeUInt32LE(body.length, 4); res.write(h); }
    if (res.writableLength < rate * 4 * 0.2) grant.okAt = now;
    else if (now - grant.okAt > GIVE_UP_MS) { res.destroy(); return; }
    if (res.writableLength > rate * 4 * MAX_BEHIND) return;
    const t = Buffer.alloc(8); t.writeDoubleLE(at, 0);
    res.write(Buffer.concat([t, body]));
  }
  function stop(id) {
    if (id && grant?.id !== id) return;
    grant?.res?.destroy(); grant = null;
    server?.close(); server?.closeAllConnections?.(); server = null;
  }
  return { allow, piece, stop };
}
module.exports = { createSoundServer };
