import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../constants/theme';

interface DropletLogoProps {
  size?: number;
  outerColor?: string;
  innerColor?: string;
}

/**
 * Iconic droplet-in-ring mark matching the splash, loading, welcome, and title-card badges.
 */
export function DropletLogo({
  size = 96,
  outerColor = colors.brandGreen,
  innerColor = colors.navy,
}: DropletLogoProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
      {/* Outer green ring with 45-degree V-notch at the top */}
      <Path
        d="M50 38.5 L31.5 20 A40 40 0 1 0 68.5 20 L50 38.5 Z"
        fill={outerColor}
      />
      {/* Center navy teardrop */}
      <Path
        d="M50 38.5 C50 38.5 64 51.5 64 62 C64 69.73 57.73 76 50 76 C42.27 76 36 69.73 36 62 C36 51.5 50 38.5 50 38.5 Z"
        fill={innerColor}
      />
    </Svg>
  );
}
