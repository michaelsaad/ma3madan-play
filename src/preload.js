const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel, fn) => ipcRenderer.on(channel, (_e, data) => fn(data));
const LINK_IN = new Set(['link-host-start', 'link-host-identity', 'link-host-apps', 'link-host-send', 'link-host-stop', 'link-app-in', 'link-status']);
const LINK_OUT = new Set(['link-app-out', 'link-host-net', 'link-host-peers', 'link-host-online', 'link-host-seen']);
const LINK_ASK = new Set(['link-op', 'link-host-trust', 'link-status']);

// Tests point the phone link at a test copy of the server.
if (process.env.MA3MADAN_BASE) contextBridge.exposeInMainWorld('MA3MADAN_BASE', process.env.MA3MADAN_BASE);

contextBridge.exposeInMainWorld('api', {
  // relay
  sendCmd: cmd => ipcRenderer.send('cmd', cmd),
  onCmd: fn => on('cmd', fn),
  sendState: s => ipcRenderer.send('state', s),
  onState: fn => on('state', fn),
  soundAllow: id => ipcRenderer.invoke('sound-allow', id),
  soundStop: id => ipcRenderer.send('sound-stop', id),
  soundPiece: p => ipcRenderer.send('sound-piece', p),
  sendOutputKey: k => ipcRenderer.send('output-key', k),
  onOutputKey: fn => on('output-key', fn),
  onOutputReady: fn => on('output-ready', fn),
  outputIsReady: () => ipcRenderer.invoke('output-is-ready'),
  takeOpenFiles: () => ipcRenderer.invoke('take-open-files'),
  onOpenFiles: fn => on('open-files', fn),
  outputSourceId: () => ipcRenderer.invoke('output-source-id'),

  // vocal remover
  vocalsStart: job => ipcRenderer.send('vocals-start', job),
  vocalsCancel: id => ipcRenderer.send('vocals-cancel', id),
  onVocalsEvent: fn => on('vocals-event', fn),
  saveMix: opts => ipcRenderer.invoke('vocals-save-mix', opts),

  // app updates
  onUpdateAvailable: fn => on('update-available', fn),
  onUpdateProgress: fn => on('update-progress', fn),
  installUpdate: () => ipcRenderer.invoke('update-install'),
  checkForUpdate: () => ipcRenderer.invoke('update-check'),
  appVersion: () => ipcRenderer.invoke('app-version'),

  // Player / Presenter
  setShowOn: s => ipcRenderer.send('set-show-on', s),
  identifyScreens: () => ipcRenderer.send('identify-screens'),
  sendLiveFrame: f => ipcRenderer.send('live-frame', f),
  onLiveFrame: fn => on('live-frame', fn),
  onMode: fn => on('mode', fn),
  playerRect: r => ipcRenderer.send('player-rect', r),
  playerFullscreen: on => ipcRenderer.send('player-fullscreen', on),
  setTheme: theme => ipcRenderer.send('set-theme', theme),

  // displays
  getDisplays: () => ipcRenderer.invoke('get-displays'),

  // settings + playlist
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSetting: (k, v) => ipcRenderer.send('set-setting', k, v),
  loadPlaylist: () => ipcRenderer.invoke('playlist-load'),
  savePlaylist: items => ipcRenderer.send('playlist-save', items),
  fileUrl: p => ipcRenderer.invoke('file-url', p),
  pickFiles: title => ipcRenderer.invoke('pick-files', title),
  pathForFile: f => webUtils.getPathForFile(f),
  openVideosFolder: () => ipcRenderer.send('open-videos-folder'),
  showInFolder: p => ipcRenderer.send('show-in-folder', p),

  // youtube
  downloadStart: (id, url, kind) => ipcRenderer.send('download-start', { id, url, kind }),
  downloadCancel: id => ipcRenderer.send('download-cancel', id),
  onDownload: fn => on('download', fn),
  updateYtdlp: () => ipcRenderer.invoke('ytdlp-update'),
  onToolSetup: fn => on('tool-setup', fn),
  resolveStream: (url, force, play) => ipcRenderer.invoke('stream-resolve', url, force, play),
  ytPlaylist: url => ipcRenderer.invoke('yt-playlist', url),
  ytSearch: (q, opts) => ipcRenderer.invoke('yt-search', q, opts),
  streamSpeed: () => ipcRenderer.invoke('stream-speed'),
  openExternal: url => ipcRenderer.send('open-external', url),

  // saved lists, thumbnails, subtitles, pictures
  loadLists: () => ipcRenderer.invoke('lists-load'),
  saveLists: lists => ipcRenderer.send('lists-save', lists),
  thumbSave: (id, bytes) => ipcRenderer.invoke('thumb-save', id, bytes),
  thumbFetch: (id, url) => ipcRenderer.invoke('thumb-fetch', id, url),
  thumbDelete: id => ipcRenderer.send('thumb-delete', id),
  findSubs: p => ipcRenderer.invoke('find-subs', p),
  readSubs: p => ipcRenderer.invoke('read-subs', p),
  pickSubs: title => ipcRenderer.invoke('pick-subs', title),
  pickImage: title => ipcRenderer.invoke('pick-image', title),
  fileExists: p => ipcRenderer.invoke('file-exists', p),

  // links from outside, mini mode
  takeOpenLink: () => ipcRenderer.invoke('take-open-link'),
  onOpenLink: fn => on('open-link', fn),
  onClipboardLink: fn => on('clipboard-link', fn),
  clipboardSeen: text => ipcRenderer.send('clipboard-seen', text),
  setMini: on => ipcRenderer.send('set-mini', on),
  onMini: fn => on('mini', fn),

  // phone remote
  remoteStart: () => ipcRenderer.invoke('remote-start'),
  remoteStop: () => ipcRenderer.invoke('remote-stop'),
  remoteInfo: () => ipcRenderer.invoke('remote-info'),
  qrSvg: text => ipcRenderer.invoke('qr-svg', text),
  hostName: () => ipcRenderer.invoke('host-name'),
  flashWindow: () => ipcRenderer.send('flash-window'),
  // the phone link shared with Ma3madan PPT (hub.js, link-page.js): only these channels
  link: {
    on: (ch, fn) => { if (LINK_IN.has(ch)) on(ch, fn); },
    send: (ch, data) => { if (LINK_OUT.has(ch)) ipcRenderer.send(ch, data); },
    invoke: (ch, data) => (LINK_ASK.has(ch) ? ipcRenderer.invoke(ch, data) : Promise.resolve(null)),
  },
});
