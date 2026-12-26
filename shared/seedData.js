import { createCollection, createDefaultMeta, createItem } from './schema.js';
import { blobToDataUrl } from './storage.js';

function createCanvasArtworkBlob(renderer, width = 960, height = 720) {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      renderer(ctx, width, height);
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          const dataUrl = canvas.toDataURL('image/png');
          const bin = atob(dataUrl.split(',')[1]);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
          resolve(new Blob([arr], { type: 'image/png' }));
        }
      }, 'image/png');
    } catch {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#c45d3e"/></svg>`;
      resolve(new Blob([svg], { type: 'image/svg+xml' }));
    }
  });
}

function drawFjordHorizon(ctx, w, h) {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.68);
  sky.addColorStop(0, '#1e3547');
  sky.addColorStop(0.55, '#59788e');
  sky.addColorStop(1, '#d9a173');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Soft low sun glow
  const sun = ctx.createRadialGradient(w * 0.68, h * 0.42, 10, w * 0.68, h * 0.42, 220);
  sun.addColorStop(0, 'rgba(255, 232, 198, 0.92)');
  sun.addColorStop(0.4, 'rgba(232, 162, 108, 0.45)');
  sun.addColorStop(1, 'rgba(232, 162, 108, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  // Distant mountain ridges
  ctx.fillStyle = '#294052';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.62);
  ctx.lineTo(w * 0.18, h * 0.45);
  ctx.lineTo(w * 0.36, h * 0.54);
  ctx.lineTo(w * 0.56, h * 0.39);
  ctx.lineTo(w * 0.8, h * 0.52);
  ctx.lineTo(w, h * 0.44);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Foreground headland
  ctx.fillStyle = '#182530';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.68);
  ctx.lineTo(w * 0.25, h * 0.58);
  ctx.lineTo(w * 0.52, h * 0.66);
  ctx.lineTo(w * 0.78, h * 0.61);
  ctx.lineTo(w, h * 0.69);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Water reflection streaks
  const water = ctx.createLinearGradient(0, h * 0.66, 0, h);
  water.addColorStop(0, '#2c4659');
  water.addColorStop(1, '#121c24');
  ctx.fillStyle = water;
  ctx.fillRect(0, h * 0.68, w, h * 0.32);

  for (let i = 0; i < 28; i += 1) {
    const y = h * 0.7 + i * 7.5;
    const width = 180 - i * 4.5 + Math.sin(i * 1.4) * 28;
    ctx.fillStyle = `rgba(244, 198, 148, ${Math.max(0.05, 0.36 - i * 0.01)})`;
    ctx.fillRect(w * 0.68 - width / 2, y, width, 2.5);
  }
}

function drawOchreBotanical(ctx, w, h) {
  ctx.fillStyle = '#f3eadb';
  ctx.fillRect(0, 0, w, h);

  // Subtle paper grain rectangles
  for (let i = 0; i < 90; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(180, 142, 92, 0.05)' : 'rgba(60, 74, 58, 0.04)';
    ctx.fillRect((i * 73) % w, (i * 97) % h, 140, 2);
  }

  // Terracotta geometric arch
  ctx.fillStyle = '#c45d3e';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.48, 220, Math.PI, 0);
  ctx.lineTo(w * 0.5 + 220, h * 0.82);
  ctx.lineTo(w * 0.5 - 220, h * 0.82);
  ctx.closePath();
  ctx.fill();

  // Warm ochre circle accent
  ctx.fillStyle = '#d9a441';
  ctx.beginPath();
  ctx.arc(w * 0.64, h * 0.33, 68, 0, Math.PI * 2);
  ctx.fill();

  // Botanical stem & leaves
  ctx.strokeStyle = '#1f2b24';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.48, h * 0.85);
  ctx.quadraticCurveTo(w * 0.44, h * 0.54, w * 0.54, h * 0.22);
  ctx.stroke();

  const leaves = [
    [0.47, 0.68, -0.7, 74, 24],
    [0.49, 0.58, 0.55, 82, 26],
    [0.48, 0.46, -0.58, 70, 22],
    [0.51, 0.36, 0.62, 64, 20],
    [0.53, 0.27, -0.35, 50, 18],
  ];
  ctx.fillStyle = '#25392d';
  for (const [rx, ry, ang, len, wid] of leaves) {
    ctx.save();
    ctx.translate(w * rx, h * ry);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.ellipse(len * 0.5, 0, len * 0.5, wid * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawNightWindowStudy(ctx, w, h) {
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#131622');
  bg.addColorStop(1, '#262438');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Warm illuminated window pane
  ctx.fillStyle = '#e7b974';
  ctx.fillRect(w * 0.3, h * 0.16, w * 0.4, h * 0.62);

  // Inner soft gradient
  const glow = ctx.createLinearGradient(w * 0.3, h * 0.16, w * 0.7, h * 0.78);
  glow.addColorStop(0, 'rgba(255, 244, 214, 0.6)');
  glow.addColorStop(1, 'rgba(196, 93, 62, 0.38)');
  ctx.fillStyle = glow;
  ctx.fillRect(w * 0.3, h * 0.16, w * 0.4, h * 0.62);

  // Mullions
  ctx.fillStyle = '#191c28';
  ctx.fillRect(w * 0.49, h * 0.16, 16, h * 0.62);
  ctx.fillRect(w * 0.3, h * 0.45, w * 0.4, 16);

  // Projected light floor trapezoid
  ctx.fillStyle = 'rgba(231, 185, 116, 0.14)';
  ctx.beginPath();
  ctx.moveTo(w * 0.3, h * 0.78);
  ctx.lineTo(w * 0.7, h * 0.78);
  ctx.lineTo(w * 0.85, h);
  ctx.lineTo(w * 0.15, h);
  ctx.closePath();
  ctx.fill();
}

function synthesizeWavBlob({ durationSec = 4.2, notes = [220, 277.18, 329.63, 440], timbre = 'warm' }) {
  const sampleRate = 22050;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const peakCount = 48;
  const peaks = new Array(peakCount).fill(0);
  const samplesPerPeak = Math.max(1, Math.floor(numSamples / peakCount));

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const progress = t / durationSec;
    const envelope = Math.min(1, t / 0.18) * Math.min(1, (durationSec - t) / 0.45);
    let sample = 0;
    if (timbre === 'warm') {
      const idx = Math.min(notes.length - 1, Math.floor(progress * notes.length));
      const f = notes[idx];
      const subEnv = Math.exp(-((t % (durationSec / notes.length)) * 1.4));
      sample =
        (Math.sin(2 * Math.PI * f * t) * 0.55 +
          Math.sin(2 * Math.PI * f * 1.5 * t) * 0.22 +
          Math.sin(2 * Math.PI * (f * 0.5) * t) * 0.25) *
        (0.45 + 0.55 * subEnv);
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * 1.2 * t);
      sample =
        Math.sin(2 * Math.PI * notes[0] * t) * 0.35 +
        Math.sin(2 * Math.PI * notes[1] * t + Math.sin(2 * Math.PI * 0.4 * t)) * 0.3 * pulse +
        Math.sin(2 * Math.PI * notes[2] * t) * 0.18 * (1 - pulse);
    }
    const scaled = Math.max(-0.92, Math.min(0.92, sample * envelope * 0.65));
    view.setInt16(44 + i * 2, Math.round(scaled * 32767), true);
    const bucket = Math.min(peakCount - 1, Math.floor(i / samplesPerPeak));
    peaks[bucket] = Math.max(peaks[bucket], Math.abs(scaled));
  }

  const maxPeak = Math.max(0.01, ...peaks);
  const normalizedPeaks = peaks.map((p) => Number((0.15 + 0.85 * (p / maxPeak)).toFixed(3)));
  return {
    blob: new Blob([buffer], { type: 'audio/wav' }),
    duration: durationSec,
    peaks: normalizedPeaks,
  };
}

function createMinimalPdfBlob(title, lines) {
  const safe = (s) => String(s).replace(/[()\\]/g, (c) => `\\${c}`);
  const textCommands = [
    'BT',
    '/F1 18 Tf',
    '54 740 Td',
    `(${safe(title)}) Tj`,
    '/F1 11 Tf',
    '0 -28 Td',
    ...lines.flatMap((line) => [`(${safe(line)}) Tj`, '0 -18 Td']),
    'ET',
  ].join('\n');

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    `5 0 obj << /Length ${textCommands.length} >> stream\n${textCommands}\nendstream endobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += `${obj}\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([pdf], { type: 'application/pdf' });
}

export async function generateSeedPortfolio() {
  const now = Date.now() - 1000 * 60 * 60 * 12;

  const collections = [
    createCollection({
      id: 'col_sample_poetry',
      name: 'Poetry',
      description: 'Short lyric poems and field notebook verse.',
      color: '#c45d3e',
      order: 0,
      isSample: true,
      createdAt: now,
      updatedAt: now,
    }),
    createCollection({
      id: 'col_sample_paintings',
      name: 'Digital Paintings',
      description: 'Color studies, landscapes, and quiet interior light.',
      color: '#3b5b92',
      order: 1,
      isSample: true,
      createdAt: now + 1,
      updatedAt: now + 1,
    }),
    createCollection({
      id: 'col_sample_audio',
      name: 'Audio Experiments',
      description: 'Harmonic tape sketches and coastal resonance studies.',
      color: '#3f765f',
      order: 2,
      isSample: true,
      createdAt: now + 2,
      updatedAt: now + 2,
    }),
    createCollection({
      id: 'col_sample_folios',
      name: 'Publications & Folios',
      description: 'Print-ready artist notes and exhibition booklets.',
      color: '#b37b2c',
      order: 3,
      isSample: true,
      createdAt: now + 3,
      updatedAt: now + 3,
    }),
  ];

  const [fjordBlob, botanicalBlob, windowBlob] = await Promise.all([
    createCanvasArtworkBlob(drawFjordHorizon, 960, 720),
    createCanvasArtworkBlob(drawOchreBotanical, 840, 960),
    createCanvasArtworkBlob(drawNightWindowStudy, 960, 720),
  ]);

  const [fjordUrl, botanicalUrl, windowUrl] = await Promise.all([
    blobToDataUrl(fjordBlob),
    blobToDataUrl(botanicalBlob),
    blobToDataUrl(windowBlob),
  ]);

  const harborWav = synthesizeWavBlob({
    durationSec: 4.4,
    notes: [196.0, 246.94, 293.66, 392.0],
    timbre: 'warm',
  });
  const glassWav = synthesizeWavBlob({
    durationSec: 3.8,
    notes: [261.63, 329.63, 392.0],
    timbre: 'drone',
  });

  const pdfLines = [
    'Maren Halvorsen — Notes on Small Winter Studies (2026)',
    'Collected studio reflections accompanying the coastal paintings and audio sketches.',
    'All pieces in this demonstration folio are original sample works and can be cleared in one click.',
  ];
  const pdfBlob = createMinimalPdfBlob('Winter Studio Monograph', pdfLines);

  const poem1 = [
    'Salt settles along the iron rail',
    'before the ferry clears the breakwater.',
    '',
    'A single lantern counts the swell',
    'in intervals of cedar and cold air,',
    'while gulls redraw the harbor line',
    'above the slate-gray tide.',
  ].join('\n');

  const poem2 = [
    'We kept the kiln door cracked an inch',
    'to hear the stoneware cool at dusk.',
    '',
    'Tiny silver pings across the glaze—',
    'a quiet grammar of expansion,',
    'small clocks ticking inside clay.',
  ].join('\n');

  const poem3 = [
    '# Field Notes from the North Pier',
    '',
    'Morning fog held the sound of distant oarlocks for nearly twenty minutes. Sketching in graphite meant working faster than the damp paper could buckle.',
    '',
    '> Light arrives sideways here, catching the undersides of clouds before it touches the water.',
  ].join('\n');

  const items = [
    createItem({
      id: 'item_sample_fjord',
      title: 'Fjord Dusk Study IV',
      collectionId: 'col_sample_paintings',
      kind: 'image',
      mimeType: 'image/png',
      fileName: 'fjord-dusk-study-iv.png',
      sizeBytes: fjordBlob.size,
      description: 'Landscape digital painting in slate blue, warm amber, and deep harbor shadow. Layered horizon reflections capture late-evening light across quiet water.',
      autoDescription: 'Landscape digital painting in slate blue, warm amber, and deep harbor shadow. Layered horizon reflections capture late-evening light across quiet water.',
      autoReason: 'Classified as Digital Paintings from 960×720 PNG color artwork',
      tags: ['landscape', 'slate-blue', 'dusk'],
      metadata: {
        width: 960,
        height: 720,
        palette: ['#294052', '#d9a173', '#182530'],
        paletteNames: ['slate blue', 'warm amber', 'deep charcoal'],
        mood: 'contemplative',
      },
      blob: fjordBlob,
      thumbnailUrl: fjordUrl,
      order: 0,
      isSample: true,
      createdAt: now + 10,
      updatedAt: now + 10,
    }),
    createItem({
      id: 'item_sample_poem_salt',
      title: 'Breakwater Lantern',
      collectionId: 'col_sample_poetry',
      kind: 'text',
      mimeType: 'text/plain',
      fileName: 'breakwater-lantern.txt',
      sizeBytes: poem1.length,
      description: 'Two-stanza coastal lyric following salt air, ferry light, and gulls along a winter breakwater. Written in spare, unrhymed lines.',
      autoDescription: 'Two-stanza coastal lyric following salt air, ferry light, and gulls along a winter breakwater. Written in spare, unrhymed lines.',
      autoReason: 'Classified as Poetry from 2-stanza verse structure (6 short lines)',
      tags: ['poetry', 'coastal', 'winter'],
      metadata: { lineCount: 6, stanzaCount: 2, wordCount: 37 },
      textContent: poem1,
      order: 1,
      isSample: true,
      createdAt: now + 20,
      updatedAt: now + 20,
    }),
    createItem({
      id: 'item_sample_audio_harbor',
      title: 'Harbor Chord Sketch',
      collectionId: 'col_sample_audio',
      kind: 'audio',
      mimeType: 'audio/wav',
      fileName: 'harbor-chord-sketch.wav',
      sizeBytes: harborWav.blob.size,
      description: 'Warm 4-second harmonic WAV study built around open fifths and soft decay. Recorded as a sonic companion to the coastal paintings.',
      autoDescription: 'Warm 4-second harmonic WAV study built around open fifths and soft decay. Recorded as a sonic companion to the coastal paintings.',
      autoReason: 'Classified as Audio Experiments from WAV recording (0:04)',
      tags: ['audio', 'harmonic', 'ambient'],
      metadata: { duration: harborWav.duration, peaks: harborWav.peaks, mood: 'warm' },
      blob: harborWav.blob,
      order: 2,
      isSample: true,
      createdAt: now + 30,
      updatedAt: now + 30,
    }),
    createItem({
      id: 'item_sample_botanical',
      title: 'Ochre Arch & Pressed Stem',
      collectionId: 'col_sample_paintings',
      kind: 'image',
      mimeType: 'image/png',
      fileName: 'ochre-arch-pressed-stem.png',
      sizeBytes: botanicalBlob.size,
      description: 'Portrait composition pairing terracotta geometry with dark botanical ink on warm linen ground. Balances bold ochre warmth against crisp organic lines.',
      autoDescription: 'Portrait composition pairing terracotta geometry with dark botanical ink on warm linen ground. Balances bold ochre warmth against crisp organic lines.',
      autoReason: 'Classified as Digital Paintings from 840×960 portrait PNG artwork',
      tags: ['botanical', 'terracotta', 'illustration'],
      metadata: {
        width: 840,
        height: 960,
        palette: ['#c45d3e', '#d9a441', '#25392d'],
        paletteNames: ['terracotta', 'warm ochre', 'forest ink'],
        mood: 'warm',
      },
      blob: botanicalBlob,
      thumbnailUrl: botanicalUrl,
      order: 3,
      isSample: true,
      createdAt: now + 40,
      updatedAt: now + 40,
    }),
    createItem({
      id: 'item_sample_poem_kiln',
      title: 'Cooling Stoneware',
      collectionId: 'col_sample_poetry',
      kind: 'text',
      mimeType: 'text/plain',
      fileName: 'cooling-stoneware.txt',
      sizeBytes: poem2.length,
      description: 'Intimate 5-line poem listening to the metallic crackle of ceramic glaze cooling at dusk. Draws a quiet parallel between clay and timekeeping.',
      autoDescription: 'Intimate 5-line poem listening to the metallic crackle of ceramic glaze cooling at dusk. Draws a quiet parallel between clay and timekeeping.',
      autoReason: 'Classified as Poetry from 2-stanza verse rhythm',
      tags: ['poetry', 'ceramics', 'craft'],
      metadata: { lineCount: 5, stanzaCount: 2, wordCount: 31 },
      textContent: poem2,
      order: 4,
      isSample: true,
      createdAt: now + 50,
      updatedAt: now + 50,
    }),
    createItem({
      id: 'item_sample_window',
      title: 'Window Light After Ten',
      collectionId: 'col_sample_paintings',
      kind: 'image',
      mimeType: 'image/png',
      fileName: 'window-light-after-ten.png',
      sizeBytes: windowBlob.size,
      description: 'Nocturnal interior painting contrasting deep indigo walls with an amber window frame. Cast floor light anchors the minimal architectural geometry.',
      autoDescription: 'Nocturnal interior painting contrasting deep indigo walls with an amber window frame. Cast floor light anchors the minimal architectural geometry.',
      autoReason: 'Classified as Digital Paintings from 960×720 low-key nocturnal PNG',
      tags: ['nocturne', 'interior', 'light-study'],
      metadata: {
        width: 960,
        height: 720,
        palette: ['#131622', '#e7b974', '#c45d3e'],
        paletteNames: ['midnight indigo', 'amber gold', 'terracotta'],
        mood: 'nocturnal',
      },
      blob: windowBlob,
      thumbnailUrl: windowUrl,
      order: 5,
      isSample: true,
      createdAt: now + 60,
      updatedAt: now + 60,
    }),
    createItem({
      id: 'item_sample_audio_glass',
      title: 'Glass Resonance Drone',
      collectionId: 'col_sample_audio',
      kind: 'audio',
      mimeType: 'audio/wav',
      fileName: 'glass-resonance-drone.wav',
      sizeBytes: glassWav.blob.size,
      description: 'Slowly breathing 4-second ambient drone layered in C-major overtones. Designed as a gentle transitional texture between spoken poems.',
      autoDescription: 'Slowly breathing 4-second ambient drone layered in C-major overtones. Designed as a gentle transitional texture between spoken poems.',
      autoReason: 'Classified as Audio Experiments from WAV ambient waveform (0:04)',
      tags: ['audio', 'drone', 'texture'],
      metadata: { duration: glassWav.duration, peaks: glassWav.peaks, mood: 'meditative' },
      blob: glassWav.blob,
      order: 6,
      isSample: true,
      createdAt: now + 70,
      updatedAt: now + 70,
    }),
    createItem({
      id: 'item_sample_notes',
      title: 'Field Notes from the North Pier',
      collectionId: 'col_sample_poetry',
      kind: 'text',
      mimeType: 'text/markdown',
      fileName: 'north-pier-field-notes.md',
      sizeBytes: poem3.length,
      description: 'Markdown notebook entry reflecting on morning harbor fog, graphite sketching, and sideways coastal light.',
      autoDescription: 'Markdown notebook entry reflecting on morning harbor fog, graphite sketching, and sideways coastal light.',
      autoReason: 'Classified as Poetry from markdown studio writing',
      tags: ['markdown', 'field-notes', 'prose'],
      metadata: { lineCount: 5, stanzaCount: 3, wordCount: 47 },
      textContent: poem3,
      order: 7,
      isSample: true,
      createdAt: now + 80,
      updatedAt: now + 80,
    }),
    createItem({
      id: 'item_sample_pdf',
      title: 'Winter Studio Monograph',
      collectionId: 'col_sample_folios',
      kind: 'pdf',
      mimeType: 'application/pdf',
      fileName: 'winter-studio-monograph.pdf',
      sizeBytes: pdfBlob.size,
      description: 'One-page exhibition monograph introducing the winter coastal studies and audio sketches. Formatted for clean offline reading and archival sharing.',
      autoDescription: 'One-page exhibition monograph introducing the winter coastal studies and audio sketches. Formatted for clean offline reading and archival sharing.',
      autoReason: 'Classified as Publications & Folios from PDF booklet (1 page)',
      tags: ['pdf', 'monograph', 'exhibition'],
      metadata: { pageCount: 1, excerpt: pdfLines.join(' ') },
      textContent: pdfLines.join('\n'),
      blob: pdfBlob,
      order: 8,
      isSample: true,
      createdAt: now + 90,
      updatedAt: now + 90,
    }),
  ];

  return {
    meta: createDefaultMeta({
      coverItemId: 'item_sample_fjord',
      seeded: true,
      samplesCleared: false,
      updatedAt: now,
    }),
    collections,
    items,
  };
}
