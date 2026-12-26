import {
  LAYOUT_OPTIONS,
  escapeHtml,
  formatBytes,
  formatDate,
  formatDuration,
  renderMarkdownSafe,
} from '../../shared/schema.js';
import { getItemMediaUrl } from '../../shared/storage.js';

function drawWaveform(canvas, peaks = [], progress = 0, accentColor = '#c45d3e') {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 320;
  const h = canvas.clientHeight || 64;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const bars = Array.isArray(peaks) && peaks.length ? peaks : new Array(36).fill(0.45);
  const gap = 3;
  const barW = Math.max(2, (w - gap * (bars.length - 1)) / bars.length);
  const playedIdx = Math.floor(progress * bars.length);
  const styles = getComputedStyle(document.documentElement);
  const mutedColor = styles.getPropertyValue('--border-strong').trim() || '#a39a8e';

  bars.forEach((amp, i) => {
    const clamped = Math.max(0.12, Math.min(1, Number(amp) || 0.3));
    const barH = Math.max(6, clamped * (h - 10));
    const x = i * (barW + gap);
    const y = (h - barH) / 2;
    ctx.fillStyle = i <= playedIdx && progress > 0 ? accentColor : mutedColor;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, barW, barH, 2);
    } else {
      ctx.rect(x, y, barW, barH);
    }
    ctx.fill();
  });
  ctx.restore();
}

export function createPortfolioView({
  store,
  showcaseEl,
  lightboxEl,
  onEditStudio,
  onOpenExport,
  onNotify,
} = {}) {
  const root = showcaseEl || document.getElementById('showcase-root');
  const lightbox = lightboxEl || document.getElementById('lightbox-root');

  let activeFilter = 'all';
  let currentState = null;
  let currentIsPublic = false;
  let openPieceId = null;
  let activeAudio = null;
  let zoomed = false;

  function stopAudio() {
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch {}
      activeAudio = null;
    }
  }

  function getVisibleItems(state = currentState) {
    if (!state) return [];
    if (activeFilter === 'all') return state.items;
    return state.items.filter((i) => i.collectionId === activeFilter);
  }

  function getCollectionName(state, colId) {
    return state?.collections?.find((c) => c.id === colId)?.name || 'Selected Work';
  }

  function getCollectionColor(state, colId) {
    return state?.collections?.find((c) => c.id === colId)?.color || state?.meta?.accentColor || '#c45d3e';
  }

  function renderCard(item, index, state, layoutId) {
    const colName = getCollectionName(state, item.collectionId);
    const colColor = getCollectionColor(state, item.collectionId);
    const num = String(index + 1).padStart(2, '0');

    let visualHtml = '';
    if (item.kind === 'image') {
      const src = getItemMediaUrl(item) || item.thumbnailUrl;
      visualHtml = src
        ? `<div class="work-card__visual work-card__visual--image">
            <img src="${escapeHtml(src)}" alt="${escapeHtml(item.title)}">
          </div>`
        : `<div class="work-card__visual work-card__visual--placeholder"><span>Image</span></div>`;
    } else if (item.kind === 'audio') {
      const peaks = Array.isArray(item.metadata?.peaks) ? item.metadata.peaks : [];
      const dur = formatDuration(item.metadata?.duration || 0);
      visualHtml = `
        <div class="work-card__visual work-card__visual--audio">
          <div class="work-audio-preview">
            <span class="work-audio-play-icon" aria-hidden="true">▶</span>
            <div class="work-audio-bars" aria-hidden="true">
              ${(peaks.length ? peaks.filter((_, i) => i % 2 === 0).slice(0, 24) : [0.3, 0.6, 0.8, 0.5, 0.9, 0.4, 0.7, 0.5, 0.6, 0.4])
                .map((p) => `<span style="height:${Math.max(18, Math.round(p * 100))}%"></span>`)
                .join('')}
            </div>
            <span class="work-audio-dur">${escapeHtml(dur)}</span>
          </div>
        </div>
      `;
    } else if (item.kind === 'pdf') {
      const pages = item.metadata?.pageCount || 1;
      const excerpt = (item.textContent || item.metadata?.excerpt || '').slice(0, 180);
      visualHtml = `
        <div class="work-card__visual work-card__visual--pdf">
          <span class="work-doc-tag">PDF FOLIO · ${pages} ${pages === 1 ? 'PAGE' : 'PAGES'}</span>
          <p class="work-doc-excerpt">${escapeHtml(excerpt || item.description)}</p>
        </div>
      `;
    } else {
      const lines = (item.textContent || '').split('\n').slice(0, layoutId === 'cinematic' ? 8 : 5).join('\n');
      visualHtml = `
        <div class="work-card__visual work-card__visual--text">
          <div class="work-poem-excerpt">${renderMarkdownSafe(lines || item.description)}</div>
        </div>
      `;
    }

    if (layoutId === 'minimal') {
      return `
        <article class="work-card work-card--minimal" data-open-piece="${escapeHtml(item.id)}" tabindex="0" role="button" aria-label="Open ${escapeHtml(item.title)}">
          <span class="work-card__index">${num}</span>
          <div class="work-card__minimal-main">
            <div class="work-card__meta-row">
              <span class="work-card__col-pill" style="--col-dot:${escapeHtml(colColor)}">${escapeHtml(colName)}</span>
              <span class="work-card__kind">${escapeHtml(item.kind)}</span>
              ${item.isSample ? '<span class="sample-pill">Sample</span>' : ''}
            </div>
            <h3 class="work-card__title">${escapeHtml(item.title)}</h3>
            <p class="work-card__desc">${escapeHtml(item.description)}</p>
          </div>
          <span class="work-card__open-hint">Open →</span>
        </article>
      `;
    }

    return `
      <article class="work-card work-card--${escapeHtml(layoutId)} ${index === 0 && layoutId === 'editorial' ? 'work-card--featured' : ''}" data-open-piece="${escapeHtml(item.id)}" tabindex="0" role="button" aria-label="Open ${escapeHtml(item.title)}">
        ${visualHtml}
        <div class="work-card__content">
          <div class="work-card__meta-row">
            <span class="work-card__col-pill" style="--col-dot:${escapeHtml(colColor)}">${escapeHtml(colName)}</span>
            <span class="work-card__kind">${escapeHtml(item.kind)}</span>
            ${item.isSample ? '<span class="sample-pill">Sample</span>' : ''}
          </div>
          <h3 class="work-card__title">${escapeHtml(item.title)}</h3>
          <p class="work-card__desc">${escapeHtml(item.description)}</p>
        </div>
      </article>
    `;
  }

  function renderLightbox(pieceId) {
    if (!lightbox || !currentState) return;
    const visible = getVisibleItems(currentState);
    const item = visible.find((i) => i.id === pieceId) || currentState.items.find((i) => i.id === pieceId);
    if (!item) {
      closeLightbox();
      return;
    }

    stopAudio();
    zoomed = false;
    openPieceId = item.id;
    const idx = visible.findIndex((i) => i.id === item.id);
    const prevItem = idx > 0 ? visible[idx - 1] : null;
    const nextItem = idx >= 0 && idx < visible.length - 1 ? visible[idx + 1] : null;
    const colName = getCollectionName(currentState, item.collectionId);
    const mediaUrl = getItemMediaUrl(item);

    let stageHtml = '';
    if (item.kind === 'image') {
      const src = mediaUrl || item.thumbnailUrl;
      const swatches = (item.metadata?.palette || [])
        .map((hex, i) => {
          const label = item.metadata?.paletteNames?.[i] || hex;
          return `<span class="palette-chip"><i style="background:${escapeHtml(hex)}"></i>${escapeHtml(label)}</span>`;
        })
        .join('');
      stageHtml = `
        <div class="lightbox__stage lightbox__stage--image">
          <img id="lightbox-img" class="lightbox__img" src="${escapeHtml(src)}" alt="${escapeHtml(item.title)}">
          <div class="lightbox__img-bar">
            <button type="button" class="btn-secondary btn-sm" data-lightbox-zoom>Toggle Zoom</button>
            ${item.metadata?.width ? `<span class="lightbox__spec">${item.metadata.width} × ${item.metadata.height} px</span>` : ''}
            <div class="palette-row">${swatches}</div>
          </div>
        </div>
      `;
    } else if (item.kind === 'audio') {
      const dur = formatDuration(item.metadata?.duration || 0);
      stageHtml = `
        <div class="lightbox__stage lightbox__stage--audio">
          <div class="audio-player" id="lightbox-audio-player">
            <canvas id="lightbox-waveform" class="audio-player__canvas" width="560" height="84" aria-label="Audio waveform — click to seek"></canvas>
            <div class="audio-player__controls">
              <button type="button" class="btn-primary audio-play-btn" id="lightbox-audio-toggle">Play</button>
              <span class="audio-time" id="lightbox-audio-time">0:00 / ${escapeHtml(dur)}</span>
              <button type="button" class="btn-secondary btn-sm" id="lightbox-audio-mute">Mute</button>
            </div>
            <audio id="lightbox-audio-el" preload="metadata" src="${escapeHtml(mediaUrl)}"></audio>
          </div>
        </div>
      `;
    } else if (item.kind === 'pdf') {
      const pages = item.metadata?.pageCount || 1;
      stageHtml = `
        <div class="lightbox__stage lightbox__stage--pdf">
          <div class="pdf-viewer-box">
            <div class="pdf-viewer-box__head">
              <span class="badge">PDF · ${pages} ${pages === 1 ? 'page' : 'pages'}</span>
              ${mediaUrl ? `<a class="btn-secondary btn-sm" href="${escapeHtml(mediaUrl)}" download="${escapeHtml(item.fileName)}">Download PDF</a>` : ''}
            </div>
            ${mediaUrl ? `<iframe class="pdf-viewer-frame" src="${escapeHtml(mediaUrl)}" title="${escapeHtml(item.title)}"></iframe>` : ''}
            ${item.textContent ? `<div class="pdf-viewer-excerpt">${renderMarkdownSafe(item.textContent)}</div>` : ''}
          </div>
        </div>
      `;
    } else {
      stageHtml = `
        <div class="lightbox__stage lightbox__stage--text">
          <div class="poem-sheet">
            ${renderMarkdownSafe(item.textContent || item.description)}
          </div>
        </div>
      `;
    }

    lightbox.innerHTML = `
      <div class="lightbox__backdrop" data-lightbox-close></div>
      <div class="lightbox__dialog" role="document">
        <header class="lightbox__header">
          <div class="lightbox__meta-head">
            <span class="badge">${escapeHtml(colName)}</span>
            ${item.isSample ? '<span class="sample-pill">Sample Work</span>' : ''}
            <span class="lightbox__counter">${idx >= 0 ? `${idx + 1} / ${visible.length}` : ''}</span>
          </div>
          <div class="lightbox__nav-actions">
            <button type="button" class="btn-secondary btn-sm" data-lightbox-prev ${prevItem ? `data-target-id="${escapeHtml(prevItem.id)}"` : 'disabled'}>← Prev</button>
            <button type="button" class="btn-secondary btn-sm" data-lightbox-next ${nextItem ? `data-target-id="${escapeHtml(nextItem.id)}"` : 'disabled'}>Next →</button>
            <button type="button" class="icon-close-btn" data-lightbox-close aria-label="Close work viewer">×</button>
          </div>
        </header>
        <div class="lightbox__body">
          ${stageHtml}
          <footer class="lightbox__caption">
            <h2 class="lightbox__title">${escapeHtml(item.title)}</h2>
            <p class="lightbox__desc">${escapeHtml(item.description)}</p>
            <div class="lightbox__footnote">
              <span>${escapeHtml(item.fileName)}</span>
              <span>${escapeHtml(formatBytes(item.sizeBytes))}</span>
              <span>${escapeHtml(formatDate(item.createdAt))}</span>
            </div>
          </footer>
        </div>
      </div>
    `;

    lightbox.classList.add('is-open');
    lightbox.setAttribute('aria-hidden', 'false');

    // Bind audio player if audio item
    if (item.kind === 'audio') {
      const audioEl = lightbox.querySelector('#lightbox-audio-el');
      const canvas = lightbox.querySelector('#lightbox-waveform');
      const playBtn = lightbox.querySelector('#lightbox-audio-toggle');
      const muteBtn = lightbox.querySelector('#lightbox-audio-mute');
      const timeEl = lightbox.querySelector('#lightbox-audio-time');
      const peaks = item.metadata?.peaks || [];
      const accent = currentState.meta?.accentColor || '#c45d3e';

      drawWaveform(canvas, peaks, 0, accent);

      if (audioEl) {
        activeAudio = audioEl;
        const updateUi = () => {
          const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0
            ? audioEl.duration
            : (item.metadata?.duration || 0);
          const prog = dur > 0 ? audioEl.currentTime / dur : 0;
          drawWaveform(canvas, peaks, prog, accent);
          if (timeEl) timeEl.textContent = `${formatDuration(audioEl.currentTime)} / ${formatDuration(dur)}`;
          if (playBtn) playBtn.textContent = audioEl.paused ? 'Play' : 'Pause';
        };
        audioEl.addEventListener('timeupdate', updateUi);
        audioEl.addEventListener('loadedmetadata', updateUi);
        audioEl.addEventListener('ended', updateUi);
        audioEl.addEventListener('play', updateUi);
        audioEl.addEventListener('pause', updateUi);

        playBtn?.addEventListener('click', () => {
          if (audioEl.paused) {
            audioEl.play().catch(() => onNotify?.('Audio playback requires a supported audio file.', 'info'));
          } else {
            audioEl.pause();
          }
        });
        muteBtn?.addEventListener('click', () => {
          audioEl.muted = !audioEl.muted;
          muteBtn.textContent = audioEl.muted ? 'Unmute' : 'Mute';
        });
        canvas?.addEventListener('click', (event) => {
          const rect = canvas.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
          const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 0;
          if (dur > 0) audioEl.currentTime = ratio * dur;
          drawWaveform(canvas, peaks, ratio, accent);
        });
      }
    }
  }

  function closeLightbox() {
    stopAudio();
    openPieceId = null;
    if (!lightbox) return;
    lightbox.classList.remove('is-open');
    lightbox.setAttribute('aria-hidden', 'true');
    lightbox.innerHTML = '';
  }

  function openPiece(id) {
    if (!currentState) currentState = store?.getState?.();
    renderLightbox(id);
  }

  function setFilter(collectionId = 'all') {
    activeFilter = collectionId || 'all';
    if (currentState) render(currentState, { isPublicMode: currentIsPublic });
  }

  function bindEvents() {
    if (root && root.dataset.showcaseBound !== 'true') {
      root.dataset.showcaseBound = 'true';
      root.addEventListener('click', (event) => {
        const card = event.target.closest('[data-open-piece]');
        if (card) {
          openPiece(card.dataset.openPiece);
          return;
        }
        if (event.target.closest('[data-showcase-edit]')) {
          onEditStudio?.();
          return;
        }
        if (event.target.closest('[data-showcase-export]')) {
          onOpenExport?.();
        }
      });

      root.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          const card = event.target.closest('[data-open-piece]');
          if (card) {
            event.preventDefault();
            openPiece(card.dataset.openPiece);
          }
        }
      });
    }

    if (lightbox && lightbox.dataset.lightboxBound !== 'true') {
      lightbox.dataset.lightboxBound = 'true';
      lightbox.addEventListener('click', (event) => {
        if (event.target.closest('[data-lightbox-close]')) {
          closeLightbox();
          return;
        }
        const prevBtn = event.target.closest('[data-lightbox-prev]');
        if (prevBtn?.dataset.targetId) {
          renderLightbox(prevBtn.dataset.targetId);
          return;
        }
        const nextBtn = event.target.closest('[data-lightbox-next]');
        if (nextBtn?.dataset.targetId) {
          renderLightbox(nextBtn.dataset.targetId);
          return;
        }
        if (event.target.closest('[data-lightbox-zoom]')) {
          zoomed = !zoomed;
          lightbox.querySelector('#lightbox-img')?.classList.toggle('is-zoomed', zoomed);
        }
      });

      document.addEventListener('keydown', (event) => {
        if (!openPieceId) return;
        if (event.key === 'ArrowLeft') {
          const targetId = lightbox.querySelector('[data-lightbox-prev]')?.dataset.targetId;
          if (targetId) renderLightbox(targetId);
        } else if (event.key === 'ArrowRight') {
          const targetId = lightbox.querySelector('[data-lightbox-next]')?.dataset.targetId;
          if (targetId) renderLightbox(targetId);
        }
      });
    }
  }

  function render(state, { isPublicMode = false } = {}) {
    if (!root || !state) return;
    currentState = state;
    currentIsPublic = Boolean(isPublicMode);
    bindEvents();

    const layoutId = LAYOUT_OPTIONS.some((l) => l.id === state.meta?.layoutId)
      ? state.meta.layoutId
      : 'editorial';
    root.dataset.layout = layoutId;

    const heroTitle = root.querySelector('#showcase-hero-title');
    const heroBio = root.querySelector('#showcase-hero-bio');
    if (heroTitle) heroTitle.textContent = state.meta?.title || 'Creative Portfolio';
    if (heroBio) heroBio.textContent = state.meta?.bio || '';

    // Cover image plate + Showcase toolbar (layout switcher only in non-public mode; read-only badge in public mode)
    const heroEl = root.querySelector('.showcase-hero');
    if (heroEl) {
      let coverBanner = heroEl.querySelector('#showcase-cover-banner');
      const coverItem = state.items.find((i) => i.id === state.meta?.coverItemId && i.kind === 'image');
      const coverSrc = coverItem ? (getItemMediaUrl(coverItem) || coverItem.thumbnailUrl) : '';
      if (coverSrc) {
        if (!coverBanner) {
          coverBanner = document.createElement('figure');
          coverBanner.id = 'showcase-cover-banner';
          coverBanner.className = 'showcase-cover';
          heroEl.append(coverBanner);
        }
        coverBanner.innerHTML = `<img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(coverItem.title)}">`;
      } else if (coverBanner) {
        coverBanner.remove();
      }

      let toolbar = heroEl.querySelector('#showcase-mode-bar');
      if (!toolbar) {
        toolbar = document.createElement('div');
        toolbar.id = 'showcase-mode-bar';
        toolbar.className = 'showcase-mode-bar';
        heroEl.append(toolbar);
      }
      if (isPublicMode) {
        toolbar.innerHTML = `<span class="badge">Public Read-Only Folio</span>`;
      } else {
        toolbar.innerHTML = `
          <div class="showcase-layout-switcher" role="group" aria-label="Switch showcase layout">
            ${LAYOUT_OPTIONS.map(
              (l) => `
              <button
                type="button"
                class="filter-pill ${l.id === layoutId ? 'is-active' : ''}"
                data-layout-choice="${escapeHtml(l.id)}"
                aria-pressed="${String(l.id === layoutId)}"
              >${escapeHtml(l.name)}</button>`
            ).join('')}
          </div>
          <div class="showcase-quick-actions">
            <button type="button" class="btn-secondary btn-sm" data-showcase-edit>Edit in Studio</button>
            <button type="button" class="btn-primary btn-sm" data-showcase-export>Share / Export</button>
          </div>
        `;
      }
    }

    // Collection filter pills
    const filterBar = root.querySelector('#showcase-filters');
    if (filterBar) {
      if (activeFilter !== 'all' && !state.collections.some((c) => c.id === activeFilter)) {
        activeFilter = 'all';
      }
      const counts = new Map();
      for (const item of state.items) {
        counts.set(item.collectionId, (counts.get(item.collectionId) || 0) + 1);
      }
      filterBar.innerHTML = [
        `<button type="button" class="filter-pill ${activeFilter === 'all' ? 'is-active' : ''}" role="tab" aria-selected="${String(activeFilter === 'all')}" data-action="filter-collection" data-collection-id="all">All Works (${state.items.length})</button>`,
        ...state.collections
          .filter((c) => (counts.get(c.id) || 0) > 0)
          .map(
            (c) => `
            <button
              type="button"
              class="filter-pill ${activeFilter === c.id ? 'is-active' : ''}"
              role="tab"
              aria-selected="${String(activeFilter === c.id)}"
              data-action="filter-collection"
              data-collection-id="${escapeHtml(c.id)}"
            >
              <span class="filter-pill__dot" style="background:${escapeHtml(c.color)}"></span>
              ${escapeHtml(c.name)} (${counts.get(c.id) || 0})
            </button>`
          ),
      ].join('');
    }

    // Works grid
    const grid = root.querySelector('#showcase-grid');
    if (grid) {
      const visible = getVisibleItems(state);
      if (visible.length === 0) {
        grid.innerHTML = `
          <div class="showcase-empty">
            <h2>No works in this view yet</h2>
            <p>${isPublicMode ? 'This portfolio does not contain items in this collection.' : 'Switch back to Studio to drop images, audio, poems, or PDFs.'}</p>
            ${!isPublicMode ? '<button type="button" class="btn-primary" data-showcase-edit>Go to Studio</button>' : ''}
          </div>
        `;
      } else {
        grid.innerHTML = visible.map((item, idx) => renderCard(item, idx, state, layoutId)).join('');
      }
    }
  }

  return {
    render,
    openPiece,
    closeLightbox,
    stopAudio,
    setFilter,
  };
}
