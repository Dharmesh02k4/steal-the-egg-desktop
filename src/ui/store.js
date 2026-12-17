import { useSyncExternalStore } from 'react';

// Tiny external store shared by the engine (writes) and React screens (reads).
const listeners = new Set();
let state = {
  screen: 'boot', loading: 'Warming up…', overlay: null, error: '', toast: '',
  lobby: null, net: null, preround: null, results: null, final: null, role: null, hudMode: 'none',
  touch: false, cinematic: false, scoreboard: false, locked: false, connecting: null,
  prefs: null, look: null,
};
export const store = {
  get: () => state,
  set(patch) { state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }; listeners.forEach((l) => l()); },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
export function useStore(sel) { return useSyncExternalStore(store.subscribe, () => sel(state)); }

// Engine actions are attached here by the game controller.
export const actions = {};

const read = (k, def) => { try { return { ...def, ...JSON.parse(localStorage.getItem('egg3d.' + k)) }; } catch { return { ...def }; } };
export const save = (k, v) => { try { localStorage.setItem('egg3d.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } };
export const DEFAULT_PREFS = { quality: '', adaptive: true, colorblind: false, shake: true, sens: 1, invert: false, sound: 1, master: 80, music: 35, fx: 80, voice: true, voiceVol: 90, fps: false, name: '' };
export const DEFAULT_LOOK = { gender: 0, cut: 0, skin: 0, hair: 0, glasses: 1, top: 0, beard: 0 };
export function loadPrefs() { return read('prefs2', DEFAULT_PREFS); }
export function loadLook() { return read('hero', DEFAULT_LOOK); }
