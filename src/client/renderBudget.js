// A high CPU thread count doesn't guarantee a discrete GPU. Leave the expensive
// screen-space effects on High and Ultra available by explicit choice.
export function defaultQuality(touch, cores, memory) {
  return touch || cores <= 8 || memory <= 4 ? 'low' : 'medium';
}

// Keep the HTML HUD at native resolution, even on high-DPI laptops and phones.
export function pixelRatio(preset, w, h, dpr, scale) {
  return Math.min(dpr, preset.pixelRatio, Math.sqrt(preset.maxPixels / (w * h))) * scale;
}

// Half-second windows. Cap the influence of individual stalls without throwing
// away every sample when the GPU is too slow to render even four frames/sec.
export function resolutionController() {
  let elapsed, frames, streak, scale;
  function reset() {
    scale = 1;
    elapsed = frames = streak = 0;
  }
  reset();
  return {
    reset,
    get scale() { return scale; },
    sample(ms) {
      if (!(ms > 0) || !Number.isFinite(ms)) return false;
      elapsed += Math.min(ms, 100);
      frames++;
      if (elapsed < 500) return false;
      const mean = elapsed / frames;
      elapsed = frames = 0;
      if (mean > 22) streak = Math.min(0, streak) - 1;
      else if (mean < 17.8) streak = Math.max(0, streak) + 1;
      else streak = 0;
      // Cut pixel cost quickly below ~28 fps. Recover slowly to avoid repeatedly
      // reallocating framebuffers when the GPU is right at its limit.
      if (mean < 36 && streak > -2 && streak < 12) return false;
      // A 60 ms frame would still take ~38 ms at 80% scale even with perfect
      // pixel scaling. Skip that intermediate framebuffer allocation entirely.
      const change = mean >= 36 ? -.2 : streak < 0 ? -.1 : .05;
      const next = mean >= 60 ? .6 : Math.max(.6, Math.min(1, Math.round((scale + change) * 20) / 20));
      streak = 0;
      if (next === scale) return false;
      scale = next;
      return true;
    },
  };
}
