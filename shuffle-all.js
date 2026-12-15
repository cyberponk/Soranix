/* ==========================================================================
   Shuffle everything: your YouTube Music library (Liked music + your playlists) and your Local
   music, mixed in one random list.
   - Right-click the Shuffle button: tick what goes in (Liked music, each playlist, each local
     folder), then "Play shuffled mix". Ticks are remembered.
   - Library > YouTube Music > "Shuffle all YouTube Music": all of YouTube Music, shuffled.
   It plays like any list from the library. A song from the other service is played there:
   Soranix switches over (the player restarts in that mode, a few seconds), as for a mixed playlist.
   "Fewer switches" plays a few songs in a row from one service before going to the other.
   At most SHUF_MAX songs (the list that's playing is kept in the page's storage, which is small).
   ========================================================================== */

const SHUF_MAX = 2000;
const SHUF_DEF = { liked: true, local: true, runs: false, plOff: [], dirOff: [] };
const shufCfg = () => ({ ...SHUF_DEF, ...LS.get('shufSrc', {}) });
const shufSet = patch => LS.set('shufSrc', { ...shufCfg(), ...patch });

// YouTube Music, whichever service is on (the YouTube Music window is started for it if needed)
const shufYt = (fn, ...args) => webCall('ytm', fn, ...args);
async function shufYtCached(key, load) {
  const k = 'ytm:' + key, c = await DB.get(k);
  if (c && c.v && Date.now() - c.at < YT_KEEP.list) return c.v;
  const v = await load();
  DB.set(k, { at: Date.now(), v });
  return v;
}
// your YouTube Music playlists: the live list in YouTube Music mode, else the saved one
function shufYtPlaylists() {
  if (YT.on && YT.svc === 'ytm' && YT.playlists.length) return YT.playlists.map(p => ({ id: p.id, name: p.name }));
  return (LS.get('comboYtm', {}).playlists || []).map(([id, name]) => ({ id, name }));
}
const shufYtSignedIn = () => (YT.on && YT.svc === 'ytm' ? !!YT.signedIn : !!LS.get('comboYtm', {}).signedIn);
const shufYtRow = s => { const r = ytRow(s); return r && { ...r, uri: 'ytm:' + s.videoId }; };

async function shufLocalRows(dirOff) {
  if (!window.desktop?.lf) return [];
  if (!LF_STATE.loaded) { const res = await window.desktop.lf('list').catch(() => null); if (res) lfApplyList(res); }
  const off = (dirOff || []).map(d => d.toLowerCase());
  return LF_STATE.tracks.filter(t => t.playable !== false && !off.some(d => lfInDir(t, d)));
}

/* gather the songs: what = { liked, playlists: [ids], local, dirOff } */
async function shufGather(what, say) {
  const lists = [];   // one list per source, for "fewer switches"
  const ytPls = what.playlists || [];
  if ((what.liked || ytPls.length) && window.desktop?.ytm) {
    if (!shufYtSignedIn()) say('YouTube Music: not signed in, skipped');
    else {
      const yt = [];
      if (what.liked) {
        say('Reading Liked music...');
        try { yt.push(...(await shufYtCached('liked', () => shufYt('liked'))).map(shufYtRow)); } catch (e) { say('Liked music: ' + e.message); }
      }
      // your playlists, three at a time
      let done = 0, at = 0;
      const next = async () => {
        while (at < ytPls.length) {
          const id = ytPls[at++];
          try { yt.push(...(await shufYtCached('pl:' + id, () => shufYt('playlist', id))).map(shufYtRow)); } catch {}
          say(`Reading your YouTube Music playlists: ${++done} / ${ytPls.length}`);
        }
      };
      await Promise.all([next(), next(), next()]);
      lists.push(yt.filter(Boolean));
    }
  }
  if (what.local) { say('Reading your local music...'); lists.push(await shufLocalRows(what.dirOff)); }
  return lists;
}

const shufMix = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// the order: all mixed at random, or (fewer switches) runs of 3 to 6 songs from one service at a time
function shufOrder(lists, runs) {
  const seen = new Set(), clean = lists.map(l => shufMix(l.filter(t => t && t.uri && !seen.has(t.uri) && seen.add(t.uri))));
  const total = clean.reduce((n, l) => n + l.length, 0);
  // the cap is shared in proportion, so a big local library doesn't crowd YouTube Music out
  const take = clean.map(l => (total > SHUF_MAX ? l.slice(0, Math.max(1, Math.round(SHUF_MAX * l.length / total))) : l)).filter(l => l.length);
  if (!runs) return shufMix(take.flat()).slice(0, SHUF_MAX);
  const out = [];
  while (take.some(l => l.length)) {
    const left = take.filter(l => l.length), n = left.reduce((s, l) => s + l.length, 0);
    let r = Math.random() * n, pick = left[0];
    for (const l of left) { if ((r -= l.length) < 0) { pick = l; break; } }
    out.push(...pick.splice(0, 3 + Math.floor(Math.random() * 4)));
  }
  return out.slice(0, SHUF_MAX);
}

let SHUF_BUSY = false;
async function shufPlay(what, title) {
  if (SHUF_BUSY) return showMsg('ALREADY GATHERING SONGS...', 2000);
  SHUF_BUSY = true;
  const view = { node: what.node || 'shuffle', kind: 'track', title, sub: 'Gathering songs...', rows: [], loading: true };
  showWin('lib', true); setView(view, true);
  const say = t => { if (L.view === view) libStatus(t); };
  try {
    const lists = await shufGather(what, say);
    const list = shufOrder(lists, !!what.runs);
    // (the YouTube Music window was only started to read your lists: closed again outside YouTube Music)
    if (!(YT.on && YT.svc === 'ytm') && what.liked !== undefined) shufYt('stop').catch(() => {});
    view.loading = false; view.rows = list;
    const total = lists.reduce((n, l) => n + l.length, 0);
    view.sub = `${list.length.toLocaleString()} songs, shuffled` + (total > list.length ? ` (a random ${SHUF_MAX.toLocaleString()} of ${total.toLocaleString()})` : '');
    view.empty = 'No songs found. Sign in to YouTube Music, or add a local folder (right-click Shuffle to choose).';
    if (L.view === view) renderView();
    if (!list.length) return showMsg('NOTHING TO SHUFFLE', 2500);
    showMsg(`SHUFFLE: ${list.length} SONGS`, 2500);
    playList(list, 0);
  } catch (e) { view.loading = false; view.empty = 'Could not gather songs: ' + e.message; if (L.view === view) renderView(); }
  finally { SHUF_BUSY = false; }
}

/* the shuffled mix from what's ticked (right-click Shuffle) */
function shufPlayChecked() {
  const c = shufCfg(), pls = shufYtPlaylists().filter(p => !c.plOff.includes(p.id)).map(p => p.id);
  return shufPlay({ liked: c.liked, playlists: pls, local: c.local, dirOff: c.dirOff, runs: c.runs }, 'Shuffled mix');
}
/* Library > YouTube Music > Shuffle all YouTube Music: Liked music and every playlist */
function shufPlayAllYtm() {
  return shufPlay({ node: 'ytshuffle', liked: true, playlists: shufYtPlaylists().map(p => p.id), local: false }, 'Shuffle all YouTube Music');
}

/* right-click on the Shuffle button */
function shuffleMenu(e) {
  const c = shufCfg, tick = (key, label) => ({ label, keep: true, check: () => c()[key], fn: () => shufSet({ [key]: !c()[key] }) });
  const listTick = (key, id, label) => ({ label, keep: true, check: () => !c()[key].includes(id),
    fn: () => { const off = c()[key]; shufSet({ [key]: off.includes(id) ? off.filter(x => x !== id) : [...off, id] }); } });
  const pls = shufYtPlaylists(), dirs = LF_STATE.folders || [];
  openMenu(e, [
    { label: 'Play shuffled mix', fn: shufPlayChecked },
    { label: 'Shuffle this list   (Ctrl+S)', check: !!S.shuffle, fn: () => T.shuffle() },
    '-',
    { label: 'In the mix:', disabled: true },
    tick('liked', 'YouTube Music: Liked music'),
    { label: `YouTube Music: playlists (${pls.length - pls.filter(p => c().plOff.includes(p.id)).length} of ${pls.length})`, disabled: !pls.length,
      sub: () => [
        { label: 'All', keep: true, fn: () => shufSet({ plOff: [] }) }, { label: 'None', keep: true, fn: () => shufSet({ plOff: pls.map(p => p.id) }) }, '-',
        ...pls.map(p => listTick('plOff', p.id, p.name)),
      ] },
    tick('local', 'Local music'),
    { label: `Local music: folders (${dirs.length - dirs.filter(d => c().dirOff.includes(d)).length} of ${dirs.length})`, disabled: !dirs.length,
      sub: () => dirs.map(d => listTick('dirOff', d, d)) },
    '-',
    tick('runs', 'Fewer switches (a few songs in a row from each)'),
  ]);
}
function setupShuffleAll() {
  $('#tog-shuf')?.addEventListener('contextmenu', shuffleMenu);
  // the local folders are read once, so the menu can list them (no network)
  if (window.desktop?.lf && !LF_STATE.loaded) window.desktop.lf('list').then(res => { if (res && !LF_STATE.loaded) lfApplyList(res); }).catch(() => {});
}
setupShuffleAll();
