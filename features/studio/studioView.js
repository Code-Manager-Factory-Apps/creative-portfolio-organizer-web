import {
  ACCENT_PRESETS,
  LAYOUT_OPTIONS,
  escapeHtml,
  formatBytes,
  formatDuration,
} from '../../shared/schema.js';
import { getItemMediaUrl } from '../../shared/storage.js';
import { generateDescription } from '../intelligence/captioner.js';
import { suggestLayout } from '../intelligence/layoutAdvisor.js';

export function createStudioView({
  store,
  studioEl,
  rootEl,
  onNotify,
  onLayoutChange,
  onOpenPiece,
} = {}) {
  const container = studioEl || rootEl || document.getElementById('studio-root');
  let activeCollectionId = 'all';
  let captionVariants = new Map();
  let showNewCollectionForm = false;
  let editingCollectionId = null;
  let mergingCollectionId = null;

  function ensureExtraPanels() {
    if (!container) return;

    // 1. Sample Banner + Portfolio Identity Editor inside studio-workspace (above grid)
    const workspace = container.querySelector('#studio-workspace');
    const grid = container.querySelector('#studio-items-grid');
    if (workspace && grid && !workspace.querySelector('#studio-sample-banner')) {
      const banner = document.createElement('div');
      banner.id = 'studio-sample-banner';
      banner.className = 'sample-banner';
      banner.hidden = true;
      grid.insertAdjacentElement('beforebegin', banner);
    }

    // 2. Extra Appearance controls (accent swatches, cover selector, portfolio title/bio)
    const appearancePanel = container.querySelector('#studio-appearance-panel');
    if (appearancePanel && !appearancePanel.querySelector('#studio-appearance-extras')) {
      const extras = document.createElement('div');
      extras.id = 'studio-appearance-extras';
      extras.className = 'appearance-extras';
      extras.innerHTML = `
        <div class="appearance-group">
          <span class="appearance-label">Theme</span>
          <div class="theme-toggle-row">
            <button type="button" class="theme-chip" data-theme-choice="light">Light</button>
            <button type="button" class="theme-chip" data-theme-choice="dark">Dark</button>
          </div>
        </div>
        <div class="appearance-group">
          <span class="appearance-label">Accent Color</span>
          <div class="accent-swatches" role="group" aria-label="Accent color">
            ${ACCENT_PRESETS.map(
              (preset) => `
              <button
                type="button"
                class="accent-swatch"
                data-accent-choice="${preset.id}"
                title="${escapeHtml(preset.name)}"
                aria-label="${escapeHtml(preset.name)}"
                style="background:${preset.hex}"
              ></button>`
            ).join('')}
          </div>
        </div>
        <div class="appearance-group">
          <label class="appearance-label" for="studio-cover-select">Showcase Cover Image</label>
          <select id="studio-cover-select" class="input-field input-field--compact"></select>
        </div>
        <div class="appearance-group">
          <label class="appearance-label" for="studio-title-input">Portfolio Title</label>
          <input id="studio-title-input" class="input-field input-field--compact" type="text" placeholder="Your Name — Folio">
        </div>
        <div class="appearance-group">
          <label class="appearance-label" for="studio-bio-input">About Blurb</label>
          <textarea id="studio-bio-input" class="input-field input-field--compact" rows="2" placeholder="Short studio bio for your Showcase hero"></textarea>
        </div>
      `;
      appearancePanel.append(extras);

      extras.querySelector('#studio-cover-select')?.addEventListener('change', (event) => {
        store.updateMeta({ coverItemId: event.target.value });
      });
      extras.querySelector('#studio-title-input')?.addEventListener('change', (event) => {
        const val = event.target.value.trim();
        if (val) store.updateMeta({ title: val });
      });
      extras.querySelector('#studio-bio-input')?.addEventListener('change', (event) => {
        store.updateMeta({ bio: event.target.value.trim() });
      });
    }

    // 3. Inline New Collection Form inside #studio-collections-panel
    const collectionsPanel = container.querySelector('#studio-collections-panel');
    const colList = container.querySelector('#studio-collection-list');
    if (collectionsPanel && colList && !collectionsPanel.querySelector('#studio-new-col-form')) {
      const form = document.createElement('form');
      form.id = 'studio-new-col-form';
      form.className = 'inline-col-form';
      form.hidden = true;
      form.innerHTML = `
        <input type="text" class="input-field input-field--compact" id="studio-new-col-input" placeholder="Collection name (e.g. Ceramics)" maxlength="48">
        <div class="inline-col-form__actions">
          <button type="submit" class="btn-primary btn-sm">Add</button>
          <button type="button" class="btn-secondary btn-sm" data-col-cancel>Cancel</button>
        </div>
      `;
      colList.insertAdjacentElement('beforebegin', form);

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const input = form.querySelector('#studio-new-col-input');
        const name = input?.value?.trim();
        if (!name) return;
        const count = store.getState().collections.length;
        const color = ACCENT_PRESETS[count % ACCENT_PRESETS.length].hex;
        const created = await store.addCollection({ name, color, isSample: false });
        input.value = '';
        showNewCollectionForm = false;
        activeCollectionId = created.id;
        onNotify?.(`Collection "${created.name}" created.`, 'success');
        render(store.getState());
      });

      form.querySelector('[data-col-cancel]')?.addEventListener('click', () => {
        showNewCollectionForm = false;
        render(store.getState());
      });

      collectionsPanel.querySelector('#studio-new-collection-btn')?.addEventListener('click', () => {
        showNewCollectionForm = !showNewCollectionForm;
        render(store.getState());
        if (showNewCollectionForm) {
          collectionsPanel.querySelector('#studio-new-col-input')?.focus();
        }
      });
    }
  }

  function renderCollections(state) {
    const listEl = container?.querySelector('#studio-collection-list');
    const formEl = container?.querySelector('#studio-new-col-form');
    if (formEl) formEl.hidden = !showNewCollectionForm;
    if (!listEl) return;

    const counts = new Map();
    for (const item of state.items) {
      counts.set(item.collectionId, (counts.get(item.collectionId) || 0) + 1);
    }

    if (activeCollectionId !== 'all' && !state.collections.some((c) => c.id === activeCollectionId)) {
      activeCollectionId = 'all';
    }

    const otherCols = (excludeId) => state.collections.filter((c) => c.id !== excludeId);

    const rows = [
      `
      <li class="collection-pill ${activeCollectionId === 'all' ? 'is-active' : ''}" data-studio-col="all" tabindex="0" role="button">
        <span class="collection-pill__dot" style="background:${escapeHtml(state.meta.accentColor || '#c45d3e')}"></span>
        <span class="collection-pill__name">All Works</span>
        <span class="collection-pill__count">${state.items.length}</span>
      </li>`,
      ...state.collections.map((col) => {
        const count = counts.get(col.id) || 0;
        const isActive = activeCollectionId === col.id;
        const isEditing = editingCollectionId === col.id;
        const isMerging = mergingCollectionId === col.id;
        const mergeTargets = otherCols(col.id);
        return `
          <li class="collection-row">
            <div class="collection-pill ${isActive ? 'is-active' : ''}" data-studio-col="${escapeHtml(col.id)}" tabindex="0" role="button">
              <span class="collection-pill__dot" style="background:${escapeHtml(col.color)}"></span>
              <span class="collection-pill__name">${escapeHtml(col.name)}</span>
              <span class="collection-pill__count">${count}</span>
            </div>
            <div class="collection-row__actions">
              <button type="button" class="mini-link-btn" data-col-rename="${escapeHtml(col.id)}" title="Rename collection">Rename</button>
              ${mergeTargets.length ? `<button type="button" class="mini-link-btn" data-col-merge-open="${escapeHtml(col.id)}" title="Merge into another collection">Merge</button>` : ''}
              <button type="button" class="mini-link-btn mini-link-btn--danger" data-col-delete="${escapeHtml(col.id)}" title="Delete collection">Delete</button>
            </div>
            ${
              isEditing
                ? `<div class="collection-inline-edit">
                    <input type="text" class="input-field input-field--compact" data-col-rename-input="${escapeHtml(col.id)}" value="${escapeHtml(col.name)}" maxlength="48">
                    <button type="button" class="btn-primary btn-sm" data-col-rename-save="${escapeHtml(col.id)}">Save</button>
                    <button type="button" class="btn-secondary btn-sm" data-col-edit-cancel>Cancel</button>
                  </div>`
                : ''
            }
            ${
              isMerging && mergeTargets.length
                ? `<div class="collection-inline-edit">
                    <select class="input-field input-field--compact" data-col-merge-target="${escapeHtml(col.id)}">
                      ${mergeTargets.map((t) => `<option value="${escapeHtml(t.id)}">Merge into: ${escapeHtml(t.name)}</option>`).join('')}
                    </select>
                    <button type="button" class="btn-primary btn-sm" data-col-merge-confirm="${escapeHtml(col.id)}">Merge</button>
                    <button type="button" class="btn-secondary btn-sm" data-col-edit-cancel>Cancel</button>
                  </div>`
                : ''
            }
          </li>
        `;
      }),
    ];

    listEl.innerHTML = rows.join('');
  }

  function renderAppearance(state) {
    const suggestionEl = container?.querySelector('#studio-layout-suggestion');
    const pickerEl = container?.querySelector('#studio-layout-picker');
    const themeToggleBtn = container?.querySelector('#studio-theme-toggle-btn');

    const advice = suggestLayout(state.items, state.collections);
    if (suggestionEl) {
      const matchesCurrent = advice.layoutId === state.meta.layoutId;
      suggestionEl.innerHTML = `
        <strong>Recommended: ${escapeHtml(advice.label)}</strong> — ${escapeHtml(advice.reason)}
        ${
          !matchesCurrent
            ? `<button type="button" class="text-btn apply-suggestion-btn" data-layout-choice="${escapeHtml(advice.layoutId)}">Apply ${escapeHtml(advice.label)}</button>`
            : ''
        }
      `;
    }

    if (pickerEl) {
      pickerEl.querySelectorAll('[data-layout-choice]').forEach((btn) => {
        const id = btn.dataset.layoutChoice;
        const active = id === state.meta.layoutId;
        const isSuggested = id === advice.layoutId;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(active));
        const baseName = LAYOUT_OPTIONS.find((l) => l.id === id)?.name || id;
        btn.innerHTML = isSuggested
          ? `${escapeHtml(baseName)} <span class="pill-star" title="Recommended">★</span>`
          : escapeHtml(baseName);
      });
    }

    if (themeToggleBtn) {
      const isDark = state.meta.theme === 'dark';
      themeToggleBtn.dataset.themeChoice = isDark ? 'light' : 'dark';
      themeToggleBtn.setAttribute('aria-pressed', String(isDark));
      themeToggleBtn.textContent = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    }

    const coverSelect = container?.querySelector('#studio-cover-select');
    if (coverSelect) {
      const images = state.items.filter((i) => i.kind === 'image');
      coverSelect.innerHTML = [
        `<option value="">No cover image</option>`,
        ...images.map(
          (img) => `<option value="${escapeHtml(img.id)}" ${img.id === state.meta.coverItemId ? 'selected' : ''}>${escapeHtml(img.title)}</option>`
        ),
      ].join('');
    }

    const titleInput = container?.querySelector('#studio-title-input');
    if (titleInput && document.activeElement !== titleInput) {
      titleInput.value = state.meta.title || '';
    }
    const bioInput = container?.querySelector('#studio-bio-input');
    if (bioInput && document.activeElement !== bioInput) {
      bioInput.value = state.meta.bio || '';
    }
  }

  function renderSampleBanner(state) {
    const banner = container?.querySelector('#studio-sample-banner');
    if (!banner) return;
    const sampleCount = state.items.filter((i) => i.isSample).length;
    if (sampleCount > 0) {
      banner.hidden = false;
      banner.innerHTML = `
        <div class="sample-banner__text">
          <span class="badge">Sample Demo</span>
          <span>Showing ${sampleCount} original sample ${sampleCount === 1 ? 'work' : 'works'} so you can explore layouts right away. Drop your own files or clear samples anytime.</span>
        </div>
        <button type="button" class="btn-secondary btn-sm" data-action="clear-samples">Clear Sample Works</button>
      `;
    } else if (state.items.length === 0) {
      banner.hidden = false;
      banner.innerHTML = `
        <div class="sample-banner__text">
          <span>Your studio is empty. Drop files above to start your own portfolio, or reload the demo works.</span>
        </div>
        <button type="button" class="btn-secondary btn-sm" data-action="restore-samples">Restore Sample Works</button>
      `;
    } else {
      banner.hidden = true;
    }
  }

  function renderMediaPreview(item) {
    if (item.kind === 'image') {
      const src = item.thumbnailUrl || getItemMediaUrl(item);
      if (src) {
        return `<div class="studio-card__media studio-card__media--image">
          <img src="${escapeHtml(src)}" alt="${escapeHtml(item.title)}">
        </div>`;
      }
    }
    if (item.kind === 'audio') {
      const peaks = Array.isArray(item.metadata?.peaks) && item.metadata.peaks.length
        ? item.metadata.peaks
        : [0.3, 0.5, 0.8, 0.6, 0.9, 0.4, 0.7, 0.5, 0.85, 0.4, 0.6, 0.35];
      const bars = peaks
        .filter((_, idx) => idx % 2 === 0)
        .slice(0, 24)
        .map((p) => `<span class="mini-wave__bar" style="height:${Math.max(14, Math.round(p * 100))}%"></span>`)
        .join('');
      return `<div class="studio-card__media studio-card__media--audio">
        <div class="mini-wave" aria-hidden="true">${bars}</div>
        <span class="studio-card__media-tag">AUDIO · ${escapeHtml(formatDuration(item.metadata?.duration || 0))}</span>
      </div>`;
    }
    if (item.kind === 'pdf') {
      const pages = item.metadata?.pageCount || 1;
      const excerpt = (item.textContent || item.metadata?.excerpt || '').slice(0, 140);
      return `<div class="studio-card__media studio-card__media--pdf">
        <span class="studio-card__media-tag">PDF · ${pages} ${pages === 1 ? 'page' : 'pages'}</span>
        <p class="studio-card__excerpt">${escapeHtml(excerpt || item.fileName)}</p>
      </div>`;
    }
    const excerpt = (item.textContent || '').split('\n').slice(0, 4).join('\n');
    return `<div class="studio-card__media studio-card__media--text">
      <pre class="studio-card__poem-preview">${escapeHtml(excerpt || item.title)}</pre>
    </div>`;
  }

  function renderItems(state) {
    const grid = container?.querySelector('#studio-items-grid');
    if (!grid) return;

    const visibleItems =
      activeCollectionId === 'all'
        ? state.items
        : state.items.filter((i) => i.collectionId === activeCollectionId);

    if (visibleItems.length === 0) {
      grid.innerHTML = `
        <article class="studio-empty-card">
          <div class="studio-empty-card__art" aria-hidden="true">
            <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
              <rect x="6" y="10" width="36" height="28" rx="4" stroke="currentColor" stroke-width="1.6"/>
              <path d="M13 29l7-8 6 6.5 4.5-4.5 5.5 6" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              <circle cx="17" cy="18.5" r="2.5" fill="var(--accent)"/>
            </svg>
          </div>
          <h2>${activeCollectionId === 'all' ? 'Ready for your works' : 'No works in this collection yet'}</h2>
          <p>Drop poems, paintings, field recordings, or PDFs onto the import zone to auto-sort and caption them locally.</p>
          <div class="studio-empty-card__actions">
            <button type="button" class="btn-primary" data-action="open-import">Import Files</button>
            ${state.items.length === 0 ? `<button type="button" class="btn-secondary" data-action="restore-samples">Restore Samples</button>` : ''}
          </div>
        </article>
      `;
      return;
    }

    grid.innerHTML = visibleItems
      .map((item, index) => {
        const colOptions = state.collections
          .map(
            (c) => `<option value="${escapeHtml(c.id)}" ${c.id === item.collectionId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
          )
          .join('');
        return `
          <article class="studio-card" data-item-id="${escapeHtml(item.id)}" data-kind="${escapeHtml(item.kind)}">
            ${renderMediaPreview(item)}
            <div class="studio-card__body">
              <div class="studio-card__badges">
                <span class="kind-pill">${escapeHtml(item.kind.toUpperCase())}</span>
                ${item.isSample ? '<span class="sample-pill">Sample</span>' : ''}
                <span class="size-pill">${escapeHtml(formatBytes(item.sizeBytes))}</span>
              </div>
              <input
                type="text"
                class="studio-card__title-input"
                aria-label="Work title"
                data-item-field="title"
                data-item-id="${escapeHtml(item.id)}"
                value="${escapeHtml(item.title)}"
              >
              <textarea
                class="studio-card__desc-input"
                aria-label="Work description"
                rows="3"
                data-item-field="description"
                data-item-id="${escapeHtml(item.id)}"
                placeholder="Write a 1–2 line caption..."
              >${escapeHtml(item.description)}</textarea>
              ${item.autoReason ? `<p class="studio-card__reason">${escapeHtml(item.autoReason)}</p>` : ''}
              <div class="studio-card__controls">
                <select class="studio-card__collection-select" aria-label="Move to collection" data-item-move="${escapeHtml(item.id)}">
                  ${colOptions}
                </select>
                <div class="studio-card__btn-row">
                  <button type="button" class="mini-btn" data-item-regen="${escapeHtml(item.id)}" title="Generate another caption">Regenerate</button>
                  <button type="button" class="mini-btn" data-item-preview="${escapeHtml(item.id)}" title="Preview in Showcase">Preview</button>
                  <button type="button" class="mini-btn" data-item-up="${escapeHtml(item.id)}" ${index === 0 ? 'disabled' : ''} aria-label="Move earlier">↑</button>
                  <button type="button" class="mini-btn" data-item-down="${escapeHtml(item.id)}" ${index === visibleItems.length - 1 ? 'disabled' : ''} aria-label="Move later">↓</button>
                  <button type="button" class="mini-btn mini-btn--danger" data-item-delete="${escapeHtml(item.id)}" aria-label="Delete work">✕</button>
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function bindEvents() {
    if (!container || container.dataset.studioBound === 'true') return;
    container.dataset.studioBound = 'true';

    container.addEventListener('click', async (event) => {
      const state = store.getState();

      // Collection selection
      const colPill = event.target.closest('[data-studio-col]');
      if (colPill) {
        activeCollectionId = colPill.dataset.studioCol;
        render(state);
        return;
      }

      // Collection rename open/save
      const renameOpen = event.target.closest('[data-col-rename]');
      if (renameOpen) {
        editingCollectionId = renameOpen.dataset.colRename;
        mergingCollectionId = null;
        render(state);
        container.querySelector(`[data-col-rename-input="${editingCollectionId}"]`)?.focus();
        return;
      }
      const renameSave = event.target.closest('[data-col-rename-save]');
      if (renameSave) {
        const colId = renameSave.dataset.colRenameSave;
        const val = container.querySelector(`[data-col-rename-input="${colId}"]`)?.value?.trim();
        if (val) {
          await store.updateCollection(colId, { name: val });
          onNotify?.(`Renamed collection to "${val}".`, 'success');
        }
        editingCollectionId = null;
        render(store.getState());
        return;
      }

      // Collection merge open/confirm
      const mergeOpen = event.target.closest('[data-col-merge-open]');
      if (mergeOpen) {
        mergingCollectionId = mergeOpen.dataset.colMergeOpen;
        editingCollectionId = null;
        render(state);
        return;
      }
      const mergeConfirm = event.target.closest('[data-col-merge-confirm]');
      if (mergeConfirm) {
        const srcId = mergeConfirm.dataset.colMergeConfirm;
        const dstId = container.querySelector(`[data-col-merge-target="${srcId}"]`)?.value;
        if (dstId) {
          await store.mergeCollections(srcId, dstId);
          activeCollectionId = dstId;
          onNotify?.('Collections merged.', 'success');
        }
        mergingCollectionId = null;
        render(store.getState());
        return;
      }

      if (event.target.closest('[data-col-edit-cancel]')) {
        editingCollectionId = null;
        mergingCollectionId = null;
        render(state);
        return;
      }

      // Collection delete
      const colDel = event.target.closest('[data-col-delete]');
      if (colDel) {
        const colId = colDel.dataset.colDelete;
        await store.deleteCollection(colId);
        if (activeCollectionId === colId) activeCollectionId = 'all';
        onNotify?.('Collection removed.', 'info');
        render(store.getState());
        return;
      }

      // Item actions
      const regenBtn = event.target.closest('[data-item-regen]');
      if (regenBtn) {
        const id = regenBtn.dataset.itemRegen;
        const item = state.items.find((i) => i.id === id);
        if (item) {
          const nextVar = (captionVariants.get(id) || 0) + 1;
          captionVariants.set(id, nextVar);
          const colName = state.collections.find((c) => c.id === item.collectionId)?.name || '';
          const nextDesc = generateDescription(item, colName, nextVar);
          await store.updateItem(id, { description: nextDesc, autoDescription: nextDesc });
          onNotify?.('Generated an alternate description.', 'info');
        }
        return;
      }

      const previewBtn = event.target.closest('[data-item-preview]');
      if (previewBtn) {
        onOpenPiece?.(previewBtn.dataset.itemPreview);
        return;
      }

      const upBtn = event.target.closest('[data-item-up]');
      const downBtn = event.target.closest('[data-item-down]');
      if (upBtn || downBtn) {
        const id = upBtn ? upBtn.dataset.itemUp : downBtn.dataset.itemDown;
        const delta = upBtn ? -1 : 1;
        const visible =
          activeCollectionId === 'all'
            ? state.items
            : state.items.filter((i) => i.collectionId === activeCollectionId);
        const ids = visible.map((i) => i.id);
        const pos = ids.indexOf(id);
        const swap = pos + delta;
        if (pos >= 0 && swap >= 0 && swap < ids.length) {
          [ids[pos], ids[swap]] = [ids[swap], ids[pos]];
          await store.reorderItems(activeCollectionId, ids);
        }
        return;
      }

      const delBtn = event.target.closest('[data-item-delete]');
      if (delBtn) {
        const id = delBtn.dataset.itemDelete;
        await store.deleteItem(id);
        onNotify?.('Work removed from portfolio.', 'info');
        return;
      }
    });

    container.addEventListener('change', async (event) => {
      const target = event.target;
      if (target.matches?.('[data-item-field]')) {
        const id = target.dataset.itemId;
        const field = target.dataset.itemField;
        const value = target.value.trim();
        if (id && field) {
          await store.updateItem(id, { [field]: value });
        }
      } else if (target.matches?.('[data-item-move]')) {
        const id = target.dataset.itemMove;
        const colId = target.value;
        if (id && colId) {
          await store.moveItem(id, colId);
          onNotify?.('Work moved to new collection.', 'success');
        }
      }
    });

    // Keyboard activation for collection pills
    container.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        const colPill = event.target.closest('[data-studio-col]');
        if (colPill) {
          event.preventDefault();
          activeCollectionId = colPill.dataset.studioCol;
          render(store.getState());
        }
      }
    });
  }

  function render(state) {
    if (!container || !state) return;
    ensureExtraPanels();
    bindEvents();

    const brandTitle = document.getElementById('brand-portfolio-title');
    if (brandTitle && state.meta?.title) {
      brandTitle.textContent = state.meta.title;
    }

    renderCollections(state);
    renderAppearance(state);
    renderSampleBanner(state);
    renderItems(state);
  }

  return { render };
}

export { createStudioView as initStudioView };
