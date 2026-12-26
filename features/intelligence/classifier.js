import { ACCENT_PRESETS, createCollection, humanizeFilename, slugify } from '../../shared/schema.js';
import { blobToDataUrl } from '../../shared/storage.js';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i;
const AUDIO_EXT = /\.(wav|mp3|ogg|oga|m4a|flac|aac|webm)$/i;
const PDF_EXT = /\.pdf$/i;
const TEXT_EXT = /\.(txt|md|markdown|poem|rst|tex|rtf|json|csv)$/i;

export function detectKind(file) {
  const mime = (file?.type || '').toLowerCase();
  const name = file?.name || '';
  if (mime.startsWith('image/') || IMAGE_EXT.test(name)) return 'image';
  if (mime.startsWith('audio/') || AUDIO_EXT.test(name)) return 'audio';
  if (mime === 'application/pdf' || PDF_EXT.test(name)) return 'pdf';
  if (mime.startsWith('text/') || TEXT_EXT.test(name)) return 'text';
  return 'text';
}

function rgbToHex(r, g, b) {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

function nameColor(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 510;
  const s = max === min ? 0 : (max - min) / (l > 0.5 ? 510 - max - min : max + min);
  if (l < 0.17) return 'deep charcoal';
  if (l > 0.87 && s < 0.2) return 'warm ivory';
  if (s < 0.14) return l < 0.5 ? 'slate gray' : 'soft stone';

  let h = 0;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  h = Math.round(h * 60);
  if (h < 0) h += 360;

  if (h < 18 || h >= 342) return l < 0.45 ? 'crimson clay' : 'terracotta';
  if (h < 42) return l < 0.5 ? 'burnt sienna' : 'warm amber';
  if (h < 68) return 'ochre gold';
  if (h < 150) return l < 0.4 ? 'forest moss' : 'studio sage';
  if (h < 205) return 'sea teal';
  if (h < 252) return l < 0.42 ? 'midnight indigo' : 'slate blue';
  if (h < 300) return 'muted violet';
  return 'dusty rose';
}

async function analyzeImage(file) {
  const fallback = {
    width: 0,
    height: 0,
    palette: ['#c45d3e', '#59788e'],
    paletteNames: ['terracotta', 'slate blue'],
    mood: 'expressive',
    thumbnailUrl: '',
  };
  try {
    const dataUrl = await blobToDataUrl(file);
    fallback.thumbnailUrl = dataUrl;
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const width = img.naturalWidth || img.width || 0;
    const height = img.naturalHeight || img.height || 0;

    const sampleCanvas = document.createElement('canvas');
    const sw = 48;
    const sh = Math.max(24, Math.round((height / Math.max(1, width)) * sw));
    sampleCanvas.width = sw;
    sampleCanvas.height = sh;
    const sctx = sampleCanvas.getContext('2d');
    sctx.drawImage(img, 0, 0, sw, sh);
    const pixels = sctx.getImageData(0, 0, sw, sh).data;

    const buckets = new Map();
    let lumSum = 0;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 40) continue;
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      lumSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
      count += 1;
      const qr = Math.round(r / 48) * 48;
      const qg = Math.round(g / 48) * 48;
      const qb = Math.round(b / 48) * 48;
      const key = `${qr},${qg},${qb}`;
      const entry = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
      entry.r += r;
      entry.g += g;
      entry.b += b;
      entry.n += 1;
      buckets.set(key, entry);
    }

    const sorted = [...buckets.values()].sort((a, b) => b.n - a.n).slice(0, 3);
    const palette = sorted.map((c) => rgbToHex(c.r / c.n, c.g / c.n, c.b / c.n));
    const paletteNames = [...new Set(sorted.map((c) => nameColor(c.r / c.n, c.g / c.n, c.b / c.n)))];
    const avgLum = count ? lumSum / count : 128;
    const mood = avgLum < 72 ? 'nocturnal' : avgLum > 192 ? 'luminous' : 'balanced';

    // Compact thumbnail
    let thumbnailUrl = dataUrl;
    if (width > 640 || height > 640) {
      const thumbCanvas = document.createElement('canvas');
      const scale = Math.min(640 / width, 640 / height);
      thumbCanvas.width = Math.max(1, Math.round(width * scale));
      thumbCanvas.height = Math.max(1, Math.round(height * scale));
      thumbCanvas.getContext('2d').drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
      thumbnailUrl = thumbCanvas.toDataURL('image/jpeg', 0.82);
    }

    return {
      width,
      height,
      palette: palette.length ? palette : fallback.palette,
      paletteNames: paletteNames.length ? paletteNames : fallback.paletteNames,
      mood,
      thumbnailUrl,
    };
  } catch {
    return fallback;
  }
}

function deterministicPeaksFromBytes(bytes, count = 48) {
  const peaks = [];
  if (!bytes || !bytes.length) {
    for (let i = 0; i < count; i += 1) {
      peaks.push(Number((0.25 + 0.55 * Math.abs(Math.sin(i * 0.42 + 0.7))).toFixed(3)));
    }
    return peaks;
  }
  const step = Math.max(1, Math.floor(bytes.length / count));
  for (let i = 0; i < count; i += 1) {
    let sum = 0;
    let n = 0;
    const start = i * step;
    const end = Math.min(bytes.length, start + Math.min(step, 64));
    for (let j = start; j < end; j += 1) {
      sum += Math.abs(bytes[j] - 128) / 128;
      n += 1;
    }
    const val = n ? sum / n : 0.35;
    peaks.push(Number(Math.min(1, Math.max(0.16, val * 1.4)).toFixed(3)));
  }
  return peaks;
}

async function analyzeAudio(file) {
  let bytes = new Uint8Array(0);
  try {
    const ab = await file.arrayBuffer();
    bytes = new Uint8Array(ab);
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(ab.slice(0));
        const channel = decoded.getChannelData(0);
        const peakCount = 48;
        const blockSize = Math.max(1, Math.floor(channel.length / peakCount));
        const peaks = [];
        let rmsSum = 0;
        for (let i = 0; i < peakCount; i += 1) {
          let maxVal = 0;
          const start = i * blockSize;
          const end = Math.min(channel.length, start + blockSize);
          for (let j = start; j < end; j += 1) {
            const v = Math.abs(channel[j]);
            if (v > maxVal) maxVal = v;
            rmsSum += v * v;
          }
          peaks.push(maxVal);
        }
        const maxPeak = Math.max(0.01, ...peaks);
        const normalized = peaks.map((p) => Number((0.15 + 0.85 * (p / maxPeak)).toFixed(3)));
        const rms = Math.sqrt(rmsSum / Math.max(1, channel.length));
        const mood = rms > 0.24 ? 'energetic' : rms > 0.11 ? 'warm' : 'intimate';
        return {
          duration: Number(decoded.duration.toFixed(1)),
          peaks: normalized,
          mood,
        };
      } finally {
        ctx.close().catch(() => {});
      }
    }
  } catch {
    // Graceful fallback below
  }

  // Fallback WAV header inspection or estimated duration
  let estDuration = Math.max(2, Math.round((file.size || 16000) / 16000));
  if (bytes.length >= 44 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const byteRate = view.getUint32(28, true);
    const dataSize = view.getUint32(40, true);
    if (byteRate > 0 && dataSize > 0) {
      estDuration = Math.max(0.5, Number((dataSize / byteRate).toFixed(1)));
    }
  }
  return {
    duration: estDuration,
    peaks: deterministicPeaksFromBytes(bytes, 48),
    mood: 'atmospheric',
  };
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'have', 'were',
  'when', 'where', 'what', 'which', 'while', 'about', 'after', 'before', 'above', 'below',
  'under', 'over', 'through', 'their', 'there', 'they', 'them', 'then', 'than', 'been',
  'will', 'would', 'could', 'should', 'still', 'just', 'like', 'some', 'more', 'very',
  'here', 'only', 'each', 'much', 'such', 'upon', 'across', 'along', 'until', 'again',
]);

function extractMotifs(text, max = 3) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  const freq = new Map();
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([w]) => w);
}

async function analyzeText(file) {
  let textContent = '';
  try {
    textContent = await file.text();
  } catch {
    textContent = '';
  }
  const normalized = textContent.replace(/\r\n/g, '\n').trim();
  const nonEmptyLines = normalized ? normalized.split('\n').filter((l) => l.trim().length > 0) : [];
  const stanzas = normalized ? normalized.split(/\n{2,}/).filter((b) => b.trim().length > 0) : [];
  const words = normalized ? normalized.split(/\s+/).filter(Boolean) : [];
  const avgLineLen = nonEmptyLines.length
    ? nonEmptyLines.reduce((acc, l) => acc + l.trim().length, 0) / nonEmptyLines.length
    : 0;
  const headingMatch = normalized.match(/^#\s+(.+)$/m);
  const firstLine = nonEmptyLines[0]?.replace(/^#+\s*/, '').trim() || '';
  const isPoem =
    /\.poem$/i.test(file.name || '') ||
    /poem|verse|sonnet|haiku|lyric|stanza/i.test(file.name || '') ||
    (nonEmptyLines.length >= 2 && avgLineLen < 62 && !/^#\s+/.test(nonEmptyLines[0] || '')) ||
    (stanzas.length >= 2 && avgLineLen < 70);

  return {
    textContent: normalized,
    lineCount: nonEmptyLines.length,
    stanzaCount: stanzas.length,
    wordCount: words.length,
    isPoem,
    firstLine,
    headingTitle: headingMatch ? headingMatch[1].trim() : '',
    motifs: extractMotifs(normalized, 3),
  };
}

async function analyzePdf(file) {
  let pageCount = 1;
  let excerpt = '';
  try {
    const ab = await file.arrayBuffer();
    const text = new TextDecoder('latin1').decode(new Uint8Array(ab.slice(0, 120000)));
    const pageMatches = text.match(/\/Type\s*\/Page\b(?!s)/g);
    if (pageMatches?.length) pageCount = pageMatches.length;
    const tjMatches = [...text.matchAll(/\(([^()]{4,140})\)\s*Tj/g)].map((m) =>
      m[1].replace(/\\([()\\])/g, '$1').trim()
    );
    if (tjMatches.length) {
      excerpt = tjMatches.slice(0, 4).join(' ').slice(0, 260);
    }
  } catch {
    // fallback
  }
  return { pageCount, excerpt };
}

function getFolderHint(relPath = '') {
  const parts = String(relPath || '').replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length <= 1) return '';
  // Parent folder immediately containing the file
  return humanizeFilename(parts[parts.length - 2]);
}

export async function analyzeFile(file, relPath = '') {
  const kind = detectKind(file);
  const fileName = file?.name || 'untitled';
  const folderHint = getFolderHint(relPath || file?.webkitRelativePath || '');
  let title = humanizeFilename(fileName);
  let textContent = '';
  let thumbnailUrl = '';
  let metadata = {};
  let suggestedCategory = 'Studio Works';
  let autoReason = '';
  const tags = [];

  if (kind === 'image') {
    const img = await analyzeImage(file);
    thumbnailUrl = img.thumbnailUrl;
    metadata = {
      width: img.width,
      height: img.height,
      palette: img.palette,
      paletteNames: img.paletteNames,
      mood: img.mood,
    };
    const isPhoto = /photo|dsc|img_|camera|portrait|street/i.test(fileName);
    const isSketch = /sketch|ink|draw|lineart|charcoal/i.test(fileName);
    suggestedCategory = isPhoto ? 'Photography' : isSketch ? 'Sketches & Ink' : 'Digital Paintings';
    const dimText = img.width && img.height ? `${img.width}×${img.height} ` : '';
    autoReason = `Sorted into ${suggestedCategory} from ${dimText}${img.mood} visual artwork`;
    tags.push('visual', img.mood, ...(img.paletteNames || []).slice(0, 1));
  } else if (kind === 'audio') {
    const aud = await analyzeAudio(file);
    metadata = {
      duration: aud.duration,
      peaks: aud.peaks,
      mood: aud.mood,
    };
    const isField = /field|rain|wind|harbor|street|ambient|forest|recording/i.test(fileName);
    suggestedCategory = isField ? 'Field Recordings' : 'Audio Experiments';
    autoReason = `Sorted into ${suggestedCategory} from audio recording (${aud.duration}s)`;
    tags.push('audio', aud.mood);
  } else if (kind === 'pdf') {
    const pdf = await analyzePdf(file);
    metadata = { pageCount: pdf.pageCount, excerpt: pdf.excerpt };
    textContent = pdf.excerpt;
    suggestedCategory = 'Publications & Folios';
    autoReason = `Sorted into ${suggestedCategory} from ${pdf.pageCount}-page PDF document`;
    tags.push('pdf', 'publication');
  } else {
    const txt = await analyzeText(file);
    textContent = txt.textContent;
    if (txt.headingTitle) title = txt.headingTitle;
    metadata = {
      lineCount: txt.lineCount,
      stanzaCount: txt.stanzaCount,
      wordCount: txt.wordCount,
      isPoem: txt.isPoem,
      firstLine: txt.firstLine,
      motifs: txt.motifs,
    };
    suggestedCategory = txt.isPoem ? 'Poetry' : 'Essays & Notes';
    autoReason = txt.isPoem
      ? `Sorted into Poetry from ${txt.stanzaCount || 1}-stanza verse structure (${txt.lineCount} lines)`
      : `Sorted into Essays & Notes from ${txt.wordCount}-word prose text`;
    tags.push(txt.isPoem ? 'poetry' : 'prose', ...(txt.motifs || []).slice(0, 2));
  }

  return {
    kind,
    title,
    fileName,
    mimeType: file?.type || (kind === 'text' ? 'text/plain' : 'application/octet-stream'),
    sizeBytes: file?.size || 0,
    folderHint,
    suggestedCategory,
    autoReason,
    tags: [...new Set(tags.filter(Boolean))],
    metadata,
    textContent,
    thumbnailUrl,
  };
}

const CATEGORY_COLORS = {
  Poetry: '#c45d3e',
  'Essays & Notes': '#7c4569',
  'Digital Paintings': '#3b5b92',
  'Sketches & Ink': '#495664',
  Photography: '#3b5b92',
  'Audio Experiments': '#3f765f',
  'Field Recordings': '#3f765f',
  'Publications & Folios': '#b37b2c',
};

export function findOrPlanCollection(analysis, existingCollections = []) {
  const desiredName = analysis.suggestedCategory || 'Studio Works';
  const desiredSlug = slugify(desiredName);

  // 1. Exact or slug match
  const exact = existingCollections.find(
    (c) => !c.deletedAt && (slugify(c.name) === desiredSlug || c.name.toLowerCase() === desiredName.toLowerCase())
  );
  if (exact) return { existingId: exact.id, newCollection: null };

  // 2. Semantic family match so related imports group cleanly into existing collections
  const kindHints = {
    image: ['painting', 'art', 'illustration', 'visual', 'photo', 'sketch'],
    audio: ['audio', 'sound', 'music', 'recording', 'track'],
    text: analysis.metadata?.isPoem ? ['poem', 'poetry', 'verse'] : ['essay', 'note', 'writing', 'prose', 'poetry'],
    pdf: ['publication', 'folio', 'zine', 'book', 'pdf', 'print'],
  };
  const hints = kindHints[analysis.kind] || [];
  const fuzzy = existingCollections.find((c) => {
    if (c.deletedAt) return false;
    const low = c.name.toLowerCase();
    return hints.some((h) => low.includes(h));
  });
  if (fuzzy) return { existingId: fuzzy.id, newCollection: null };

  const color =
    CATEGORY_COLORS[desiredName] ||
    ACCENT_PRESETS[existingCollections.length % ACCENT_PRESETS.length].hex;

  const newCollection = createCollection({
    name: desiredName,
    description: `Automatically grouped ${desiredName.toLowerCase()} works.`,
    color,
    order: existingCollections.length,
    isSample: false,
  });

  return { existingId: null, newCollection };
}
