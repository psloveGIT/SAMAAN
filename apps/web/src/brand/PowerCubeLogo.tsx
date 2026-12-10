import type { ThemeKey } from '@samaan/shared';
import { useId } from 'react';
import {
  CUBE_PALETTES,
  type CubeVisualKey,
  POWER_CUBE_GEOMETRY,
  resolveCubePalette,
} from './powerCube';

export interface PowerCubeLogoProps {
  theme: ThemeKey;
  sunlight?: boolean;
  forceKey?: CubeVisualKey;
  size?: number;
  title?: string;
  className?: string;
}

/**
 * Adaptive 3D Isometric Liquid Glass "Power Cube" Emblem for SAMAAN.
 * Automatically adapts across all 4 Liquid Glass themes + Outdoor Sunlight AAA.
 */
export function PowerCubeLogo({
  theme,
  sunlight = false,
  forceKey,
  size = 38,
  title = 'SAMAAN Power Cube',
  className = '',
}: PowerCubeLogoProps) {
  const uid = useId();
  const palette = forceKey ? CUBE_PALETTES[forceKey] : resolveCubePalette(theme, sunlight);
  const g = POWER_CUBE_GEOMETRY;

  const tileGradId = `${uid}-tile`;
  const topGradId = `${uid}-top`;
  const leftGradId = `${uid}-left`;
  const rightGradId = `${uid}-right`;
  const edgeGradId = `${uid}-edge`;
  const energyGradId = `${uid}-energy`;
  const edgeWidth = palette.isSolid ? 1.8 : 1.45;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={g.viewBox}
      width={size}
      height={size}
      role="img"
      aria-label={title}
      className={`${palette.isSolid ? '' : 'drop-shadow-sm'} ${className}`.trim()}
    >
      <title>{title}</title>
      <defs>
        <linearGradient id={tileGradId} x1="12%" y1="4%" x2="88%" y2="96%">
          <stop offset="0%" stopColor={palette.tileStart} />
          <stop offset="100%" stopColor={palette.tileEnd} />
        </linearGradient>
        <linearGradient id={topGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={palette.topFaceStart} />
          <stop offset="100%" stopColor={palette.topFaceEnd} />
        </linearGradient>
        <linearGradient id={leftGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={palette.leftFaceStart} />
          <stop offset="100%" stopColor={palette.leftFaceEnd} />
        </linearGradient>
        <linearGradient id={rightGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={palette.rightFaceStart} />
          <stop offset="100%" stopColor={palette.rightFaceEnd} />
        </linearGradient>
        <linearGradient id={edgeGradId} x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor={palette.cubeEdgePrimary} />
          <stop offset="100%" stopColor={palette.cubeEdgeSecondary} />
        </linearGradient>
        <linearGradient id={energyGradId} x1="18%" y1="12%" x2="82%" y2="88%">
          <stop offset="0%" stopColor={palette.energyStart} />
          <stop offset="52%" stopColor={palette.energyMid} />
          <stop offset="100%" stopColor={palette.energyEnd} />
        </linearGradient>
      </defs>

      {/* Rounded Square App-Tile Badge */}
      <rect
        x={g.tileRect.x}
        y={g.tileRect.y}
        width={g.tileRect.width}
        height={g.tileRect.height}
        rx={g.tileRect.rx}
        fill={`url(#${tileGradId})`}
        stroke={palette.tileBorder}
        strokeWidth={palette.isSolid ? 2 : 1.4}
        strokeOpacity={palette.isSolid ? 1 : 0.68}
      />

      {!palette.isSolid ? (
        <rect
          x={g.innerBevelRect.x}
          y={g.innerBevelRect.y}
          width={g.innerBevelRect.width}
          height={g.innerBevelRect.height}
          rx={g.innerBevelRect.rx}
          fill="none"
          stroke={palette.tileSheen}
          strokeWidth={0.9}
          strokeOpacity={0.34}
        />
      ) : null}

      {/* 3D Isometric Frosted Cube Facets */}
      <polygon
        points={g.topFace}
        fill={`url(#${topGradId})`}
        stroke={`url(#${edgeGradId})`}
        strokeWidth={edgeWidth}
        strokeLinejoin="round"
      />
      <polygon
        points={g.leftFace}
        fill={`url(#${leftGradId})`}
        stroke={`url(#${edgeGradId})`}
        strokeWidth={edgeWidth}
        strokeLinejoin="round"
      />
      <polygon
        points={g.rightFace}
        fill={`url(#${rightGradId})`}
        stroke={`url(#${edgeGradId})`}
        strokeWidth={edgeWidth}
        strokeLinejoin="round"
      />

      {/* Specular Cube Ridges */}
      <polyline
        points={g.specularTopRidge}
        fill="none"
        stroke={palette.specular}
        strokeOpacity={palette.isSolid ? 0.95 : 0.82}
        strokeWidth={1.25}
        strokeLinecap="round"
      />
      <line
        x1={32}
        y1={32}
        x2={32}
        y2={52.2}
        stroke={palette.specular}
        strokeOpacity={palette.isSolid ? 0.65 : 0.35}
        strokeWidth={1}
        strokeLinecap="round"
      />

      {/* Glowing Isometric "S" + Power-Plant Energy Pulse */}
      {!palette.isSolid ? (
        <path
          d={g.energyPath}
          fill="none"
          stroke={palette.energyGlow}
          strokeOpacity={0.34}
          strokeWidth={6.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
      <path
        d={g.energyPath}
        fill="none"
        stroke={`url(#${energyGradId})`}
        strokeWidth={3.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={g.sparkPoint.cx}
        cy={g.sparkPoint.cy}
        r={g.sparkPoint.r}
        fill={palette.sparkFill}
      />
    </svg>
  );
}
