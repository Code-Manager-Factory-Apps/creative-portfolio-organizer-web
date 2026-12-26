import { formatDuration, humanizeFilename } from '../../shared/schema.js';

function cleanSnippet(line = '', maxLen = 78) {
  const trimmed = String(line || '').replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1).replace(/\s+\S*$/, '')}…`;
}

function orientationLabel(w, h) {
  if (!w || !h) return 'visual';
  const ratio = w / h;
  if (ratio > 1.18) return 'landscape';
  if (ratio < 0.85) return 'portrait';
  return 'square';
}

export function generateDescription(itemOrAnalysis, collectionName = '', variant = 0) {
  const kind = itemOrAnalysis?.kind || 'text';
  const title = itemOrAnalysis?.title || humanizeFilename(itemOrAnalysis?.fileName || 'Untitled');
  const meta = itemOrAnalysis?.metadata || {};
  const col = collectionName || itemOrAnalysis?.suggestedCategory || 'Portfolio';
  const v = Math.abs(Number(variant) || 0) % 3;

  if (kind === 'image') {
    const orient = orientationLabel(meta.width, meta.height);
    const paletteList = Array.isArray(meta.paletteNames) && meta.paletteNames.length
      ? meta.paletteNames.slice(0, 2).join(' and ')
      : 'layered tonal hues';
    const mood = meta.mood || 'balanced';
    const dims = meta.width && meta.height ? ` (${meta.width}×${meta.height})` : '';

    if (v === 1) {
      return `${title} explores ${paletteList} in a ${mood} ${orient} study for ${col}. Composed with deliberate contrast and atmospheric depth${dims}.`;
    }
    if (v === 2) {
      return `A ${mood} ${orient} piece anchored by ${paletteList}, curated inside ${col}. Visual pacing highlights color harmony and tactile surface detail.`;
    }
    return `${orient.charAt(0).toUpperCase() + orient.slice(1)} ${col.toLowerCase().replace(/s$/, '')} study in ${paletteList} with a ${mood} tonal balance${dims}. Framed to stand cleanly alongside companion works.`;
  }

  if (kind === 'audio') {
    const dur = meta.duration ? formatDuration(meta.duration) : 'short';
    const mood = meta.mood || 'atmospheric';
    if (v === 1) {
      return `An ${mood} ${dur} sound piece titled "${title}" prepared for ${col}. Shaped for attentive listening with clear dynamic contours.`;
    }
    if (v === 2) {
      return `${dur} ${mood} recording in ${col}, tracing shifting harmonics and natural room resonance across "${title}".`;
    }
    return `${mood.charAt(0).toUpperCase() + mood.slice(1)} ${dur} audio work in ${col} capturing the sonic texture of "${title}". Ready for inline waveform playback in the showcase.`;
  }

  if (kind === 'pdf') {
    const pages = meta.pageCount || 1;
    const pageLabel = pages === 1 ? 'single-page' : `${pages}-page`;
    const excerpt = cleanSnippet(meta.excerpt || itemOrAnalysis?.textContent || '', 86);
    if (v === 1 && excerpt) {
      return `${pageLabel.charAt(0).toUpperCase() + pageLabel.slice(1)} PDF folio in ${col} opening with: "${excerpt}"`;
    }
    if (v === 2) {
      return `Printable ${pageLabel} edition of "${title}" archived under ${col}. Preserves typography and sequence for standalone reading.`;
    }
    return excerpt
      ? `${pageLabel.charAt(0).toUpperCase() + pageLabel.slice(1)} document in ${col} — "${excerpt}"`
      : `${pageLabel.charAt(0).toUpperCase() + pageLabel.slice(1)} publication "${title}" compiled in ${col} for offline viewing and client sharing.`;
  }

  // Text / Poetry / Markdown
  const text = String(itemOrAnalysis?.textContent || '').trim();
  const lines = text ? text.split('\n').map((l) => l.trim()).filter(Boolean) : [];
  const opening = cleanSnippet(meta.firstLine || lines[0] || '', 72);
  const motifs = Array.isArray(meta.motifs) && meta.motifs.length ? meta.motifs.slice(0, 3).join(', ') : '';
  const lineCount = meta.lineCount || lines.length;
  const stanzaCount = meta.stanzaCount || 1;
  const wordCount = meta.wordCount || (text ? text.split(/\s+/).filter(Boolean).length : 0);
  const isPoem = meta.isPoem ?? (col.toLowerCase().includes('poet') || (lineCount > 0 && lineCount <= 28));

  if (isPoem) {
    if (v === 1 && motifs) {
      return `${stanzaCount}-stanza poem in ${col} weaving imagery of ${motifs} across ${lineCount || 'measured'} lines.`;
    }
    if (v === 2 && opening) {
      return `Lyric piece "${title}" (${lineCount} lines) beginning "${opening}" — curated inside ${col}.`;
    }
    return opening
      ? `${stanzaCount}-stanza verse in ${col} opening with "${opening}" (${lineCount} lines).`
      : `Original ${lineCount || ''}-line lyric work "${title}" gathered in ${col}.`.replace(/\s+/g, ' ');
  }

  if (v === 1 && motifs) {
    return `${wordCount}-word written piece in ${col} reflecting on ${motifs}. Edited for clear reading alongside visual and audio works.`;
  }
  if (v === 2 && opening) {
    return `Written note "${title}" (${wordCount} words) starting with "${opening}".`;
  }
  return opening
    ? `${wordCount}-word entry in ${col}: "${opening}"`
    : `Original written work "${title}" (${wordCount} words) filed under ${col}.`;
}
