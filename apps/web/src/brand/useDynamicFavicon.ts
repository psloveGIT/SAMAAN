import type { ThemeKey } from '@samaan/shared';
import { useEffect } from 'react';
import { buildPowerCubeSvg, resolveCubePalette } from './powerCube';

export function useDynamicFavicon(theme: ThemeKey, sunlight: boolean): void {
  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const palette = resolveCubePalette(theme, sunlight);
    const svg = buildPowerCubeSvg(palette, { title: 'SAMAAN' });
    const dataUri = `data:image/svg+xml,${encodeURIComponent(svg)}`;

    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      link.type = 'image/svg+xml';
      document.head.appendChild(link);
    }
    link.href = dataUri;
  }, [theme, sunlight]);
}
