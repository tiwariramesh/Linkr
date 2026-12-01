import { create } from 'zustand';

export type Theme = 'light' | 'dark' | 'system';
const KEY = 'linkr-theme'; // also read by the inline script in index.html

const media = window.matchMedia('(prefers-color-scheme: dark)');

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

const resolve = (theme: Theme) => (theme === 'system' ? (media.matches ? 'dark' : 'light') : theme);

export const useTheme = create<{ theme: Theme; resolved: 'light' | 'dark' }>(() => {
  const theme = readTheme();
  return { theme, resolved: resolve(theme) };
});

function apply(theme: Theme) {
  const resolved = resolve(theme);
  document.documentElement.classList.toggle('dark', resolved === 'dark');
  useTheme.setState({ theme, resolved });
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // storage blocked: the choice lasts for this visit
  }
  apply(theme);
}

media.addEventListener('change', () => apply(useTheme.getState().theme));

// Motion: 'system' follows the device's reduce-motion setting (Windows "Animation effects", macOS
// "Reduce motion"); 'full' keeps Linkr's short transitions on anyway. Saved on this device.
export type Motion = 'system' | 'full';
const MOTION_KEY = 'linkr-motion';
const reduceMedia = window.matchMedia('(prefers-reduced-motion: reduce)');

function readMotion(): Motion {
  try {
    return localStorage.getItem(MOTION_KEY) === 'full' ? 'full' : 'system';
  } catch {
    return 'system';
  }
}

export const useMotion = create<{ motion: Motion; deviceReduces: boolean }>(() => ({
  motion: readMotion(),
  deviceReduces: reduceMedia.matches,
}));

const applyMotion = (motion: Motion) => {
  if (motion === 'full') document.documentElement.dataset.motion = 'full';
  else delete document.documentElement.dataset.motion;
};
applyMotion(readMotion());
reduceMedia.addEventListener('change', () => useMotion.setState({ deviceReduces: reduceMedia.matches }));

export function setMotion(motion: Motion) {
  try {
    localStorage.setItem(MOTION_KEY, motion);
  } catch {
    // storage blocked: the choice lasts for this visit
  }
  applyMotion(motion);
  useMotion.setState({ motion });
}

export const reducedMotion = () => reduceMedia.matches && useMotion.getState().motion !== 'full';
