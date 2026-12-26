export function suggestLayout(items = [], collections = []) {
  const active = (items || []).filter((i) => !i.deletedAt);
  const counts = { image: 0, audio: 0, text: 0, pdf: 0 };
  for (const item of active) {
    if (counts[item.kind] !== undefined) counts[item.kind] += 1;
  }
  const total = active.length;
  if (total === 0) {
    return {
      layoutId: 'editorial',
      label: 'Editorial',
      reason: 'Editorial gives a flexible starting canvas for mixed writing, art, and audio.',
      confidence: 0.7,
      counts,
    };
  }

  const imageRatio = counts.image / total;
  const textRatio = (counts.text + counts.pdf) / total;
  const audioRatio = counts.audio / total;
  const activeKinds = Object.values(counts).filter((c) => c > 0).length;

  if (imageRatio >= 0.55) {
    return {
      layoutId: 'gallery',
      label: 'Gallery',
      reason: `${counts.image} of ${total} works are visual — Gallery Grid showcases artwork at full visual balance.`,
      confidence: 0.9,
      counts,
    };
  }

  if (textRatio >= 0.6) {
    return {
      layoutId: 'minimal',
      label: 'Minimal',
      reason: `${counts.text + counts.pdf} of ${total} works are poems or manuscripts — Minimal Index prioritizes crisp reading flow.`,
      confidence: 0.88,
      counts,
    };
  }

  if (audioRatio >= 0.4) {
    return {
      layoutId: 'cinematic',
      label: 'Cinematic',
      reason: `Strong audio presence (${counts.audio} tracks) shines on Cinematic widescreen stages with inline waveform players.`,
      confidence: 0.86,
      counts,
    };
  }

  const colCount = (collections || []).filter((c) => !c.deletedAt).length;
  return {
    layoutId: 'editorial',
    label: 'Editorial',
    reason: `Balanced multidisciplinary mix across ${activeKinds} media types and ${colCount || 1} collections fits Editorial Monograph best.`,
    confidence: 0.85,
    counts,
  };
}
