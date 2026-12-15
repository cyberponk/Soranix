// Reads the Local player's music folders in a thread of its own (worker_threads), so a big folder,
// or one on a slow network drive, never freezes Soranix: the player, its windows and the music
// that's playing carry on while this works. main.js starts it (lfScan) and gets back:
//   { t: 'walk', found, done? }                      while the folders are listed
//   { t: 'batch', items: [[path, mtimeMs, size, meta|null]], done, total }   meta null = unchanged
//   { t: 'done', total, unreadable: [root...] }      roots that couldn't be read at all (not pruned)
// Only files below the roots it's given are read, and only their tags (no covers, no lyrics).
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const { PLAYABLE_EXT, UNSUPPORTED_EXT, readTags } = require('./local-tags');

const { roots = [], files = [], known = {}, force = false } = workerData || {};
const wanted = name => { const ext = path.extname(name).toLowerCase(); return PLAYABLE_EXT.has(ext) || UNSUPPORTED_EXT.has(ext); };

(async () => {
  const found = new Set(), unreadable = [];
  let lastPost = 0;
  const note = () => { if (Date.now() - lastPost > 400) { lastPost = Date.now(); parentPort.postMessage({ t: 'walk', found: found.size }); } };
  // folders are listed one level at a time (asynchronously: each listing waits on the disk, not on us)
  const walk = async (dir, isRoot) => {
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch { if (isRoot) unreadable.push(dir); return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full, false);
      else if (e.isFile() && wanted(e.name)) { found.add(path.resolve(full)); note(); }
    }
  };
  for (const r of roots) {
    let st;
    try { st = await fs.promises.stat(r); } catch { unreadable.push(r); continue; }
    if (st.isDirectory()) await walk(r, true);
    else if (st.isFile() && wanted(r)) found.add(path.resolve(r));
  }
  for (const f of files) {
    try { const st = await fs.promises.stat(f); if (st.isFile() && wanted(f)) found.add(path.resolve(f)); } catch {}
  }
  const list = [...found], total = list.length;
  parentPort.postMessage({ t: 'walk', found: total, done: true });

  let batch = [], last = Date.now();
  for (let i = 0; i < total; i++) {
    const fp = list[i];
    let st;
    try { st = await fs.promises.stat(fp); } catch { continue; }
    const k = known[fp];
    let meta = null;
    if (force || !k || k[0] !== st.mtimeMs || k[1] !== st.size) {
      try { meta = readTags(fp, false); delete meta.cover; delete meta.lyrics; } catch { continue; }
    }
    batch.push([fp, st.mtimeMs, st.size, meta]);
    if (batch.length >= 250 || Date.now() - last > 700) {
      parentPort.postMessage({ t: 'batch', items: batch, done: i + 1, total });
      batch = []; last = Date.now();
    }
  }
  parentPort.postMessage({ t: 'batch', items: batch, done: total, total });
  parentPort.postMessage({ t: 'done', total, unreadable });
})().catch(e => parentPort.postMessage({ t: 'error', message: String(e?.message || e) }));
