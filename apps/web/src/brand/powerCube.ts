import type { ThemeKey } from '@samaan/shared';

export type CubeVisualKey = ThemeKey | 'sunlight';

export interface PowerCubePalette {
  tileStart: string;
  tileEnd: string;
  tileBorder: string;
  tileSheen: string;
  topFaceStart: string;
  topFaceEnd: string;
  leftFaceStart: string;
  leftFaceEnd: string;
  rightFaceStart: string;
  rightFaceEnd: string;
  cubeEdgePrimary: string;
  cubeEdgeSecondary: string;
  specular: string;
  energyStart: string;
  energyMid: string;
  energyEnd: string;
  energyGlow: string;
  sparkFill: string;
  isSolid: boolean;
}

export const POWER_CUBE_GEOMETRY = {
  viewBox: '0 0 64 64',
  tileRect: { x: 2, y: 2, width: 60, height: 60, rx: 16 },
  innerBevelRect: { x: 3.25, y: 3.25, width: 57.5, height: 57.5, rx: 14.75 },
  topFace: '32,10.5 51,21.2 32,32 13,21.2',
  leftFace: '13,21.2 32,32 32,53.5 13,42.8',
  rightFace: '32,32 51,21.2 51,42.8 32,53.5',
  specularTopRidge: '15.2,21.2 32,11.8 48.8,21.2',
  centerVerticalRidge: '32,32 32,52.2',
  // Isometric geometric S + high-voltage power pulse aligned to cube 30-degree axes
  energyPath: 'M40.5 22 L32 17 L23.5 22 L23.5 27.2 L40.5 35.8 L40.5 41 L32 46 L23.5 41',
  sparkPoint: { cx: 32, cy: 31.5, r: 2.1 },
} as const;

export const CUBE_PALETTES: Record<CubeVisualKey, PowerCubePalette> = {
  'white-blue': {
    tileStart: '#FFFFFF',
    tileEnd: '#E5F2FD',
    tileBorder: '#38BDF8',
    tileSheen: '#FFFFFF',
    topFaceStart: '#FFFFFF',
    topFaceEnd: '#EAF5FE',
    leftFaceStart: '#DCEEFF',
    leftFaceEnd: '#C1DFFA',
    rightFaceStart: '#C6E2FC',
    rightFaceEnd: '#A6D0F7',
    cubeEdgePrimary: '#0F2B5B',
    cubeEdgeSecondary: '#0284C7',
    specular: '#FFFFFF',
    energyStart: '#0284C7',
    energyMid: '#0F2B5B',
    energyEnd: '#F59E0B',
    energyGlow: '#38BDF8',
    sparkFill: '#F59E0B',
    isSolid: false,
  },
  'navy-gold': {
    tileStart: '#162849',
    tileEnd: '#070F1F',
    tileBorder: '#38BDF8',
    tileSheen: '#FDE68A',
    topFaceStart: '#233B66',
    topFaceEnd: '#17294A',
    leftFaceStart: '#162747',
    leftFaceEnd: '#0E1B33',
    rightFaceStart: '#101E38',
    rightFaceEnd: '#091224',
    cubeEdgePrimary: '#38BDF8',
    cubeEdgeSecondary: '#F59E0B',
    specular: '#FDE68A',
    energyStart: '#FDE047',
    energyMid: '#F59E0B',
    energyEnd: '#38BDF8',
    energyGlow: '#F59E0B',
    sparkFill: '#FEF08A',
    isSolid: false,
  },
  'black-silver': {
    tileStart: '#1F232B',
    tileEnd: '#07080B',
    tileBorder: '#94A3B8',
    tileSheen: '#FFFFFF',
    topFaceStart: '#323742',
    topFaceEnd: '#232730',
    leftFaceStart: '#22262E',
    leftFaceEnd: '#14171D',
    rightFaceStart: '#181B21',
    rightFaceEnd: '#0D0F13',
    cubeEdgePrimary: '#38BDF8',
    cubeEdgeSecondary: '#F59E0B',
    specular: '#F8FAFC',
    energyStart: '#FDE047',
    energyMid: '#F59E0B',
    energyEnd: '#38BDF8',
    energyGlow: '#38BDF8',
    sparkFill: '#FEF08A',
    isSolid: false,
  },
  'green-orange': {
    tileStart: '#143129',
    tileEnd: '#06120F',
    tileBorder: '#F97316',
    tileSheen: '#FED7AA',
    topFaceStart: '#20493E',
    topFaceEnd: '#14332A',
    leftFaceStart: '#15342B',
    leftFaceEnd: '#0D221C',
    rightFaceStart: '#0F2720',
    rightFaceEnd: '#081813',
    cubeEdgePrimary: '#38BDF8',
    cubeEdgeSecondary: '#F97316',
    specular: '#FED7AA',
    energyStart: '#FDE047',
    energyMid: '#F59E0B',
    energyEnd: '#38BDF8',
    energyGlow: '#F97316',
    sparkFill: '#FEF08A',
    isSolid: false,
  },
  sunlight: {
    tileStart: '#0F1754',
    tileEnd: '#0F1754',
    tileBorder: '#000000',
    tileSheen: '#FFFFFF',
    topFaceStart: '#1D2978',
    topFaceEnd: '#1D2978',
    leftFaceStart: '#141E61',
    leftFaceEnd: '#141E61',
    rightFaceStart: '#0B1242',
    rightFaceEnd: '#0B1242',
    cubeEdgePrimary: '#FFFFFF',
    cubeEdgeSecondary: '#FFFFFF',
    specular: '#FFFFFF',
    energyStart: '#FDE047',
    energyMid: '#FDE047',
    energyEnd: '#FFFFFF',
    energyGlow: '#FDE047',
    sparkFill: '#FFFFFF',
    isSolid: true,
  },
};

export function resolveCubePalette(theme: ThemeKey, sunlight: boolean): PowerCubePalette {
  return sunlight ? CUBE_PALETTES.sunlight : CUBE_PALETTES[theme];
}

export function buildPowerCubeSvg(
  palette: PowerCubePalette,
  options: { title?: string } = {},
): string {
  const title = options.title ?? 'SAMAAN Power Cube';
  const g = POWER_CUBE_GEOMETRY;
  const edgeWidth = palette.isSolid ? '1.8' : '1.45';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${g.viewBox}" role="img" aria-label="${title}">`,
    `<title>${title}</title>`,
    '<defs>',
    '<linearGradient id="pc-tile" x1="12%" y1="4%" x2="88%" y2="96%">',
    `<stop offset="0%" stop-color="${palette.tileStart}" />`,
    `<stop offset="100%" stop-color="${palette.tileEnd}" />`,
    '</linearGradient>',
    '<linearGradient id="pc-top" x1="0%" y1="0%" x2="100%" y2="100%">',
    `<stop offset="0%" stop-color="${palette.topFaceStart}" />`,
    `<stop offset="100%" stop-color="${palette.topFaceEnd}" />`,
    '</linearGradient>',
    '<linearGradient id="pc-left" x1="0%" y1="0%" x2="100%" y2="100%">',
    `<stop offset="0%" stop-color="${palette.leftFaceStart}" />`,
    `<stop offset="100%" stop-color="${palette.leftFaceEnd}" />`,
    '</linearGradient>',
    '<linearGradient id="pc-right" x1="0%" y1="0%" x2="100%" y2="100%">',
    `<stop offset="0%" stop-color="${palette.rightFaceStart}" />`,
    `<stop offset="100%" stop-color="${palette.rightFaceEnd}" />`,
    '</linearGradient>',
    '<linearGradient id="pc-edge" x1="15%" y1="10%" x2="85%" y2="90%">',
    `<stop offset="0%" stop-color="${palette.cubeEdgePrimary}" />`,
    `<stop offset="100%" stop-color="${palette.cubeEdgeSecondary}" />`,
    '</linearGradient>',
    '<linearGradient id="pc-energy" x1="18%" y1="12%" x2="82%" y2="88%">',
    `<stop offset="0%" stop-color="${palette.energyStart}" />`,
    `<stop offset="52%" stop-color="${palette.energyMid}" />`,
    `<stop offset="100%" stop-color="${palette.energyEnd}" />`,
    '</linearGradient>',
    '</defs>',
    `<rect x="${g.tileRect.x}" y="${g.tileRect.y}" width="${g.tileRect.width}" height="${g.tileRect.height}" rx="${g.tileRect.rx}" fill="url(#pc-tile)" stroke="${palette.tileBorder}" stroke-width="${palette.isSolid ? '2' : '1.4'}" stroke-opacity="${palette.isSolid ? '1' : '0.68'}" />`,
    palette.isSolid
      ? ''
      : `<rect x="${g.innerBevelRect.x}" y="${g.innerBevelRect.y}" width="${g.innerBevelRect.width}" height="${g.innerBevelRect.height}" rx="${g.innerBevelRect.rx}" fill="none" stroke="${palette.tileSheen}" stroke-width="0.9" stroke-opacity="0.34" />`,
    `<polygon points="${g.topFace}" fill="url(#pc-top)" stroke="url(#pc-edge)" stroke-width="${edgeWidth}" stroke-linejoin="round" />`,
    `<polygon points="${g.leftFace}" fill="url(#pc-left)" stroke="url(#pc-edge)" stroke-width="${edgeWidth}" stroke-linejoin="round" />`,
    `<polygon points="${g.rightFace}" fill="url(#pc-right)" stroke="url(#pc-edge)" stroke-width="${edgeWidth}" stroke-linejoin="round" />`,
    `<polyline points="${g.specularTopRidge}" fill="none" stroke="${palette.specular}" stroke-opacity="${palette.isSolid ? '0.95' : '0.82'}" stroke-width="1.25" stroke-linecap="round" />`,
    `<line x1="32" y1="32" x2="32" y2="52.2" stroke="${palette.specular}" stroke-opacity="${palette.isSolid ? '0.65' : '0.35'}" stroke-width="1" stroke-linecap="round" />`,
    palette.isSolid
      ? ''
      : `<path d="${g.energyPath}" fill="none" stroke="${palette.energyGlow}" stroke-opacity="0.34" stroke-width="6.2" stroke-linecap="round" stroke-linejoin="round" />`,
    `<path d="${g.energyPath}" fill="none" stroke="url(#pc-energy)" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" />`,
    `<circle cx="${g.sparkPoint.cx}" cy="${g.sparkPoint.cy}" r="${g.sparkPoint.r}" fill="${palette.sparkFill}" />`,
    '</svg>',
  ].join('');
}
