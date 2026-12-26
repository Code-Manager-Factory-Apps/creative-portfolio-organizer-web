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

  // Sync desktop workspace tab buttons (both aria-selected and .is-active)
  $$('[data-mode-target]').forEach((el) => {
    const active = el.dataset.modeTarget === mode;
    el.classList.toggle('is-active', active);
    el.setAttribute('aria-selected', String(active));
    el.setAttribute('aria-pressed', String(active));
  });

  // Sync mobile bottom navigation active state
  $$('[data-mobile-action]').forEach((el) => {
    const action = el.dataset.mobileAction;
    const active = action === mode;
    el.classList.toggle('is-active', active);
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}

function applyTheme(meta = {}) {
  const root = document.documentElement;
  const theme = meta.theme === 'dark' ? 'dark' : 'light';
  root.dataset.theme = theme;
  const preset = ACCENT_PRESETS.find((entry) => entry.hex === meta.accentColor || entry.id === meta.accentId);
  const color = meta.accentColor || preset?.hex || ACCENT_PRESETS[0]?.hex || '#c45d3e';
  root.style.setProperty('--accent', color);
  root.style.setProperty('--accent-soft', `${color}26`);

  const themeMetaTag = $('meta[name="theme-color"]');
  if (themeMetaTag) themeMetaTag.setAttribute('content', theme === 'dark' ? '#141210' : '#faf8f5');

  $$('[data-theme-choice]').forEach((el) => {
    if (el.id === 'studio-theme-toggle-btn') {
      el.dataset.themeChoice = theme === 'dark' ? 'light' : 'dark';
      el.setAttribute('aria-pressed', String(theme === 'dark'));
      el.textContent = theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode';
      return;
    }
    const active = el.dataset.themeChoice === theme;
    el.classList.toggle('is-active', active);
    el.setAttribute('aria-pressed', String(active));
  });

  $$('[data-accent-choice]').forEach((el) => {
    const active = el.dataset.accentChoice === color || el.dataset.accentChoice === preset?.id;
    el.classList.toggle('is-active', active);
    el.setAttribute('aria-pressed', String(active));
  });

  const brandTitle = $('#brand-portfolio-title');
  if (brandTitle && meta.title) {
    brandTitle.textContent = meta.title;
  }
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

async function startPublicReadOnly(publicInfo) {
  const showcaseEl = $('#showcase-root');
  const lightboxEl = $('#lightbox-root');
  document.documentElement.dataset.public = 'true';
  setMode('public');

  let readOnlyState;
  if (publicInfo.mode === 'snapshot' && publicInfo.snapshot) {
    // Strictly isolated from local IndexedDB store
    readOnlyState = publicInfo.snapshot;
  } else if (publicInfo.mode === 'readonly-local') {
    await portfolioStore.init(generateSeedPortfolio);
    readOnlyState = portfolioStore.getState();
  } else {
    readOnlyState = {
      meta: { title: 'Shared Portfolio', bio: 'The shared portfolio link could not be decoded.', layoutId: 'editorial', theme: 'light' },
      collections: [],
      items: [],
    };
    notify('Shared portfolio link was invalid or truncated.', 'error');
  }

  const portfolio = createPortfolioView({
    store: { getState: () => readOnlyState },
    showcaseEl,
    lightboxEl,
    onNotify: notify,
  });

  applyTheme(readOnlyState.meta || {});
  portfolio.render(readOnlyState, { isPublicMode: true });

  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-action="filter-collection"]');
    if (target) {
      portfolio.setFilter(target.dataset.collectionId || 'all');
    }
  });
  bindKeyboard(portfolio, null, null);
}

async function startApp() {
  if (!$('#app')) return;

  // Enforce strict public read-only isolation before booting Studio or Sync
  const publicInfo = parsePublicHash();
  if (publicInfo) {
    await startPublicReadOnly(publicInfo);
    return;
  }

  await portfolioStore.init(generateSeedPortfolio);
  const studioEl = $('#studio-root');
  const showcaseEl = $('#showcase-root');
  const lightboxEl = $('#lightbox-root');
  const exportEl = $('#export-modal-root');
  const syncEl = $('#sync-drawer-root');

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
      const label = typeof status === 'string' ? status : status?.label || status?.state || 'Local Only';
      const labelEl = pill.querySelector('.status-pill__label');
      if (labelEl) labelEl.textContent = label;
      else pill.textContent = label;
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
      onOpenPiece: (id) => {
        setMode('showcase');
        portfolio.openPiece(id);
      },
    });
  }

  const importer = initImporter({
    store: portfolioStore,
    dropOverlayEl: $('#import-drop-overlay'),
    onNotify: notify,
    onImported(items) {
      if (items?.length) {
        notify(`${items.length} ${items.length === 1 ? 'piece' : 'pieces'} added to your portfolio.`, 'success');
      }
      setMode('studio');
    },
  });

  const render = (state) => {
    applyTheme(state?.meta || {});
    studio?.render?.(state);
    portfolio.render(state, { isPublicMode: false });
  };

  render(portfolioStore.getState());
  portfolioStore.subscribe((state) => render(state));

  // Primary desktop buttons
  bindButton('#nav-studio-btn', () => setMode('studio'));
  bindButton('#nav-showcase-btn', () => setMode('showcase'));
  bindButton('#nav-sync-btn', () => sync.openDrawer());
  bindButton('#nav-export-btn', () => exporter.openModal());
  bindButton('#sync-join-btn', () => {
    const input = $('#sync-join-input');
    const code = input?.value?.trim();
    if (sync.joinRoom(code) && input) input.value = '';
  });

  // Mobile bottom navigation
  bindButton('[data-mobile-action]', (event) => {
    const action = event.currentTarget?.dataset?.mobileAction;
    if (action === 'studio') setMode('studio');
    else if (action === 'showcase') setMode('showcase');
    else if (action === 'sync') sync.openDrawer();
    else if (action === 'export') exporter.openModal();
  });

  // Delegated click handler for static & dynamically rendered action controls
  document.addEventListener('click', async (event) => {
    const target = event.target.closest?.(
      '[data-layout-choice], [data-theme-choice], [data-accent-choice], [data-action]'
    );
    if (!target) return;

    if (target.hasAttribute('data-layout-choice')) {
      const layoutId = target.dataset.layoutChoice;
      if (LAYOUT_OPTIONS.some((layout) => layout.id === layoutId)) {
        portfolioStore.updateMeta({ layoutId });
      }
      return;
    }

    if (target.hasAttribute('data-theme-choice')) {
      const nextTheme = target.dataset.themeChoice === 'dark' ? 'dark' : 'light';
      portfolioStore.updateMeta({ theme: nextTheme });
      return;
    }

    if (target.hasAttribute('data-accent-choice')) {
      const choice = target.dataset.accentChoice;
      const preset = ACCENT_PRESETS.find((entry) => entry.id === choice || entry.hex === choice);
      if (preset) portfolioStore.updateMeta({ accentId: preset.id, accentColor: preset.hex });
      return;
    }

    const action = target.dataset.action;
    if (!action) return;

    switch (action) {
      case 'open-sync':
        sync.openDrawer();
        break;
      case 'close-sync':
        sync.closeDrawer();
        break;
      case 'open-export':
        exporter.openModal();
        break;
      case 'close-export':
        exporter.closeModal();
        break;
      case 'create-room':
        sync.createRoom();
        break;
      case 'leave-room':
        sync.leaveRoom();
        break;
      case 'unpair':
        sync.unpairPeer(target.dataset.peerId);
        break;
      case 'open-import':
        importer.openFilePicker();
        break;
      case 'open-folder-import':
        importer.openFolderPicker();
        break;
      case 'export-html':
        exporter.downloadStandaloneHtml();
        break;
      case 'export-zip':
        exporter.downloadZipBundle();
        break;
      case 'export-json':
        exporter.downloadJsonBackup();
        break;
      case 'share-link': {
        const url = exporter.getPublicShareUrl();
        try {
          await navigator.clipboard.writeText(url);
          notify('Read-only share link copied.', 'success');
        } catch {
          window.prompt('Copy this share link:', url);
        }
        target.classList.add('is-copied');
        break;
      }
      case 'filter-collection':
        portfolio.setFilter(target.dataset.collectionId || 'all');
        break;
      case 'clear-samples':
        await portfolioStore.clearSamples();
        notify('Sample works removed.', 'success');
        break;
      case 'restore-samples':
        await portfolioStore.restoreSamples(generateSeedPortfolio);
        notify('Sample works restored.', 'success');
        break;
      default:
        break;
    }
  });

  document.addEventListener('change', (event) => {
    const input = event.target;
    if (input.matches?.('[data-action="import-json"]')) {
      const file = input.files?.[0];
      if (file) exporter.importJsonFile(file).finally(() => { input.value = ''; });
    }
  });

  window.addEventListener('hashchange', () => {
    const joinMatch = (window.location.hash || '').match(/^#join=([A-Za-z0-9-]+)$/);
    if (joinMatch?.[1]) {
      sync.handleJoinHash(joinMatch[1]);
      sync.openDrawer();
    }
  });

  bindKeyboard(portfolio, sync, exporter);
  importer.renderImportZone(
    $('#studio-import-zone') || $('#import-zone') || $('[data-import-zone]') || studioEl
  );
  setMode('studio');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => startApp().catch((error) => notify(`Could not start the portfolio: ${error.message}`, 'error')),
      { once: true }
    );
  } else {
    startApp().catch((error) => notify(`Could not start the portfolio: ${error.message}`, 'error'));
  }
}

export { startApp };
