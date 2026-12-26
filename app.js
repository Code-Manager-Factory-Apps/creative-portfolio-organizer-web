import { LAYOUT_OPTIONS, ACCENT_PRESETS } from './shared/schema.js';
import { portfolioStore } from './shared/storage.js';
import { generateSeedPortfolio } from './shared/seedData.js';
import { initImporter } from './features/import/importer.js';
import { createPortfolioView } from './features/portfolio/portfolioView.js';
import { createExporter, parsePublicHash } from './features/export/exporter.js';
import { createP2PSync } from './features/sync/p2pSync.js';
import * as studioModule from './features/studio/studioView.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function notify(message, type = 'info') {
  const region = $('#toast-region');
  if (!region || !message) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.textContent = String(message);
  region.append(toast);
  window.setTimeout(() => toast.remove(), 3600);
}

function setMode(mode) {
  const app = $('#app');
  if (!app) return;
  app.dataset.mode = mode;
  $$('[data-mode-target]').forEach((el) => {
    const active = el.dataset.modeTarget === mode;
    el.classList.toggle('is-active', active);
    el.setAttribute('aria-pressed', String(active));
  });
}

function applyTheme(meta = {}) {
  const root = document.documentElement;
  const theme = meta.theme === 'dark' ? 'dark' : 'light';
  root.dataset.theme = theme;
  const preset = ACCENT_PRESETS.find((entry) => entry.hex === meta.accentColor || entry.id === meta.accentId);
  const color = meta.accentColor || preset?.hex || ACCENT_PRESETS[0]?.hex || '#a65b43';
  root.style.setProperty('--accent', color);
  root.style.setProperty('--accent-soft', `${color}26`);
  $$('[data-theme-choice]').forEach((el) => {
    const active = el.dataset.themeChoice === theme;
    el.classList.toggle('is-active', active);
    el.setAttribute('aria-pressed', String(active));
  });
  $$('[data-accent-choice]').forEach((el) => {
    const active = el.dataset.accentChoice === color || el.dataset.accentChoice === preset?.id;
    el.classList.toggle('is-active', active);
    el.setAttribute('aria-pressed', String(active));
  });
}

function bindButton(selector, handler) {
  $$(selector).forEach((el) => el.addEventListener('click', handler));
}

function bindKeyboard(lightbox, sync, exporter) {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      lightbox?.closeLightbox?.();
      sync?.closeDrawer?.();
      exporter?.closeModal?.();
    }
  });
}

async function startApp() {
  if (!$('#app')) return;
  await portfolioStore.init(generateSeedPortfolio);
  const studioEl = $('#studio-root');
  const showcaseEl = $('#showcase-root');
  const lightboxEl = $('#lightbox-root');
  const exportEl = $('#export-modal-root');
  const syncEl = $('#sync-drawer-root');
  const publicHash = parsePublicHash();
  if (publicHash) document.documentElement.dataset.public = 'true';

  let studio;
  let exporter;
  let sync;
  const portfolio = createPortfolioView({
    store: portfolioStore,
    showcaseEl,
    lightboxEl,
    onEditStudio: () => setMode('studio'),
    onOpenExport: () => exporter?.openModal(),
    onNotify: notify,
  });

  exporter = createExporter({ store: portfolioStore, modalEl: exportEl, onNotify: notify });
  sync = createP2PSync({
    store: portfolioStore,
    drawerEl: syncEl,
    onNotify: notify,
    onStatusChange(status) {
      const pill = $('#sync-status-pill');
      if (!pill) return;
      const label = typeof status === 'string' ? status : status?.label || status?.state || 'Offline';
      pill.textContent = label;
      pill.dataset.status = String(status?.state || status || 'offline').toLowerCase();
    },
  });

  const studioFactory = studioModule.createStudioView || studioModule.initStudioView;
  if (typeof studioFactory === 'function') {
    studio = studioFactory({
      store: portfolioStore,
      studioEl,
      onNotify: notify,
      onOpenExport: () => exporter.openModal(),
      onLayoutChange: (layoutId) => portfolioStore.updateMeta({ layoutId }),
      onOpenPiece: (id) => { setMode('showcase'); portfolio.openPiece(id); },
    });
  }

  const importer = initImporter({
    store: portfolioStore,
    dropOverlayEl: $('#import-drop-overlay'),
    onNotify: notify,
    onImported(items) {
      if (items?.length) notify(`${items.length} ${items.length === 1 ? 'piece' : 'pieces'} added to your portfolio.`, 'success');
      setMode('studio');
    },
  });

  const render = (state) => {
    applyTheme(state?.meta || {});
    const isPublicMode = Boolean(publicHash) || document.documentElement.dataset.public === 'true' || $('#app')?.dataset.mode === 'public';
    studio?.render?.(state);
    portfolio.render(state, { isPublicMode });
  };
  render(portfolioStore.getState());
  portfolioStore.subscribe((state) => render(state));

  bindButton('#nav-studio-btn, [data-mode-target="studio"]', () => setMode('studio'));
  bindButton('#nav-showcase-btn, [data-mode-target="showcase"]', () => setMode('showcase'));
  bindButton('#nav-sync-btn, [data-action="open-sync"]', () => sync.openDrawer());
  bindButton('#nav-export-btn, [data-action="open-export"]', () => exporter.openModal());
  bindButton('[data-action="close-sync"]', () => sync.closeDrawer());
  bindButton('[data-action="close-export"]', () => exporter.closeModal());
  bindButton('[data-action="create-room"]', () => sync.createRoom());
  bindButton('#sync-join-btn', () => sync.joinRoom($('#sync-join-input')?.value?.trim()));
  bindButton('[data-action="leave-room"]', () => sync.leaveRoom());
  bindButton('[data-action="open-import"]', () => importer.openFilePicker());
  bindButton('[data-action="open-folder-import"]', () => importer.openFolderPicker());
  bindButton('[data-action="export-html"]', () => exporter.downloadStandaloneHtml());
  bindButton('[data-action="export-zip"]', () => exporter.downloadZipBundle());
  bindButton('[data-action="export-json"]', () => exporter.downloadJsonBackup());
  bindButton('[data-action="share-link"]', async (event) => {
    const url = exporter.getPublicShareUrl();
    try { await navigator.clipboard.writeText(url); notify('Share link copied.', 'success'); }
    catch { window.prompt('Copy this share link:', url); }
    event.currentTarget?.classList.add('is-copied');
  });

  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-layout-choice], [data-theme-choice], [data-accent-choice], [data-action="filter-collection"], [data-action="clear-samples"], [data-action="restore-samples"], [data-action="unpair"]');
    if (!target) return;
    if (target.hasAttribute('data-layout-choice')) {
      const layoutId = target.dataset.layoutChoice;
      if (LAYOUT_OPTIONS.some((layout) => layout.id === layoutId)) portfolioStore.updateMeta({ layoutId });
    } else if (target.hasAttribute('data-theme-choice')) {
      portfolioStore.updateMeta({ theme: target.dataset.themeChoice });
    } else if (target.hasAttribute('data-accent-choice')) {
      const choice = target.dataset.accentChoice;
      const preset = ACCENT_PRESETS.find((entry) => entry.id === choice || entry.hex === choice);
      if (preset) portfolioStore.updateMeta({ accentId: preset.id, accentColor: preset.hex });
    } else if (target.dataset.action === 'filter-collection') {
      portfolio.setFilter(target.dataset.collectionId || 'all');
    } else if (target.dataset.action === 'clear-samples') {
      portfolioStore.clearSamples();
      notify('Sample works removed.', 'success');
    } else if (target.dataset.action === 'restore-samples') {
      portfolioStore.restoreSamples(generateSeedPortfolio);
      notify('Sample works restored.', 'success');
    } else if (target.dataset.action === 'unpair') {
      sync.unpairPeer(target.dataset.peerId);
    }
  });

  document.addEventListener('change', (event) => {
    const input = event.target;
    if (input.matches?.('[data-action="import-json"]')) {
      const file = input.files?.[0];
      if (file) exporter.importJsonFile(file).finally(() => { input.value = ''; });
    }
  });
  bindKeyboard(portfolio, sync, exporter);
  importer.renderImportZone($('#import-zone') || $('[data-import-zone]') || studioEl || $('#app'));
  if (publicHash) {
    setMode('public');
    render(portfolioStore.getState());
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => startApp().catch((error) => notify(`Could not start the portfolio: ${error.message}`, 'error')), { once: true });
  else startApp().catch((error) => notify(`Could not start the portfolio: ${error.message}`, 'error'));
}

export { startApp };
