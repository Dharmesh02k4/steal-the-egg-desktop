// Keep the HTML HUD at native resolution, even on high-DPI laptops and phones.
export function pixelRatio(preset, w, h, dpr, scale) {
  return Math.min(dpr, preset.pixelRatio, Math.sqrt(preset.maxPixels / (w * h))) * scale;
}

// Use wall-clock intervals, not the capped simulation delta. Require two slow
// windows to scale down, and five fast windows to recover. Ignore interruptions
// like tab switches and asset compilation. No resize for a single missed frame.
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
      if (ms <= 0 || ms > 250) {
        elapsed = frames = streak = 0;
        return false;
      }
      elapsed += ms;
      frames++;
      if (elapsed < 1000) return false;
      const mean = elapsed / frames;
      elapsed = frames = 0;
      if (mean > 23) streak = Math.min(0, streak) - 1;
      else if (mean < 18) streak = Math.max(0, streak) + 1;
      else streak = 0;
      if (streak > -2 && streak < 5) return false;
      const next = Math.max(.7, Math.min(1, Math.round((scale + (streak < 0 ? -.1 : .05)) * 20) / 20));
      streak = 0;
      if (next === scale) return false;
      scale = next;
      return true;
    },
  };
}
