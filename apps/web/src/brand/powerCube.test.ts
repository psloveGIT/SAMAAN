import { describe, expect, it } from 'vitest';
import { buildPowerCubeSvg, CUBE_PALETTES } from './powerCube.js';

describe('PowerCube adaptive SVG generator', () => {
  it('generates clean self-contained SVGs for all 4 themes and sunlight without external URLs', () => {
    const keys = ['white-blue', 'navy-gold', 'black-silver', 'green-orange', 'sunlight'] as const;

    for (const key of keys) {
      const svg = buildPowerCubeSvg(CUBE_PALETTES[key], { title: `SAMAAN ${key}` });
      expect(svg).toContain('<svg');
      expect(svg).toContain('<title>');
      const withoutXmlns = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
      expect(withoutXmlns).not.toMatch(/https?:\/\//i);
    }
  });
});
