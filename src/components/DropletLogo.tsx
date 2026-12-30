import React from 'react';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

interface Book2PlayLogoProps {
  size?: number;
  outerColor?: string;
  innerColor?: string;
}

/**
 * Original Book2Play geometric brand mark in signature Book2Play Orange:
 * An open book silhouette cradling a forward play triangle inside a modern rounded badge.
 */
export function Book2PlayLogo({
  size = 96,
  outerColor = '#F97316',
  innerColor = '#18181B',
}: Book2PlayLogoProps) {
  const isDefaultOrange = outerColor === '#F97316';

  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
      <Defs>
        <LinearGradient id="b2pOrangeGrad" x1="8" y1="6" x2="92" y2="94" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor={isDefaultOrange ? '#FF8A34' : outerColor} stopOpacity="1" />
          <Stop offset="100%" stopColor={isDefaultOrange ? '#EA580C' : outerColor} stopOpacity="0.92" />
        </LinearGradient>
      </Defs>

      {/* Rounded squircle badge */}
      <Rect x="6" y="6" width="88" height="88" rx="26" fill="url(#b2pOrangeGrad)" />

      {/* Open book base (left & right pages) */}
      <Path
        d="M23 33.5C23 30.8 25.2 28.8 27.9 29.2L47.5 32.3V69.5L27.2 66.2C24.8 65.8 23 63.7 23 61.3V33.5Z"
        fill={innerColor}
        opacity={0.92}
      />
      <Path
        d="M77 33.5C77 30.8 74.8 28.8 72.1 29.2L52.5 32.3V69.5L72.8 66.2C75.2 65.8 77 63.7 77 61.3V33.5Z"
        fill={innerColor}
        opacity={0.78}
      />

      {/* Crisp play triangle */}
      <Path
        d="M44 40.5C44 38.8 45.9 37.8 47.3 38.7L64.8 49.2C66.2 50 66.2 52 64.8 52.8L47.3 63.3C45.9 64.2 44 63.2 44 61.5V40.5Z"
        fill="#FFFFFF"
      />
    </Svg>
  );
}

export const DropletLogo = Book2PlayLogo;
