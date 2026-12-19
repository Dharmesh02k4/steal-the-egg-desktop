// All arenas retain the four vault and extraction landmarks. A causeway
// replaces the jumping route to the indicated island (NE, SE, SW, NW).
export const ARENAS = [
  { id: 'jungle', name: 'Emerald Jungle', width: 5, paths: [0, 2], ramps: [0, 2], gap: 1.4 },
  { id: 'caldera', name: 'Caldera Nest', width: 4, paths: [], ramps: [0, 2], gap: 1.8 },
  { id: 'frost', name: 'Glacier Crown', width: 4.6, paths: [1, 3], ramps: [1, 3], gap: 2 },
  { id: 'oasis', name: 'Sunken Oasis', width: 5.8, paths: [0, 1, 2, 3], ramps: [1, 3], gap: 1.6 },
  { id: 'cedar', name: 'Cedar Highlands', width: 4.3, paths: [0, 3], ramps: [0, 1, 2, 3], gap: 1.3 },
  { id: 'amethyst', name: 'Amethyst Rift', width: 5.6, paths: [2], ramps: [1, 3], gap: 2.1 },
  { id: 'dunes', name: 'Red Rock Canyon', width: 5.2, paths: [], ramps: [0, 1, 2, 3], gap: 1.2 },
  { id: 'lagoon', name: 'Coral Lagoon', width: 4, paths: [1, 2], ramps: [0, 2], gap: 1.6 },
  { id: 'autumn', name: 'Amber Vale', width: 4.8, paths: [0, 1], ramps: [1, 3], gap: 1.9 },
  { id: 'eclipse', name: 'Obsidian Eclipse', width: 6, paths: [3], ramps: [0, 2], gap: 2.2 },
  { id: 'mist', name: 'Cloud Forest', width: 4.2, paths: [0, 1, 3], ramps: [0, 2], gap: 1.5 },
  { id: 'bloom', name: 'Blossom Summit', width: 5.4, paths: [1, 3], ramps: [0, 1, 2, 3], gap: 1.7 },
  { id: 'harbor', name: 'Sunlit Harbor', width: 5.6, paths: [0, 2, 3], ramps: [0, 1, 2, 3], gap: 1.45 },
];
export const arenaSpec = (id) => ARENAS.find((a) => a.id === id) ?? ARENAS[0];
export const SIZES = [1, 2, 3, 4];
