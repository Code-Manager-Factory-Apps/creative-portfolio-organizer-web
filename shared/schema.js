export const SCHEMA_VERSION = 1;
export const MAX_GROUP_PARTICIPANTS = 30;

export const LAYOUT_OPTIONS = [
  {
    id: 'editorial',
    name: 'Editorial',
    tagline: 'Lead feature plate paired with two-column monograph cards for mixed writing and art.',
    defaultTheme: 'light',
  },
  {
    id: 'gallery',
    name: 'Gallery',
    tagline: 'Balanced exhibition grid that puts visual artworks and cover frames front and center.',
    defaultTheme: 'light',
  },
  {
    id: 'minimal',
    name: 'Minimal',
    tagline: 'Calm typographic index tailored for poetry, manuscripts, and essays.',
    defaultTheme: 'light',
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    tagline: 'Full-width dramatic stage built for listening sessions, visual series, and folios.',
    defaultTheme: 'dark',
  },
];

export const ACCENT_PRESETS = [
  { id: 'terracotta', name: 'Terracotta', hex: '#c45d3e' },
  { id: 'indigo', name: 'Indigo Ink', hex: '#3b5b92' },
  { id: 'sage', name: 'Studio Sage', hex: '#3f765f' },
  { id: 'ochre', name: 'Warm Ochre', hex: '#b37b2c' },
  { id: 'plum', name: 'Mulberry', hex: '#7c4569' },
  { id: 'slate', name: 'Charcoal Slate', hex: '#495664' },
];

export function createId(prefix = 'id') {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export function slugify(text = '') {
  return String(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'untitled';
}

export function humanizeFilename(name = '') {
  const base = String(name)
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return 'Untitled Work';
  return base.replace(/\b([a-z])/g, (m, c) => c.toUpperCase());
}

export function formatBytes(bytes = 0) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(seconds = 0) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatDate(ts) {
  if (!ts) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().slice(0, 10);
  }
}

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInlineMarkdown(escapedLine) {
  return escapedLine
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/_([^_]+)_/g, '<em>$1</em>');
}

export function renderMarkdownSafe(md = '') {
  const text = String(md || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';
  const blocks = text.split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split('\n');
      if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
        const match = lines[0].match(/^(#{1,3})\s+(.*)$/);
        const level = Math.min(4, match[1].length + 1);
        return `<h${level}>${renderInlineMarkdown(escapeHtml(match[2]))}</h${level}>`;
      }
      if (lines.every((l) => /^>\s?/.test(l))) {
        const inner = lines
          .map((l) => renderInlineMarkdown(escapeHtml(l.replace(/^>\s?/, ''))))
          .join('<br>');
        return `<blockquote>${inner}</blockquote>`;
      }
      if (lines.every((l) => /^[-*]\s+/.test(l))) {
        const items = lines
          .map((l) => `<li>${renderInlineMarkdown(escapeHtml(l.replace(/^[-*]\s+/, '')))}</li>`)
          .join('');
        return `<ul>${items}</ul>`;
      }
      const htmlLines = lines
        .map((line) => renderInlineMarkdown(escapeHtml(line)))
        .join('<br>');
      return `<p>${htmlLines}</p>`;
    })
    .join('\n');
}

export function createDefaultMeta(overrides = {}) {
  const now = Date.now();
  return {
    schemaVersion: SCHEMA_VERSION,
    title: 'Maren Halvorsen — Studio Folio',
    author: 'Maren Halvorsen',
    bio: 'Poems, digital paintings, and electro-acoustic studies gathered into a single self-contained folio.',
    layoutId: 'editorial',
    theme: 'light',
    accentId: ACCENT_PRESETS[0].id,
    accentColor: ACCENT_PRESETS[0].hex,
    coverItemId: '',
    seeded: false,
    samplesCleared: false,
    updatedAt: now,
    ...overrides,
  };
}

export function createCollection(partial = {}) {
  const now = Date.now();
  const name = (partial.name || 'Untitled Collection').trim();
  return {
    id: partial.id || createId('col'),
    name,
    slug: partial.slug || slugify(name),
    description: partial.description || '',
    color: partial.color || ACCENT_PRESETS[0].hex,
    order: typeof partial.order === 'number' ? partial.order : 0,
    isSample: Boolean(partial.isSample),
    createdAt: partial.createdAt || now,
    updatedAt: partial.updatedAt || now,
    deletedAt: partial.deletedAt || null,
  };
}

export function createItem(partial = {}) {
  const now = Date.now();
  return {
    id: partial.id || createId('item'),
    title: (partial.title || humanizeFilename(partial.fileName || 'Untitled Work')).trim(),
    collectionId: partial.collectionId || '',
    kind: partial.kind || 'text',
    mimeType: partial.mimeType || 'text/plain',
    fileName: partial.fileName || 'untitled.txt',
    sizeBytes: Number(partial.sizeBytes) || 0,
    description: partial.description || '',
    autoDescription: partial.autoDescription || partial.description || '',
    autoReason: partial.autoReason || '',
    tags: Array.isArray(partial.tags) ? [...partial.tags] : [],
    metadata: partial.metadata && typeof partial.metadata === 'object' ? { ...partial.metadata } : {},
    textContent: typeof partial.textContent === 'string' ? partial.textContent : '',
    blob: partial.blob || null,
    dataUrl: partial.dataUrl || '',
    thumbnailUrl: partial.thumbnailUrl || '',
    order: typeof partial.order === 'number' ? partial.order : 0,
    isSample: Boolean(partial.isSample),
    createdAt: partial.createdAt || now,
    updatedAt: partial.updatedAt || now,
    deletedAt: partial.deletedAt || null,
  };
}

export function migrateState(raw) {
  if (!raw || typeof raw !== 'object') {
    return { meta: createDefaultMeta(), collections: [], items: [] };
  }
  const meta = createDefaultMeta(raw.meta || {});
  const collections = Array.isArray(raw.collections)
    ? raw.collections.map((c, idx) => createCollection({ ...c, order: typeof c.order === 'number' ? c.order : idx }))
    : [];
  const items = Array.isArray(raw.items)
    ? raw.items.map((it, idx) => createItem({ ...it, order: typeof it.order === 'number' ? it.order : idx }))
    : [];
  return { meta, collections, items };
}
