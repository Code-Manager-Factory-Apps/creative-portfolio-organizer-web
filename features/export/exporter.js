import {
  escapeHtml,
  formatBytes,
  formatDate,
  formatDuration,
  migrateState,
  renderMarkdownSafe,
  slugify,
} from '../../shared/schema.js';
import { blobToDataUrl } from '../../shared/storage.js';

function utf8ToBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function parsePublicHash() {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  const match = hash.match(/^#public=(.+)$/);
  if (match && match[1]) {
    try {
      const json = base64UrlToUtf8(match[1]);
      const parsed = JSON.parse(json);
      return {
        mode: 'snapshot',
        snapshot: migrateState(parsed),
      };
    } catch {
      return { mode: 'invalid', snapshot: null };
    }
  }
  const params = new URLSearchParams(window.location.search || '');
  if (params.get('view') === 'public') {
    return { mode: 'readonly-local', snapshot: null };
  }
  return null;
}

// Pure-JS CRC32 & Store-only ZIP builder (zero dependencies)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBlob(entries) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = entry.bytes instanceof Uint8Array ? entry.bytes : encoder.encode(String(entry.bytes || ''));
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const localHeader = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(localHeader);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    new Uint8Array(localHeader, 30).set(nameBytes);

    const centralHeader = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(centralHeader);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(centralHeader, 46).set(nameBytes);

    localParts.push(new Uint8Array(localHeader), dataBytes);
    centralParts.push(new Uint8Array(centralHeader));
    offset += localHeader.byteLength + size;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.byteLength, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], {
    type: 'application/zip',
  });
}

function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function buildStandaloneHtml(state, mediaMap = {}) {
  const meta = state.meta || {};
  const theme = meta.theme === 'dark' ? 'dark' : 'light';
  const accent = meta.accentColor || '#c45d3e';
  const layoutId = meta.layoutId || 'editorial';
  const coverItem = state.items.find((i) => i.id === meta.coverItemId && i.kind === 'image');
  const coverSrc = coverItem ? (mediaMap[coverItem.id] || coverItem.thumbnailUrl || '') : '';

  const embeddedData = {
    meta: {
      title: meta.title || 'Creative Portfolio',
      bio: meta.bio || '',
      layoutId,
      theme,
      accentColor: accent,
    },
    collections: (state.collections || []).map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
    })),
    items: (state.items || []).map((item) => ({
      id: item.id,
      title: item.title,
      collectionId: item.collectionId,
      kind: item.kind,
      fileName: item.fileName,
      sizeLabel: formatBytes(item.sizeBytes),
      dateLabel: formatDate(item.createdAt),
      description: item.description,
      metadata: item.metadata || {},
      textHtml: item.kind === 'text' || item.kind === 'pdf' ? renderMarkdownSafe(item.textContent || '') : '',
      mediaUrl: mediaMap[item.id] || item.dataUrl || item.thumbnailUrl || '',
      durationLabel: item.kind === 'audio' ? formatDuration(item.metadata?.duration || 0) : '',
    })),
  };

  const safeJson = JSON.stringify(embeddedData).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en" data-theme="${escapeHtml(theme)}" style="--accent:${escapeHtml(accent)};--accent-soft:${escapeHtml(accent)}24">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(meta.title || 'Creative Portfolio')}</title>
<style>
:root{--font-sans:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;--font-serif:"Iowan Old Style","Palatino Linotype",Georgia,serif;--font-mono:ui-monospace,SFMono-Regular,Menlo,monospace}
html[data-theme="light"]{--bg:#faf8f5;--bg-elev:#fff;--bg-muted:#f1ede6;--border:#e5dfd5;--text:#1c1917;--muted:#676057;--scrim:rgba(20,18,16,.62)}
html[data-theme="dark"]{--bg:#141210;--bg-elev:#1e1b18;--bg-muted:#282420;--border:#302b26;--text:#f3efe9;--muted:#aba297;--scrim:rgba(8,7,6,.78)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-sans);line-height:1.55}
.shell{max-width:1240px;margin:0 auto;padding:40px 20px 72px}
.eyebrow{margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--accent)}
h1{margin:0 0 10px;font-family:var(--font-serif);font-size:clamp(2rem,4vw,3rem);line-height:1.12}
.bio{margin:0 0 22px;max-width:68ch;color:var(--muted);font-size:1.04rem}
.cover{margin:0 0 28px;border-radius:16px;overflow:hidden;border:1px solid var(--border);max-height:380px}
.cover img{width:100%;height:100%;object-fit:cover;display:block}
.filters{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:26px}
.pill{border:1px solid var(--border);background:var(--bg-elev);color:var(--text);padding:7px 14px;border-radius:999px;font-size:13px;cursor:pointer}
.pill.is-active{background:var(--accent);border-color:var(--accent);color:#fff}
.grid{display:grid;gap:22px}
.grid[data-layout="editorial"]{grid-template-columns:repeat(12,minmax(0,1fr))}
.grid[data-layout="editorial"] .card{grid-column:span 6}
.grid[data-layout="editorial"] .card:first-child{grid-column:span 12}
.grid[data-layout="gallery"]{grid-template-columns:repeat(3,minmax(0,1fr))}
.grid[data-layout="minimal"]{grid-template-columns:1fr;gap:12px}
.grid[data-layout="cinematic"]{grid-template-columns:1fr;gap:28px}
.card{background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column;transition:transform .16s ease,border-color .16s ease}
.card:hover{transform:translateY(-2px);border-color:var(--accent)}
.card--minimal{flex-direction:row;align-items:center;justify-content:space-between;padding:18px 20px;gap:16px}
.visual{background:var(--bg-muted);overflow:hidden}
.visual img{width:100%;height:260px;object-fit:cover;display:block}
.grid[data-layout="cinematic"] .visual img,.grid[data-layout="editorial"] .card:first-child .visual img{height:400px}
.visual-text{padding:22px;font-family:var(--font-serif);font-size:1rem;min-height:170px}
.visual-audio{padding:24px;display:flex;align-items:center;gap:12px;min-height:140px}
.bars{display:flex;align-items:center;gap:3px;height:44px;flex:1}
.bars span{flex:1;background:var(--accent);border-radius:2px;opacity:.78}
.body{padding:18px 20px}
.meta{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px}
.title{margin:0 0 6px;font-family:var(--font-serif);font-size:1.25rem}
.desc{margin:0;color:var(--muted);font-size:.94rem}
.lb{position:fixed;inset:0;display:none;place-items:center;padding:20px;background:var(--scrim);z-index:50}
.lb.is-open{display:grid}
.lb-box{width:min(920px,100%);max-height:90vh;overflow:auto;background:var(--bg-elev);border:1px solid var(--border);border-radius:16px;padding:22px}
.lb-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:16px}
.lb-img{max-width:100%;max-height:62vh;margin:0 auto;display:block;border-radius:10px;cursor:zoom-in}
.lb-img.zoomed{max-height:none;width:100%;cursor:zoom-out}
.poem{max-width:60ch;margin:0 auto;padding:24px;background:var(--bg);border:1px solid var(--border);border-radius:12px;font-family:var(--font-serif);font-size:1.08rem}
.audio-box{padding:24px;background:var(--bg);border:1px solid var(--border);border-radius:12px}
.audio-box audio{width:100%;margin-top:12px}
.btn{border:1px solid var(--border);background:var(--bg-elev);color:var(--text);padding:7px 13px;border-radius:8px;cursor:pointer}
.btn:disabled{opacity:.4;cursor:default}
@media(max-width:768px){.grid[data-layout="editorial"] .card,.grid[data-layout="gallery"]{grid-column:span 12;grid-template-columns:1fr}.card--minimal{flex-direction:column;align-items:flex-start}}
</style>
</head>
<body>
<main class="shell">
  <p class="eyebrow">Standalone Portfolio</p>
  <h1>${escapeHtml(meta.title || 'Creative Portfolio')}</h1>
  <p class="bio">${escapeHtml(meta.bio || '')}</p>
  ${coverSrc ? `<figure class="cover"><img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(coverItem.title)}"></figure>` : ''}
  <div id="filters" class="filters"></div>
  <div id="grid" class="grid" data-layout="${escapeHtml(layoutId)}"></div>
</main>
<div id="lb" class="lb" aria-hidden="true"></div>
<script>
const DATA = ${safeJson};
let activeCol = 'all';
let visible = DATA.items.slice();
const colMap = new Map(DATA.collections.map(c => [c.id, c.name]));
const gridEl = document.getElementById('grid');
const filtersEl = document.getElementById('filters');
const lbEl = document.getElementById('lb');

function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function renderFilters(){
  const btns = ['<button class="pill '+(activeCol==='all'?'is-active':'')+'" data-col="all">All Works ('+DATA.items.length+')</button>'];
  DATA.collections.forEach(c => {
    const count = DATA.items.filter(i => i.collectionId === c.id).length;
    if(!count) return;
    btns.push('<button class="pill '+(activeCol===c.id?'is-active':'')+'" data-col="'+esc(c.id)+'">'+esc(c.name)+' ('+count+')</button>');
  });
  filtersEl.innerHTML = btns.join('');
}
function renderGrid(){
  visible = activeCol === 'all' ? DATA.items : DATA.items.filter(i => i.collectionId === activeCol);
  gridEl.innerHTML = visible.map((it, idx) => {
    const colName = colMap.get(it.collectionId) || 'Work';
    if(DATA.meta.layoutId === 'minimal'){
      return '<article class="card card--minimal" data-idx="'+idx+'"><div><div class="meta">'+esc(colName)+' · '+esc(it.kind)+'</div><h2 class="title">'+esc(it.title)+'</h2><p class="desc">'+esc(it.description)+'</p></div><span>Open →</span></article>';
    }
    let visual = '';
    if(it.kind === 'image' && it.mediaUrl){
      visual = '<div class="visual"><img src="'+esc(it.mediaUrl)+'" alt="'+esc(it.title)+'"></div>';
    } else if(it.kind === 'audio'){
      const peaks = (it.metadata && it.metadata.peaks) || [0.3,0.7,0.5,0.9,0.4,0.6,0.8,0.5];
      visual = '<div class="visual visual-audio"><strong>▶</strong><div class="bars">'+peaks.slice(0,24).map(p=>'<span style="height:'+Math.max(16,Math.round(p*100))+'%"></span>').join('')+'</div><span>'+esc(it.durationLabel)+'</span></div>';
    } else {
      visual = '<div class="visual visual-text">'+(it.textHtml || '<p>'+esc(it.description)+'</p>')+'</div>';
    }
    return '<article class="card" data-idx="'+idx+'">'+visual+'<div class="body"><div class="meta">'+esc(colName)+' · '+esc(it.kind)+'</div><h2 class="title">'+esc(it.title)+'</h2><p class="desc">'+esc(it.description)+'</p></div></article>';
  }).join('');
}
function openLb(idx){
  const it = visible[idx];
  if(!it) return;
  let stage = '';
  if(it.kind === 'image' && it.mediaUrl){
    stage = '<img id="lb-img" class="lb-img" src="'+esc(it.mediaUrl)+'" alt="'+esc(it.title)+'">';
  } else if(it.kind === 'audio'){
    stage = '<div class="audio-box"><strong>'+esc(it.title)+'</strong> ('+esc(it.durationLabel)+')<audio controls src="'+esc(it.mediaUrl)+'"></audio></div>';
  } else if(it.kind === 'pdf' && it.mediaUrl){
    stage = '<iframe style="width:100%;height:56vh;border:1px solid var(--border);border-radius:10px" src="'+esc(it.mediaUrl)+'"></iframe><div class="poem" style="margin-top:12px">'+(it.textHtml||'')+'</div>';
  } else {
    stage = '<div class="poem">'+(it.textHtml || '<p>'+esc(it.description)+'</p>')+'</div>';
  }
  lbEl.innerHTML = '<div class="lb-box"><div class="lb-head"><span>'+esc(colMap.get(it.collectionId)||'Work')+' ('+(idx+1)+'/'+visible.length+')</span><div><button class="btn" id="lb-prev" '+(idx<=0?'disabled':'')+'>← Prev</button> <button class="btn" id="lb-next" '+(idx>=visible.length-1?'disabled':'')+'>Next →</button> <button class="btn" id="lb-close">Close ×</button></div></div>'+stage+'<h2 class="title" style="margin-top:16px">'+esc(it.title)+'</h2><p class="desc">'+esc(it.description)+'</p></div>';
  lbEl.classList.add('is-open');
  lbEl.setAttribute('aria-hidden','false');
  const img = document.getElementById('lb-img');
  if(img) img.addEventListener('click',()=>img.classList.toggle('zoomed'));
  document.getElementById('lb-close').addEventListener('click',closeLb);
  document.getElementById('lb-prev').addEventListener('click',()=>openLb(idx-1));
  document.getElementById('lb-next').addEventListener('click',()=>openLb(idx+1));
}
function closeLb(){
  const a = lbEl.querySelector('audio');
  if(a){try{a.pause();}catch{}}
  lbEl.classList.remove('is-open');
  lbEl.setAttribute('aria-hidden','true');
  lbEl.innerHTML = '';
}
filtersEl.addEventListener('click',e=>{const b=e.target.closest('[data-col]');if(!b)return;activeCol=b.dataset.col;renderFilters();renderGrid();});
gridEl.addEventListener('click',e=>{const c=e.target.closest('[data-idx]');if(!c)return;openLb(Number(c.dataset.idx));});
lbEl.addEventListener('click',e=>{if(e.target===lbEl)closeLb();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeLb();});
renderFilters();
renderGrid();
</script>
</body>
</html>`;
}

export function createExporter({ store, modalEl, onNotify } = {}) {
  const modal = modalEl || document.getElementById('export-modal-root');

  async function buildMediaMap(items) {
    const map = {};
    for (const item of items) {
      if (item.blob instanceof Blob) {
        map[item.id] = await blobToDataUrl(item.blob);
      } else if (item.dataUrl) {
        map[item.id] = item.dataUrl;
      } else if (item.thumbnailUrl) {
        map[item.id] = item.thumbnailUrl;
      }
    }
    return map;
  }

  async function downloadStandaloneHtml() {
    const state = store.getState();
    const mediaMap = await buildMediaMap(state.items);
    const html = buildStandaloneHtml(state, mediaMap);
    const fileName = `${slugify(state.meta.title || 'creative-portfolio')}.html`;
    triggerDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), fileName);
    onNotify?.(`Downloaded standalone portfolio (${fileName}).`, 'success');
  }

  async function downloadZipBundle() {
    const state = store.getState();
    const mediaMap = await buildMediaMap(state.items);
    const html = buildStandaloneHtml(state, mediaMap);
    const entries = [
      { name: 'index.html', bytes: html },
      {
        name: 'portfolio.json',
        bytes: JSON.stringify(
          {
            meta: state.meta,
            collections: state.collections,
            items: state.items.map(({ blob, ...rest }) => ({ ...rest, dataUrl: mediaMap[rest.id] || rest.dataUrl || '' })),
          },
          null,
          2
        ),
      },
    ];

    for (const item of state.items) {
      if (item.blob instanceof Blob) {
        const ab = await item.blob.arrayBuffer();
        entries.push({ name: `assets/${item.fileName}`, bytes: new Uint8Array(ab) });
      } else if (item.textContent) {
        entries.push({ name: `assets/${item.fileName}`, bytes: item.textContent });
      }
    }

    const zipBlob = buildZipBlob(entries);
    const fileName = `${slugify(state.meta.title || 'creative-portfolio')}-bundle.zip`;
    triggerDownload(zipBlob, fileName);
    onNotify?.(`Downloaded portable ZIP bundle (${fileName}).`, 'success');
  }

  async function downloadJsonBackup() {
    const payload = await store.exportSyncPayload();
    const fileName = `${slugify(payload.meta?.title || 'folio')}-backup.json`;
    triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), fileName);
    onNotify?.('JSON backup downloaded.', 'success');
  }

  async function importJsonFile(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await store.replaceStateFromBackup(parsed);
      onNotify?.('Portfolio restored from JSON backup.', 'success');
      closeModal();
    } catch (err) {
      onNotify?.(`Could not import backup: ${err.message}`, 'error');
    }
  }

  function getPublicShareUrl() {
    const state = store.getState();
    // Create an isolated, self-contained snapshot payload for the read-only URL hash
    const compactSnapshot = {
      meta: {
        title: state.meta.title,
        bio: state.meta.bio,
        layoutId: state.meta.layoutId,
        theme: state.meta.theme,
        accentId: state.meta.accentId,
        accentColor: state.meta.accentColor,
        coverItemId: state.meta.coverItemId,
      },
      collections: state.collections.map((c) => ({
        id: c.id,
        name: c.name,
        color: c.color,
        order: c.order,
      })),
      items: state.items.map((i) => ({
        id: i.id,
        title: i.title,
        collectionId: i.collectionId,
        kind: i.kind,
        fileName: i.fileName,
        sizeBytes: i.sizeBytes,
        description: i.description,
        metadata: i.metadata,
        textContent: i.textContent,
        // Keep thumbnails only if modest size so URL remains portable
        thumbnailUrl: i.thumbnailUrl && i.thumbnailUrl.length <= 24000 ? i.thumbnailUrl : '',
        order: i.order,
        isSample: i.isSample,
        createdAt: i.createdAt,
      })),
    };
    const encoded = utf8ToBase64Url(JSON.stringify(compactSnapshot));
    const base = `${window.location.origin}${window.location.pathname}`;
    if (encoded.length < 28000) {
      return `${base}#public=${encoded}`;
    }
    return `${base}?view=public`;
  }

  function renderModal() {
    if (!modal) return;
    const state = store.getState();
    const shareUrl = getPublicShareUrl();
    modal.innerHTML = `
      <div class="modal__backdrop" data-action="close-export"></div>
      <div class="modal__dialog" role="document">
        <header class="modal__header">
          <div>
            <h2 class="modal__title">Share &amp; Export Portfolio</h2>
            <p class="modal__subtitle">100% offline, self-contained exports — zero servers, zero accounts, zero uploads.</p>
          </div>
          <button type="button" class="icon-close-btn" data-action="close-export" aria-label="Close export modal">×</button>
        </header>
        <div class="modal__body">
          <div class="export-cards">
            <div class="export-card">
              <h3>Single-File Standalone HTML</h3>
              <p>Packages all ${state.items.length} works, images, audio players, poems, and your active <strong>${escapeHtml(state.meta.layoutId)}</strong> layout into one portable <code>.html</code> file that opens anywhere offline.</p>
              <button type="button" class="btn-primary" data-action="export-html">Download Standalone .html</button>
            </div>
            <div class="export-card">
              <h3>Portable ZIP Archive</h3>
              <p>Creates a self-contained <code>.zip</code> folder with <code>index.html</code>, raw asset files, and metadata — ready to send instead of scattered attachments.</p>
              <button type="button" class="btn-secondary" data-action="export-zip">Download .zip Bundle</button>
            </div>
            <div class="export-card">
              <h3>Read-Only Public View Link</h3>
              <p>Opens an isolated, read-only public presentation of this folio without Studio controls or sync access.</p>
              <div class="export-link-row">
                <input type="text" class="input-field input-field--compact" readonly value="${escapeHtml(shareUrl)}" aria-label="Public read-only share URL">
                <button type="button" class="btn-secondary btn-sm" data-action="share-link">Copy Link</button>
                <a class="btn-secondary btn-sm" href="${escapeHtml(shareUrl)}" target="_blank" rel="noopener">Preview</a>
              </div>
            </div>
            <div class="export-card">
              <h3>Local JSON Backup &amp; Restore</h3>
              <p>Save a complete local snapshot or restore a previous backup directly on this device.</p>
              <div class="export-backup-row">
                <button type="button" class="btn-secondary btn-sm" data-action="export-json">Export JSON Backup</button>
                <label class="btn-secondary btn-sm file-label-btn">
                  Restore JSON…
                  <input type="file" accept="application/json,.json" data-action="import-json" hidden>
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function openModal() {
    if (!modal) return;
    renderModal();
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeModal() {
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  }

  return {
    openModal,
    closeModal,
    downloadStandaloneHtml,
    downloadZipBundle,
    downloadJsonBackup,
    importJsonFile,
    getPublicShareUrl,
  };
}
