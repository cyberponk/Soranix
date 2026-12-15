/* ------------------------------------------------------------------ The song plays on across a switch
   Switching between the Local player and YouTube Music restarts the player page, which stopped the
   music. Now the song that was playing goes on until you play another one:
   - a local song is handed to a hidden window of its own (main.js 'carry', carry.html) at the same
     second, before the page restarts;
   - a YouTube Music song plays in YouTube Music's own hidden window anyway: it's just not stopped.
   Meanwhile the player shows that song, and Play / Pause / Stop / seeking / volume work on it. The
   first song you play in the new service ends it. */
const CARRY = { on: false, kind: '', track: null, real: null };

// called by switchService before the page restarts: answers what plays on ('audio' | 'ytm' | '')
async function carryHandOff(to) {
  if (!window.desktop?.carry) return '';
  if (typeof MIX !== 'undefined' && MIX.handing) return '';   // (a mixed playlist's next song is starting there)
  if (CARRY.on) {
    // already playing on from an earlier switch: it goes on (back on YouTube Music, a YouTube Music
    // song simply belongs to the player again)
    if (CARRY.kind === 'ytm' && to === 'ytm') { await window.desktop.carry('drop').catch(() => {}); return ''; }
    return CARRY.kind;
  }
  const svc = typeof YT !== 'undefined' && YT.on ? YT.svc : '';
  const track = carryTrack();
  if (svc === 'lf' && LF_AUDIO.a && !LF_AUDIO.a.paused && !LF_AUDIO.a.ended && LF_AUDIO.id && track) {
    const a = LF_AUDIO.a;
    const ok = await window.desktop.carry('start', { kind: 'audio', path: '/lf/' + LF_AUDIO.id, t: a.currentTime, track }).catch(() => false);
    if (!ok) return '';
    await window.desktop.carry('take', { t: a.currentTime, vol: a.volume }).catch(() => {});
    a.pause();
    return 'audio';
  }
  if (svc === 'ytm' && to !== 'ytm' && track) {
    const st = await window.desktop.ytm('state').catch(() => null);
    if (st && (st.ps === 1 || st.ps === 3)) { await window.desktop.carry('start', { kind: 'ytm', track }).catch(() => {}); return 'ytm'; }
  }
  return '';
}
// the song as the player shows it (plain data: it goes through the main process)
function carryTrack() {
  if (!S.track) return null;
  try { return JSON.parse(JSON.stringify({ ...S.track, duration_ms: S.track.duration_ms || S.dur || 0 })); } catch { return null; }
}

const carryCall = (fn, arg) => CARRY.kind === 'ytm'
  ? window.desktop.ytm(fn, arg == null ? [] : [arg])
  : window.desktop.carry(fn, arg);
async function carryState() {
  if (CARRY.kind === 'ytm') {
    const st = await window.desktop.ytm('state').catch(() => null);
    if (!st || !st.id) return null;
    return { pos: st.pos, dur: st.dur, paused: !(st.ps === 1 || st.ps === 3), ended: st.ps === 0 };
  }
  return window.desktop.carry('state').catch(() => null);
}
// in the player's place while the song plays on (the same calls the services' players answer)
const carryPlayer = {
  connect() {}, addListener() {}, activateElement() {}, disconnect() {},
  async togglePlay() { const st = await carryState(); return carryCall(st && !st.paused ? 'pause' : 'play'); },
  pause: () => carryCall('pause'),
  resume: () => carryCall('play'),
  seek: ms => carryCall('seek', Math.max(0, Number(ms) || 0)),
  setVolume: f => carryCall('vol', CARRY.kind === 'ytm' ? Math.round(f * 100) : f),
  getVolume: () => Promise.resolve(S.vol / 100),
  // Next: on to the new service's list (this song ends); Previous: this song from its start
  nextTrack() { const p = carryEnd(); return p?.nextTrack?.(); },
  previousTrack: () => carryCall('seek', 0),
  async getCurrentState() {
    const st = await carryState();
    if (!st) { carryEnd(false); return null; }
    const dur = st.dur || CARRY.track?.duration_ms || 0;
    if (st.ended) { carryEnd(false); return { paused: true, position: dur, duration: dur, shuffle: S.shuffle, repeat_mode: S.repeat, context: null, track_window: { current_track: CARRY.track } }; }
    return { paused: st.paused, position: st.pos, duration: dur, shuffle: S.shuffle, repeat_mode: S.repeat, context: null, track_window: { current_track: CARRY.track } };
  },
};
// the song stops playing on (another song starts, or it ended): the service's own player is back
function carryEnd(stop = true) {
  if (!CARRY.on) return S.player;
  CARRY.on = false;
  if (stop && CARRY.kind === 'ytm') window.desktop.ytm('pause', []).catch(() => {});
  window.desktop.carry('drop').catch(() => {});
  if (S.player === carryPlayer) S.player = CARRY.real;
  return S.player;
}
// after the restart: a song still playing on takes the player's place, once the service has started
async function carryAdopt() {
  const c = await window.desktop?.carry?.('get').catch(() => null);
  if (!c) return;
  for (let i = 0; i < 200 && !S.activated; i++) await sleep(100);   // (the service's player is set)
  const svc = typeof YT !== 'undefined' && YT.on ? YT.svc : '';
  if (c.kind === 'ytm' && svc === 'ytm') { window.desktop.carry('drop').catch(() => {}); return; }
  if (!S.player || S.player === carryPlayer) return;
  CARRY.on = true; CARRY.kind = c.kind; CARRY.track = c.track; CARRY.real = S.player;
  S.player = carryPlayer;
  S.player.getCurrentState().then(s => s && onState(s)).catch(() => {});
}
if (window.desktop?.carry) S.svcChosen.then(() => setTimeout(carryAdopt, 0));
