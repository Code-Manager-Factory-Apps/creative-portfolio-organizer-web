// Pure-JS ISO/IEC 18004 QR Code Generator (Byte mode, Error Correction Level L, Versions 1-8)
// Zero external dependencies.

const VERSION_SPECS = [
  null,
  { size: 21, dataCodewords: 19, ecPerBlock: 7, blocks: [19], align: [] },
  { size: 25, dataCodewords: 34, ecPerBlock: 10, blocks: [34], align: [6, 18] },
  { size: 29, dataCodewords: 55, ecPerBlock: 15, blocks: [55], align: [6, 22] },
  { size: 33, dataCodewords: 80, ecPerBlock: 20, blocks: [80], align: [6, 26] },
  { size: 37, dataCodewords: 108, ecPerBlock: 26, blocks: [108], align: [6, 30] },
  { size: 41, dataCodewords: 136, ecPerBlock: 18, blocks: [68, 68], align: [6, 34] },
  { size: 45, dataCodewords: 156, ecPerBlock: 20, blocks: [78, 78], align: [6, 22, 38] },
  { size: 49, dataCodewords: 194, ecPerBlock: 24, blocks: [97, 97], align: [6, 24, 42] },
];

// GF(256) log/exp tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j += 1) rem[j] = rem[j + 1];
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j += 1) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

function encodeDataCodewords(bytes, version) {
  const spec = VERSION_SPECS[version];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };

  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  // Character count (8 bits for versions 1-9)
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);

  const totalBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, totalBits - bits.length);
  pushBits(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    codewords.push(b);
  }

  let padToggle = true;
  while (codewords.length < spec.dataCodewords) {
    codewords.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }

  // Split into blocks & interleave with EC codewords
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const len of spec.blocks) {
    const block = codewords.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
  }

  const finalBytes = [];
  const maxDataLen = Math.max(...spec.blocks);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) finalBytes.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const ec of ecBlocks) finalBytes.push(ec[i]);
  }
  return finalBytes;
}

function buildFunctionMatrix(version) {
  const spec = VERSION_SPECS[version];
  const n = spec.size;
  const modules = Array.from({ length: n }, () => new Array(n).fill(false));
  const isFunc = Array.from({ length: n }, () => new Array(n).fill(false));

  const setFunc = (r, c, val) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    modules[r][c] = val;
    isFunc[r][c] = true;
  };

  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= n || c >= n) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const align = spec.align;
  for (let i = 0; i < align.length; i += 1) {
    for (let j = 0; j < align.length; j += 1) {
      const r = align[i];
      const c = align[j];
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, n - 1 - i, false);
    if (i < 7) setFunc(n - 1 - i, 8, false);
  }
  setFunc(n - 8, 8, true);

  // Version info for version >= 7
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const bit = ((bits >>> i) & 1) !== 0;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { modules, isFunc };
}

function drawFormatBits(modules, mask) {
  const n = modules.length;
  // EC level L = 01
  const data = (0b01 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;

  for (let i = 0; i <= 5; i += 1) modules[8][i] = ((bits >>> (14 - i)) & 1) !== 0;
  modules[8][7] = ((bits >>> 8) & 1) !== 0;
  modules[8][8] = ((bits >>> 7) & 1) !== 0;
  modules[7][8] = ((bits >>> 6) & 1) !== 0;
  for (let i = 9; i < 15; i += 1) modules[14 - i][8] = ((bits >>> (14 - i)) & 1) !== 0;

  for (let i = 0; i < 8; i += 1) modules[8][n - 1 - i] = ((bits >>> i) & 1) !== 0;
  for (let i = 8; i < 15; i += 1) modules[n - 15 + i][8] = ((bits >>> i) & 1) !== 0;
  modules[n - 8][8] = true;
}

function applyMask(modules, isFunc, mask) {
  const n = modules.length;
  const out = modules.map((row) => row.slice());
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (isFunc[r][c]) continue;
      let invert = false;
      if (mask === 0) invert = (r + c) % 2 === 0;
      else if (mask === 1) invert = r % 2 === 0;
      else if (mask === 2) invert = c % 3 === 0;
      else if (mask === 3) invert = (r + c) % 3 === 0;
      else if (mask === 4) invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      else if (mask === 5) invert = ((r * c) % 2) + ((r * c) % 3) === 0;
      else if (mask === 6) invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      else invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      if (invert) out[r][c] = !out[r][c];
    }
  }
  drawFormatBits(out, mask);
  return out;
}

function penaltyScore(modules) {
  const n = modules.length;
  let score = 0;
  // Adjacent runs
  for (let r = 0; r < n; r += 1) {
    let runLen = 1;
    for (let c = 1; c < n; c += 1) {
      if (modules[r][c] === modules[r][c - 1]) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < n; c += 1) {
    let runLen = 1;
    for (let r = 1; r < n; r += 1) {
      if (modules[r][c] === modules[r - 1][c]) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runLen = 1;
      }
    }
  }
  // 2x2 blocks
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }
  return score;
}

export function generateQrMatrix(text) {
  const rawBytes = new TextEncoder().encode(String(text || ''));
  // Pick smallest version that fits (byte overhead = 2 bytes)
  let version = 1;
  while (version < VERSION_SPECS.length - 1 && rawBytes.length + 2 > VERSION_SPECS[version].dataCodewords) {
    version += 1;
  }
  const maxBytes = VERSION_SPECS[version].dataCodewords - 2;
  const bytes = rawBytes.length > maxBytes ? rawBytes.slice(0, maxBytes) : rawBytes;

  const codewords = encodeDataCodewords(bytes, version);
  const { modules, isFunc } = buildFunctionMatrix(version);
  const n = modules.length;

  // Place data bits in upward/downward zigzag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((n - 1 - right) / 2) % 2 === 0;
    for (let i = 0; i < n; i += 1) {
      const r = upward ? n - 1 - i : i;
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        if (!isFunc[r][c]) {
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
            bitIdx += 1;
          }
          modules[r][c] = dark;
        }
      }
    }
  }

  let bestMask = 0;
  let bestMatrix = null;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = applyMask(modules, isFunc, mask);
    const p = penaltyScore(candidate);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }

  return { size: n, modules: bestMatrix, mask: bestMask, version };
}

export function renderQrToSvg(text, px = 180) {
  const { size, modules } = generateQrMatrix(text);
  const quiet = 3;
  const full = size + quiet * 2;
  const rects = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${full} ${full}" role="img" aria-label="QR code for pairing">
    <rect width="100%" height="100%" fill="#ffffff" rx="2"/>
    <g fill="#1c1917">${rects.join('')}</g>
  </svg>`;
}

export function renderQrToCanvas(canvas, text, px = 180) {
  if (!canvas) return;
  const { size, modules } = generateQrMatrix(text);
  const quiet = 3;
  const full = size + quiet * 2;
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const cell = px / full;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = '#1c1917';
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) {
        ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
}
