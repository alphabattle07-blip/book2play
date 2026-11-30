import React from 'react';
import Svg, { Circle, Ellipse, G, Line, Path, Rect } from 'react-native-svg';

export function RunningIllustration({ width = 300, height = 230 }: { width?: number; height?: number }) {
  return (
    <Svg width={width} height={height} viewBox="0 0 320 240" fill="none">
      {/* Yellow dog */}
      <Path
        d="M150 154 C146 136 135 124 134 114 C133 108 139 109 142 117 C146 127 154 140 162 146 L236 144 C248 143 256 134 264 134 C272 134 282 140 288 144 C293 147 293 153 286 155 L268 158 L261 174 C256 177 248 175 246 171 L248 184 L268 214 L256 218 L236 184 L214 182 L198 216 L186 214 L194 180 L164 182 L134 212 L123 206 L146 172 Z"
        fill="#F5BA18"
      />
      {/* Dog ear & nose */}
      <Path d="M262 136 C268 138 271 148 264 152 C259 154 256 144 262 136 Z" fill="#032330" />
      <Circle cx="288" cy="147" r="3" fill="#032330" />
      {/* Blue collar & leash */}
      <Path d="M244 144 L258 160" stroke="#0365F2" strokeWidth="6" strokeLinecap="round" />
      <Path d="M188 100 C206 116 228 112 248 146" stroke="#0365F2" strokeWidth="4" strokeLinecap="round" fill="none" />

      {/* Runner back arm */}
      <Path d="M104 72 L78 108 L88 114 L112 84 Z" fill="#E0A16A" />
      {/* Armband phone */}
      <Rect x="82" y="76" width="22" height="14" rx="3" transform="rotate(-35 82 76)" fill="#032330" />
      <Rect x="85" y="78" width="16" height="10" rx="1.5" transform="rotate(-35 85 78)" fill="#FFFFFF" />

      {/* Runner front arm */}
      <Path d="M140 72 L166 94 L190 98 L188 106 L160 104 L132 84 Z" fill="#E0A16A" />

      {/* Runner legs (navy) */}
      <Path d="M114 128 L94 176 L54 178 L58 190 L106 190 L130 134 Z" fill="#032330" />
      <Path d="M128 128 L158 166 L162 212 L176 210 L174 158 L142 122 Z" fill="#032330" />

      {/* Shoes (blue) */}
      <Path d="M48 176 L62 174 L64 198 L44 202 L42 192 Z" fill="#0365F2" />
      <Path d="M158 206 L178 204 L188 214 L160 220 Z" fill="#0365F2" />

      {/* Runner torso (blue tank) */}
      <Path d="M112 62 L144 64 L138 130 L102 126 Z" fill="#0365F2" />

      {/* Head & yellow headphones */}
      <Circle cx="132" cy="44" r="14" fill="#E0A16A" />
      <Path d="M120 40 C120 30 134 27 142 34 C136 36 128 38 124 44 Z" fill="#032330" />
      <Path d="M122 40 C122 30 138 30 138 40" stroke="#F5BA18" strokeWidth="4" fill="none" />
      <Circle cx="122" cy="44" r="5" fill="#F5BA18" stroke="#032330" strokeWidth="1.5" />
    </Svg>
  );
}

export function RelaxingIllustration({ width = 300, height = 220 }: { width?: number; height?: number }) {
  return (
    <Svg width={width} height={height} viewBox="0 0 320 220" fill="none">
      {/* Chair legs */}
      <Path d="M108 158 L104 196" stroke="#032330" strokeWidth="8" strokeLinecap="round" />
      <Path d="M174 162 L170 202" stroke="#032330" strokeWidth="8" strokeLinecap="round" />
      <Path d="M214 162 L222 194" stroke="#032330" strokeWidth="7" strokeLinecap="round" />
      <Path d="M254 158 L266 198" stroke="#032330" strokeWidth="8" strokeLinecap="round" />

      {/* Yellow armchair */}
      <Path
        d="M140 52 C140 42 152 38 176 38 L262 38 C282 38 292 50 288 74 L276 154 C274 164 262 166 244 166 L104 162 C92 162 88 150 92 138 L104 114 L140 112 Z"
        fill="#F5BA18"
      />
      {/* Armrest */}
      <Path d="M168 102 L264 96" stroke="#032330" strokeWidth="2.5" strokeLinecap="round" />

      {/* Legs & socks */}
      <Path d="M156 106 L96 106 L52 154 L72 168 L112 128 L174 134 Z" fill="#032330" />
      <Path d="M52 154 L42 162 C38 166 44 174 54 172 L72 168 Z" fill="#DCE8F2" />
      <Path d="M68 162 L58 170 C54 174 60 182 70 180 L88 174 Z" fill="#DCE8F2" />

      {/* White cat */}
      <Path
        d="M102 98 C108 88 122 88 126 96 L154 96 C160 88 164 74 172 68 C178 64 182 72 178 84 C174 98 168 110 156 112 L116 112 L100 120 L96 114 L108 106 Z"
        fill="#F4F7F8"
        stroke="#D8E2E6"
        strokeWidth="1.5"
      />
      {/* Cat ears */}
      <Path d="M106 88 L110 80 L116 88 Z" fill="#F4F7F8" />
      <Path d="M118 88 L122 80 L126 88 Z" fill="#F4F7F8" />

      {/* Woman torso (blue sweater) */}
      <Path
        d="M196 64 C216 64 246 76 264 96 C272 106 268 118 254 118 L210 114 L182 122 C164 126 154 112 164 98 Z"
        fill="#0365F2"
      />
      {/* Head & bun */}
      <Circle cx="234" cy="40" r="10" fill="#032330" />
      <Circle cx="216" cy="42" r="14" fill="#9E734B" />
      <Path d="M202 38 C204 26 224 24 230 38 C222 34 210 34 202 38 Z" fill="#032330" />

      {/* Tablet */}
      <Rect x="188" y="56" width="28" height="38" rx="3" transform="rotate(14 188 56)" fill="#FFFFFF" stroke="#D0DCE0" strokeWidth="1.5" />
      {/* Hands */}
      <Circle cx="192" cy="78" r="5" fill="#9E734B" />
      <Circle cx="212" cy="84" r="5" fill="#9E734B" />
    </Svg>
  );
}

export function DrivingIllustration({ width = 280, height = 210 }: { width?: number; height?: number }) {
  return (
    <Svg width={width} height={height} viewBox="0 0 300 220" fill="none">
      {/* Car window frame */}
      <Path
        d="M34 38 C110 28 190 30 220 56 C244 78 264 134 276 196 L38 196 Z"
        fill="#FFFFFF"
        stroke="#032330"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      {/* Car seat */}
      <Path d="M36 92 C48 92 54 106 54 124 L54 194 L36 194 Z" fill="#032330" />
      {/* Steering column */}
      <Path d="M180 96 L268 158 L274 194 L224 194 L168 106 Z" fill="#032330" />
      {/* Steering wheel */}
      <Circle cx="176" cy="108" r="34" stroke="#032330" strokeWidth="10" fill="none" />
      <Line x1="150" y1="98" x2="202" y2="118" stroke="#032330" strokeWidth="8" />
      {/* Phone on dash */}
      <Rect x="220" y="160" width="44" height="18" rx="4" transform="rotate(20 220 160)" fill="#0365F2" />

      {/* Driver yellow shirt */}
      <Path d="M62 118 C80 100 112 104 126 124 L118 194 L56 194 Z" fill="#F5BA18" />
      {/* Driver arms */}
      <Path d="M114 114 L156 68 L184 68 L186 76 L160 80 L124 130 Z" fill="#E0A16A" />
      <Path d="M104 166 L196 172 L236 176 L236 186 L192 186 L98 184 Z" fill="#E0A16A" />

      {/* Driver hair & head */}
      <Path d="M60 72 C60 48 86 40 104 52 C112 58 112 80 102 96 L64 96 Z" fill="#032330" />
      <Circle cx="94" cy="72" r="16" fill="#E0A16A" />
      {/* Blue glasses */}
      <Circle cx="90" cy="70" r="6" stroke="#0365F2" strokeWidth="2.5" fill="none" />
      <Circle cx="104" cy="70" r="6" stroke="#0365F2" strokeWidth="2.5" fill="none" />
      <Line x1="96" y1="70" x2="98" y2="70" stroke="#0365F2" strokeWidth="2.5" />
    </Svg>
  );
}

export function TravelingIllustration({ width = 300, height = 220 }: { width?: number; height?: number }) {
  return (
    <Svg width={width} height={height} viewBox="0 0 320 230" fill="none">
      {/* Airplane & trail */}
      <Path
        d="M44 58 C78 62 102 52 98 38 C95 28 82 32 86 42 C92 54 148 52 178 40"
        stroke="#0365F2"
        strokeWidth="2.5"
        strokeDasharray="4 4"
        fill="none"
      />
      <Path d="M180 34 L214 26 L236 32 L210 42 L202 54 L194 52 L198 40 L182 40 Z" fill="#032330" />
      <Path d="M196 20 L212 30 L204 34 L190 22 Z" fill="#F5BA18" />

      {/* Airport yellow bench */}
      <Rect x="72" y="114" width="184" height="50" rx="8" fill="#D9A81E" />
      <Rect x="82" y="168" width="164" height="8" fill="#032330" />
      <Line x1="98" y1="176" x2="94" y2="196" stroke="#032330" strokeWidth="6" />
      <Line x1="234" y1="176" x2="238" y2="196" stroke="#032330" strokeWidth="6" />

      {/* Suitcase */}
      <Rect x="44" y="132" width="44" height="62" rx="6" fill="#032330" />
      <Rect x="60" y="106" width="12" height="26" stroke="#032330" strokeWidth="3" fill="none" />
      <Circle cx="52" cy="198" r="5" fill="#032330" />
      <Circle cx="80" cy="198" r="5" fill="#032330" />

      {/* Traveler */}
      <Path d="M142 132 L124 196 L152 198 L166 154 L208 164 L224 188 L244 180 L218 140 Z" fill="#0365F2" />
      <Path d="M124 196 L142 204 L120 206 Z" fill="#032330" />
      <Path d="M224 188 L244 192 L232 200 Z" fill="#032330" />
      <Path d="M128 96 C140 82 178 82 190 100 L194 134 L132 136 Z" fill="#032330" />
      {/* Tablet */}
      <Rect x="150" y="96" width="28" height="36" rx="3" fill="#FFFFFF" stroke="#D0DCE0" strokeWidth="1.5" />
      {/* Head & headphones */}
      <Circle cx="160" cy="68" r="14" fill="#7D5233" />
      <Path d="M146 66 C146 54 174 54 174 66" stroke="#F5BA18" strokeWidth="4" fill="none" />
      <Circle cx="146" cy="70" r="5" fill="#F5BA18" />
      <Circle cx="174" cy="70" r="5" fill="#F5BA18" />
    </Svg>
  );
}

export function LoadingBubbleIcon({
  type,
}: {
  type: 'mic' | 'head-book' | 'stack' | 'open-book' | 'briefcase' | 'tilted-book' | 'pdf' | 'cards';
}) {
  switch (type) {
    case 'mic':
      return (
        <Svg width={44} height={44} viewBox="0 0 44 44" fill="none">
          <Rect x="15" y="8" width="14" height="20" rx="7" fill="#1C7ED6" />
          <Path d="M11 21 C11 28 16 32 22 32 C28 32 33 28 33 21" stroke="#032330" strokeWidth="2.5" strokeLinecap="round" />
          <Line x1="22" y1="32" x2="22" y2="38" stroke="#032330" strokeWidth="2.5" strokeLinecap="round" />
          <Line x1="15" y1="38" x2="29" y2="38" stroke="#032330" strokeWidth="2.5" strokeLinecap="round" />
          <Path d="M32 9 L34 13 L38 14 L34 15 L32 19 L30 15 L26 14 L30 13 Z" fill="#F5BA18" />
        </Svg>
      );
    case 'head-book':
      return (
        <Svg width={36} height={36} viewBox="0 0 36 36" fill="none">
          <Rect x="6" y="6" width="24" height="24" rx="2" fill="#E6B83A" stroke="#7A6522" strokeWidth="1.2" />
          <Circle cx="18" cy="17" r="6" stroke="#FFFFFF" strokeWidth="1.5" fill="none" />
          <Path d="M16 24 L20 24" stroke="#FFFFFF" strokeWidth="1.5" />
        </Svg>
      );
    case 'stack':
      return (
        <Svg width={42} height={42} viewBox="0 0 42 42" fill="none">
          <Rect x="8" y="10" width="12" height="22" rx="1.5" fill="#3B4D59" />
          <Rect x="19" y="8" width="14" height="24" rx="1.5" fill="#1C7ED6" />
          <Line x1="22" y1="14" x2="30" y2="14" stroke="#FFFFFF" strokeWidth="1.5" />
          <Line x1="22" y1="18" x2="28" y2="18" stroke="#FFFFFF" strokeWidth="1.5" />
        </Svg>
      );
    case 'open-book':
      return (
        <Svg width={46} height={46} viewBox="0 0 46 46" fill="none">
          <Path d="M6 12 L23 16 L23 36 L6 31 Z" fill="#163240" />
          <Path d="M40 12 L23 16 L23 36 L40 31 Z" fill="#224557" />
          <Line x1="10" y1="18" x2="19" y2="20" stroke="#7BA0B2" strokeWidth="1.5" />
          <Line x1="27" y1="20" x2="36" y2="18" stroke="#7BA0B2" strokeWidth="1.5" />
        </Svg>
      );
    case 'briefcase':
      return (
        <Svg width={44} height={44} viewBox="0 0 44 44" fill="none">
          <Rect x="8" y="8" width="28" height="28" rx="2" fill="#89B4E8" stroke="#032330" strokeWidth="1.2" />
          <Rect x="14" y="17" width="16" height="12" rx="2" stroke="#FFFFFF" strokeWidth="1.5" fill="none" />
          <Path d="M18 17 V14 H26 V17" stroke="#FFFFFF" strokeWidth="1.5" />
        </Svg>
      );
    case 'tilted-book':
      return (
        <Svg width={86} height={86} viewBox="0 0 90 90" fill="none">
          <G rotation="-6" origin="45, 45">
            <Path d="M22 20 L66 16 L66 74 L22 76 Z" fill="#1D75D8" />
            <Path d="M22 20 L34 22 L34 76 L22 76 Z" fill="#163F5E" />
            <Path d="M24 19 L62 10 L66 16 L24 22 Z" fill="#E3EDF7" stroke="#163F5E" strokeWidth="1.5" />
            <Path d="M39 36 C42 33 45 39 48 36 C51 33 54 39 57 36" stroke="#163F5E" strokeWidth="1.5" fill="none" />
          </G>
        </Svg>
      );
    case 'pdf':
      return (
        <Svg width={44} height={44} viewBox="0 0 44 44" fill="none">
          <Rect x="12" y="8" width="20" height="26" rx="2" stroke="#C8A951" strokeWidth="2" fill="#FFFFFF" />
          <Rect x="9" y="12" width="20" height="24" rx="2" fill="#1C7ED6" />
          <Path d="M15 26 C18 20 22 20 23 26 C20 27 17 27 15 26 Z" stroke="#FFFFFF" strokeWidth="1.5" fill="none" />
        </Svg>
      );
    case 'cards':
      return (
        <Svg width={44} height={44} viewBox="0 0 44 44" fill="none">
          <Path d="M12 14 L32 10 L32 32 L12 36 Z" fill="#A5C4EB" />
          <Line x1="16" y1="19" x2="27" y2="17" stroke="#537BB0" strokeWidth="1.5" />
          <Line x1="16" y1="24" x2="27" y2="22" stroke="#537BB0" strokeWidth="1.5" />
          <Line x1="16" y1="29" x2="25" y2="27" stroke="#537BB0" strokeWidth="1.5" />
        </Svg>
      );
  }
}
