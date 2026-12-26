import { escapeHtml, formatBytes } from '../../shared/schema.js';
import { analyzeFile, findOrPlanCollection } from '../intelligence/classifier.js';
import { generateDescription } from '../intelligence/captioner.js';

function readEntryFiles(entry, prefix = '') {
  return new Promise((resolve) => {
    if (!entry) {
      resolve([]);
      return;
    }
    if (entry.isFile) {
      entry.file(
        (file) => resolve([{ file, relPath: prefix ? `${prefix}/${file.name}` : file.name }]),
        () => resolve([])
      );
      return;
    }
    if (entry.isDirectory) {
      const reader = entry.createReader();
      const collected = [];
      const readBatch = () => {
        reader.readEntries(
          async (entries) => {
            if (!entries || entries.length === 0) {
              resolve(collected);
              return;
            }
            for (const child of entries) {
              const nested = await readEntryFiles(child, prefix ? `${prefix}/${entry.name}` : entry.name);
              collected.push(...nested);
            }
            readBatch();
          },
          () => resolve(collected)
        );
      };
      readBatch();
      return;
    }
    resolve([]);
  });
}

async function extractDroppedFiles(dataTransfer) {
  if (!dataTransfer) return [];
  const items = dataTransfer.items ? [...dataTransfer.items] : [];
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length > 0) {
    const results = [];
    for (const entry of entries) {
      const files = await readEntryFiles(entry);
      results.push(...files);
    }
    if (results.length > 0) return results;
  }

  const fileList = dataTransfer.files ? [...dataTransfer.files] : [];
  return fileList.map((file) => ({
    file,
    relPath: file.webkitRelativePath || file.name,
  }));
}

export function initImporter({ store, dropOverlayEl, onNotify, onImported } = {}) {
  let zoneEl = null;
  let progressEl = null;
  let dragDepth = 0;

  // Hidden inputs for file & folder picking
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.multiple = true;
  fileInput.accept = 'image/*,audio/*,.txt,.md,.markdown,.poem,.pdf,application/pdf,text/*';
  fileInput.hidden = true;
  fileInput.setAttribute('aria-hidden', 'true');
  fileInput.tabIndex = -1;

  const folderInput = document.createElement('input');
  folderInput.type = 'file';
  folderInput.multiple = true;
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.setAttribute('directory', '');
  folderInput.hidden = true;
  folderInput.setAttribute('aria-hidden', 'true');
  folderInput.tabIndex = -1;

  document.body.append(fileInput, folderInput);

  fileInput.addEventListener('change', () => {
    const files = [...(fileInput.files || [])];
    fileInput.value = '';
    if (files.length) ingestFiles(files);
  });

  folderInput.addEventListener('change', () => {
    const files = [...(folderInput.files || [])];
    folderInput.value = '';
    if (files.length) ingestFiles(files);
  });

  function setOverlayVisible(visible) {
    if (!dropOverlayEl) return;
    dropOverlayEl.classList.toggle('is-active', visible);
    dropOverlayEl.setAttribute('aria-hidden', String(!visible));
  }

  function renderProgress({ active, done, total, recent = [] }) {
    if (!progressEl) return;
    if (!active && recent.length === 0) {
      progressEl.hidden = true;
      progressEl.innerHTML = '';
      return;
    }
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100;
    progressEl.hidden = false;
    progressEl.innerHTML = `
      <div class="import-progress__head">
        <span>${active ? `Analyzing &amp; organizing ${done}/${total}…` : `Imported ${total} ${total === 1 ? 'work' : 'works'}`}</span>
        <span>${pct}%</span>
      </div>
      <div class="import-progress__bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
        <div class="import-progress__fill" style="width:${pct}%"></div>
      </div>
      ${
        recent.length
          ? `<ul class="import-thumbs">
              ${recent
                .slice(-6)
                .map(
                  (entry) => `
                  <li class="import-thumb">
                    ${
                      entry.thumbnailUrl
                        ? `<img class="import-thumb__img" src="${escapeHtml(entry.thumbnailUrl)}" alt="">`
                        : `<span class="import-thumb__badge">${escapeHtml(entry.kind.toUpperCase())}</span>`
                    }
                    <div class="import-thumb__meta">
                      <strong class="import-thumb__title">${escapeHtml(entry.title)}</strong>
                      <span class="import-thumb__sub">${escapeHtml(entry.collectionName)} · ${escapeHtml(formatBytes(entry.sizeBytes))}</span>
                    </div>
                  </li>`
                )
                .join('')}
            </ul>`
          : ''
      }
    `;
  }

  async function ingestFiles(filesOrEntries) {
    const list = Array.isArray(filesOrEntries)
      ? filesOrEntries
      : [...(filesOrEntries || [])];
    const normalized = list
      .map((entry) => (entry instanceof File ? { file: entry, relPath: entry.webkitRelativePath || entry.name } : entry))
      .filter((entry) => entry?.file && !entry.file.name.startsWith('.'));

    if (!normalized.length) {
      onNotify?.('No supported files found in selection.', 'info');
      return [];
    }

    const recent = [];
    const createdItems = [];
    renderProgress({ active: true, done: 0, total: normalized.length, recent });

    // Track current + newly created collections across the batch
    const knownCollections = [...store.getState().collections];

    for (let idx = 0; idx < normalized.length; idx += 1) {
      const { file, relPath } = normalized[idx];
      try {
        const analysis = await analyzeFile(file, relPath);
        const plan = findOrPlanCollection(analysis, knownCollections);
        let collectionId = plan.existingId;
        let collectionName = '';

        if (plan.newCollection) {
          const addedCol = await store.addCollection(plan.newCollection);
          knownCollections.push(addedCol);
          collectionId = addedCol.id;
          collectionName = addedCol.name;
        } else {
          const found = knownCollections.find((c) => c.id === collectionId);
          collectionName = found?.name || analysis.suggestedCategory;
        }

        const autoDesc = generateDescription(analysis, collectionName, 0);
        const itemPayload = {
          title: analysis.title,
          collectionId,
          kind: analysis.kind,
          mimeType: analysis.mimeType,
          fileName: analysis.fileName,
          sizeBytes: analysis.sizeBytes,
          description: autoDesc,
          autoDescription: autoDesc,
          autoReason: analysis.autoReason,
          tags: analysis.tags,
          metadata: analysis.metadata,
          textContent: analysis.textContent,
          blob: analysis.kind === 'text' ? null : file,
          thumbnailUrl: analysis.thumbnailUrl,
          isSample: false,
        };

        const [saved] = await store.addItems([itemPayload]);
        createdItems.push(saved);
        recent.push({
          title: saved.title,
          kind: saved.kind,
          thumbnailUrl: saved.thumbnailUrl,
          sizeBytes: saved.sizeBytes,
          collectionName,
        });
      } catch (err) {
        console.error('Import error for file:', file?.name, err);
        onNotify?.(`Could not import ${file?.name || 'file'}.`, 'error');
      }
      renderProgress({ active: idx + 1 < normalized.length, done: idx + 1, total: normalized.length, recent });
    }

    if (createdItems.length > 0) {
      onImported?.(createdItems);
    }
    return createdItems;
  }

  function openFilePicker() {
    fileInput.click();
  }

  function openFolderPicker() {
    folderInput.click();
  }

  function renderImportZone(targetEl) {
    if (!targetEl) return;
    zoneEl = targetEl;

    // Add picker controls + progress container right after the dropzone if not already present
    const parent = zoneEl.parentElement;
    if (parent && !parent.querySelector('.import-actions-row')) {
      const actionsRow = document.createElement('div');
      actionsRow.className = 'import-actions-row';
      actionsRow.innerHTML = `
        <button type="button" class="btn-secondary import-pick-btn" data-action="open-import">Choose Files</button>
        <button type="button" class="btn-secondary import-pick-btn" data-action="open-folder-import">Choose Folder</button>
      `;
      zoneEl.insertAdjacentElement('afterend', actionsRow);

      progressEl = document.createElement('div');
      progressEl.id = 'import-progress-box';
      progressEl.className = 'import-progress';
      progressEl.hidden = true;
      actionsRow.insertAdjacentElement('afterend', progressEl);
    } else if (parent) {
      progressEl = parent.querySelector('#import-progress-box');
    }

    if (zoneEl.dataset.importerBound === 'true') return;
    zoneEl.dataset.importerBound = 'true';

    zoneEl.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      openFilePicker();
    });

    zoneEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openFilePicker();
      }
    });

    zoneEl.addEventListener('dragenter', (event) => {
      event.preventDefault();
      zoneEl.classList.add('is-dragover');
    });

    zoneEl.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      zoneEl.classList.add('is-dragover');
    });

    zoneEl.addEventListener('dragleave', (event) => {
      if (!zoneEl.contains(event.relatedTarget)) {
        zoneEl.classList.remove('is-dragover');
      }
    });

    zoneEl.addEventListener('drop', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      zoneEl.classList.remove('is-dragover');
      dragDepth = 0;
      setOverlayVisible(false);
      const files = await extractDroppedFiles(event.dataTransfer);
      if (files.length) await ingestFiles(files);
    });
  }

  // Global window drag & drop overlay (only active outside public mode)
  const isFileDrag = (event) => {
    const types = event.dataTransfer?.types;
    if (!types) return false;
    return [...types].includes('Files');
  };

  window.addEventListener('dragenter', (event) => {
    if (document.documentElement.dataset.public === 'true') return;
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth += 1;
    if (!zoneEl || !zoneEl.contains(event.target)) {
      setOverlayVisible(true);
    }
  });

  window.addEventListener('dragover', (event) => {
    if (document.documentElement.dataset.public === 'true') return;
    if (!isFileDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });

  window.addEventListener('dragleave', (event) => {
    if (document.documentElement.dataset.public === 'true') return;
    if (dragDepth > 0) dragDepth -= 1;
    if (dragDepth === 0 || !event.relatedTarget) {
      dragDepth = 0;
      setOverlayVisible(false);
    }
  });

  window.addEventListener('drop', async (event) => {
    if (document.documentElement.dataset.public === 'true') return;
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth = 0;
    setOverlayVisible(false);
    const files = await extractDroppedFiles(event.dataTransfer);
    if (files.length) await ingestFiles(files);
  });

  return {
    renderImportZone,
    openFilePicker,
    openFolderPicker,
    ingestFiles,
  };
}
