import { ModularCharacterProfile } from './characterProfiles.js';
import { CharacterExpression, CharacterPose } from './types.js';

export interface CharacterRenderOptions {
  pose: CharacterPose;
  expression: CharacterExpression;
  facing?: 'right' | 'left';
  mouthOpen?: boolean;
  blink?: boolean;
  stepPhase?: 0 | 1; // Alternating stride frame for walking/running poses
}

/**
 * Modular B&W Hand-Drawn SVG Character Composer.
 *
 * Composes layered SVG primitives (hair back, head, eyes, eyebrows, mouth, glasses,
 * facial hair, clothing torso, pose-specific limbs, and pose-specific handheld props)
 * from a reusable CharacterProfile so the same character remains 100% visually
 * consistent across every scene while truly changing poses and facial expressions.
 *
 * NOTE: This is a modular multi-pose SVG composition system (2-frame stride & mouth
 * animation), not a skeletal bone-rigging engine.
 */
export function composeModularCharacterSvg(
  profile: ModularCharacterProfile,
  opts: CharacterRenderOptions,
): string {
  const pose = opts.pose || 'standing';
  const expression = opts.expression || 'neutral';
  const facing = opts.facing || 'right';
  const mouthOpen = Boolean(opts.mouthOpen);
  const blink = Boolean(opts.blink);
  const stepPhase = opts.stepPhase || 0;

  // Sitting lowers the upper body slightly
  const bodyShiftY = pose === 'sitting' ? 28 : pose === 'running' ? -4 : 0;
  const cx = 130;
  const headY = 68 + bodyShiftY;
  const headRx = profile.faceShape === 'square' ? 30 : profile.faceShape === 'oval' ? 27 : 31;
  const headRy = profile.faceShape === 'oval' ? 33 : 30;

  const layers: string[] = [];

  // 1. Hair back layer
  if (profile.hairstyle === 'shoulder_bob') {
    layers.push(
      `<path d="M${cx - 34} ${headY - 8} Q${cx - 42} ${headY + 26} ${cx - 36} ${headY + 52} L${cx + 36} ${headY + 52} Q${cx + 42} ${headY + 26} ${cx + 34} ${headY - 8} Q${cx} ${headY - 46} ${cx - 34} ${headY - 8} Z" fill="#111111" stroke="#111111" stroke-width="3" stroke-linejoin="round" />`,
    );
  } else if (profile.hairstyle === 'bun') {
    layers.push(
      `<circle cx="${cx - 26}" cy="${headY - 26}" r="14" fill="#111111" stroke="#111111" stroke-width="3" />`,
    );
  }

  // 2. Chair prop behind sitting character
  if (pose === 'sitting') {
    layers.push(
      `<path d="M${cx - 52} ${headY + 95} L${cx - 52} ${headY + 175} M${cx - 52} ${headY + 148} L${cx + 32} ${headY + 148} L${cx + 32} ${headY + 215} M${cx - 46} ${headY + 148} L${cx - 46} ${headY + 215}" fill="none" stroke="#111111" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  }

  // 3. Legs (pose-specific!)
  const hipY = headY + 132;
  if (pose === 'sitting') {
    layers.push(
      `<path d="M${cx - 12} ${hipY} L${cx + 38} ${hipY + 8} L${cx + 44} ${hipY + 72} L${cx + 62} ${hipY + 72}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 6} ${hipY} L${cx + 50} ${hipY + 14} L${cx + 54} ${hipY + 72} L${cx + 72} ${hipY + 72}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  } else if (pose === 'walking') {
    const stride = stepPhase === 0 ? 28 : -22;
    layers.push(
      `<path d="M${cx - 10} ${hipY} L${cx - 10 - stride} ${hipY + 86} L${cx - 10 - stride + 18} ${hipY + 86}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 10} ${hipY} L${cx + 10 + stride} ${hipY + 86} L${cx + 10 + stride + 18} ${hipY + 86}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  } else if (pose === 'running') {
    const s = stepPhase === 0 ? 1 : -1;
    layers.push(
      `<path d="M${cx - 6} ${hipY} L${cx + 26 * s} ${hipY + 42} L${cx - 8 * s} ${hipY + 82} L${cx + 10 * s} ${hipY + 84}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 8} ${hipY} L${cx - 24 * s} ${hipY + 38} L${cx - 46 * s} ${hipY + 72} L${cx - 32 * s} ${hipY + 78}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  } else {
    layers.push(
      `<path d="M${cx - 14} ${hipY} L${cx - 18} ${hipY + 86} L${cx - 2} ${hipY + 86}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 14} ${hipY} L${cx + 18} ${hipY + 86} L${cx + 34} ${hipY + 86}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  }

  // 4. Torso / Clothing (consistent identity!)
  const neckY = headY + headRy;
  const shoulderY = neckY + 12;
  const torsoFill = profile.clothing === 'blazer' ? '#EFEFEF' : '#FFFFFF';
  layers.push(
    `<path d="M${cx} ${neckY} L${cx} ${shoulderY}" stroke="#111111" stroke-width="5" stroke-linecap="round" />`,
    `<path d="M${cx - 30} ${shoulderY} Q${cx} ${shoulderY - 6} ${cx + 30} ${shoulderY} L${cx + 35} ${hipY} L${cx - 35} ${hipY} Z" fill="${torsoFill}" stroke="#111111" stroke-width="4" stroke-linejoin="round" />`,
  );

  // Clothing details & accessories
  if (profile.clothing === 'blazer') {
    layers.push(
      `<path d="M${cx - 14} ${shoulderY} L${cx} ${shoulderY + 38} L${cx + 14} ${shoulderY}" fill="#FFFFFF" stroke="#111111" stroke-width="3" stroke-linejoin="round" />`,
    );
  }
  if (profile.accessories.includes('tie')) {
    layers.push(
      `<path d="M${cx} ${shoulderY + 8} L${cx - 6} ${shoulderY + 46} L${cx} ${shoulderY + 58} L${cx + 6} ${shoulderY + 46} Z" fill="#111111" />`,
    );
  }
  if (profile.accessories.includes('toga_drape')) {
    layers.push(
      `<path d="M${cx - 30} ${shoulderY + 4} Q${cx} ${shoulderY + 40} ${cx + 34} ${hipY - 20}" fill="none" stroke="#111111" stroke-width="4" />`,
      `<path d="M${cx - 26} ${shoulderY + 22} Q${cx - 2} ${shoulderY + 54} ${cx + 30} ${hipY - 4}" fill="none" stroke="#111111" stroke-width="3" />`,
    );
  }
  if (profile.clothing === 'hoodie') {
    layers.push(
      `<path d="M${cx - 18} ${shoulderY + 2} Q${cx} ${shoulderY + 22} ${cx + 18} ${shoulderY + 2}" fill="none" stroke="#111111" stroke-width="3" />`,
      `<line x1="${cx - 7}" y1="${shoulderY + 12}" x2="${cx - 7}" y2="${shoulderY + 34}" stroke="#111111" stroke-width="2.5" />`,
      `<line x1="${cx + 7}" y1="${shoulderY + 12}" x2="${cx + 7}" y2="${shoulderY + 34}" stroke="#111111" stroke-width="2.5" />`,
    );
  }

  // 5. Arms & Pose-specific Handheld Props
  if (pose === 'pointing') {
    layers.push(
      `<path d="M${cx - 30} ${shoulderY + 8} L${cx - 44} ${shoulderY + 52} L${cx - 28} ${shoulderY + 72}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 30} ${shoulderY + 8} L${cx + 72} ${shoulderY + 14} L${cx + 106} ${shoulderY - 12}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<circle cx="${cx + 108}" cy="${shoulderY - 14}" r="5.5" fill="#FFFFFF" stroke="#111111" stroke-width="3" />`,
    );
  } else if (pose === 'thinking') {
    layers.push(
      `<path d="M${cx - 30} ${shoulderY + 8} L${cx - 42} ${shoulderY + 54} L${cx + 4} ${shoulderY + 58}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 30} ${shoulderY + 8} L${cx + 46} ${shoulderY + 46} L${cx + 16} ${headY + 24}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<circle cx="${cx + 52}" cy="${headY - 38}" r="4" fill="#FFFFFF" stroke="#111111" stroke-width="2.5" />`,
      `<circle cx="${cx + 66}" cy="${headY - 52}" r="7" fill="#FFFFFF" stroke="#111111" stroke-width="2.5" />`,
    );
  } else if (pose === 'reading') {
    layers.push(
      `<path d="M${cx - 30} ${shoulderY + 8} L${cx - 24} ${shoulderY + 52} L${cx + 18} ${shoulderY + 46}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 30} ${shoulderY + 8} L${cx + 54} ${shoulderY + 46} L${cx + 44} ${shoulderY + 46}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      // Open hand-drawn book held in hands
      `<path d="M${cx + 10} ${shoulderY + 34} L${cx + 36} ${shoulderY + 40} L${cx + 62} ${shoulderY + 32} L${cx + 62} ${shoulderY + 62} L${cx + 36} ${shoulderY + 70} L${cx + 10} ${shoulderY + 64} Z" fill="#FFFFFF" stroke="#111111" stroke-width="3" stroke-linejoin="round" />`,
      `<line x1="${cx + 36}" y1="${shoulderY + 40}" x2="${cx + 36}" y2="${shoulderY + 70}" stroke="#111111" stroke-width="2.5" />`,
    );
  } else if (pose === 'writing' || pose === 'working') {
    layers.push(
      `<path d="M${cx - 30} ${shoulderY + 8} L${cx - 22} ${shoulderY + 48} L${cx + 22} ${shoulderY + 48}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 30} ${shoulderY + 8} L${cx + 54} ${shoulderY + 42} L${cx + 36} ${shoulderY + 50}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      // Clipboard / desk laptop
      `<rect x="${cx + 16}" y="${shoulderY + 42}" width="44" height="30" rx="3" fill="#FFFFFF" stroke="#111111" stroke-width="3" />`,
      `<line x1="${cx + 24}" y1="${shoulderY + 52}" x2="${cx + 52}" y2="${shoulderY + 52}" stroke="#111111" stroke-width="2" />`,
      `<line x1="${cx + 24}" y1="${shoulderY + 60}" x2="${cx + 46}" y2="${shoulderY + 60}" stroke="#111111" stroke-width="2" />`,
    );
  } else if (pose === 'talking') {
    const wave = stepPhase === 0 ? -18 : -4;
    layers.push(
      `<path d="M${cx - 30} ${shoulderY + 8} L${cx - 48} ${shoulderY + 44} L${cx - 32} ${shoulderY + 66}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 30} ${shoulderY + 8} L${cx + 62} ${shoulderY + 34} L${cx + 82} ${shoulderY + wave}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<circle cx="${cx + 84}" cy="${shoulderY + wave}" r="5.5" fill="#FFFFFF" stroke="#111111" stroke-width="3" />`,
    );
  } else if (pose === 'running') {
    layers.push(
      `<path d="M${cx - 30} ${shoulderY + 8} L${cx - 58} ${shoulderY + 26} L${cx - 44} ${shoulderY + 54}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 30} ${shoulderY + 8} L${cx + 62} ${shoulderY + 22} L${cx + 76} ${shoulderY - 6}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  } else {
    // standing / walking / sitting default relaxed arms
    const swing = pose === 'walking' ? (stepPhase === 0 ? 16 : -14) : 0;
    layers.push(
      `<path d="M${cx - 30} ${shoulderY + 8} L${cx - 42 - swing} ${shoulderY + 52} L${cx - 36 - swing} ${shoulderY + 84}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
      `<path d="M${cx + 30} ${shoulderY + 8} L${cx + 42 + swing} ${shoulderY + 52} L${cx + 38 + swing} ${shoulderY + 84}" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  }

  // 6. Head & Face (pure white fill + crisp black ink outline)
  layers.push(
    `<ellipse cx="${cx}" cy="${headY}" rx="${headRx}" ry="${headRy}" fill="#FFFFFF" stroke="#111111" stroke-width="4" />`,
  );

  // 7. Front Hair Layer (locked per character profile)
  if (profile.hairstyle === 'slick_parted') {
    layers.push(
      `<path d="M${cx - headRx} ${headY - 6} Q${cx - 18} ${headY - 40} ${cx + 12} ${headY - 34} Q${cx + 34} ${headY - 26} ${cx + headRx} ${headY - 8} Q${cx + 10} ${headY - 18} ${cx - headRx} ${headY - 6} Z" fill="#111111" />`,
    );
  } else if (profile.hairstyle === 'spiky_short') {
    layers.push(
      `<path d="M${cx - 28} ${headY - 12} L${cx - 22} ${headY - 38} L${cx - 8} ${headY - 28} L${cx + 2} ${headY - 44} L${cx + 14} ${headY - 28} L${cx + 26} ${headY - 38} L${cx + 28} ${headY - 12} Q${cx} ${headY - 22} ${cx - 28} ${headY - 12} Z" fill="#111111" />`,
    );
  } else if (profile.hairstyle === 'curly_crown') {
    layers.push(
      `<circle cx="${cx - 18}" cy="${headY - 26}" r="11" fill="#111111" />`,
      `<circle cx="${cx}" cy="${headY - 32}" r="12" fill="#111111" />`,
      `<circle cx="${cx + 18}" cy="${headY - 26}" r="11" fill="#111111" />`,
      `<circle cx="${cx - 26}" cy="${headY - 12}" r="8" fill="#111111" />`,
      `<circle cx="${cx + 26}" cy="${headY - 12}" r="8" fill="#111111" />`,
    );
  } else if (profile.hairstyle === 'bun') {
    layers.push(
      `<path d="M${cx - headRx} ${headY - 6} Q${cx} ${headY - 44} ${cx + headRx} ${headY - 6} Q${cx + 8} ${headY - 20} ${cx - headRx} ${headY - 6} Z" fill="#111111" />`,
    );
  } else if (profile.hairstyle === 'sage_bald_sides') {
    layers.push(
      `<path d="M${cx - headRx - 2} ${headY - 4} Q${cx - headRx - 6} ${headY + 8} ${cx - headRx + 2} ${headY + 14}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" />`,
      `<path d="M${cx + headRx + 2} ${headY - 4} Q${cx + headRx + 6} ${headY + 8} ${cx + headRx - 2} ${headY + 14}" fill="none" stroke="#111111" stroke-width="5" stroke-linecap="round" />`,
    );
  } else if (profile.hairstyle === 'shoulder_bob') {
    layers.push(
      `<path d="M${cx - headRx} ${headY - 8} Q${cx - 8} ${headY - 34} ${cx + headRx} ${headY - 10} Q${cx + 12} ${headY - 20} ${cx - headRx} ${headY - 8} Z" fill="#111111" />`,
    );
  }

  // 8. Eyes & Eyebrows (all 9 facial expressions!)
  const eyeY = headY - 3;
  const eyeLx = cx - 9;
  const eyeRx = cx + 13;

  if (blink) {
    layers.push(
      `<line x1="${eyeLx - 5}" y1="${eyeY}" x2="${eyeLx + 5}" y2="${eyeY}" stroke="#111111" stroke-width="3" stroke-linecap="round" />`,
      `<line x1="${eyeRx - 5}" y1="${eyeY}" x2="${eyeRx + 5}" y2="${eyeY}" stroke="#111111" stroke-width="3" stroke-linecap="round" />`,
    );
  } else if (expression === 'happy' || expression === 'excited') {
    layers.push(
      `<path d="M${eyeLx - 5} ${eyeY + 2} Q${eyeLx} ${eyeY - 6} ${eyeLx + 5} ${eyeY + 2}" fill="none" stroke="#111111" stroke-width="3" stroke-linecap="round" />`,
      `<path d="M${eyeRx - 5} ${eyeY + 2} Q${eyeRx} ${eyeY - 6} ${eyeRx + 5} ${eyeY + 2}" fill="none" stroke="#111111" stroke-width="3" stroke-linecap="round" />`,
    );
  } else if (expression === 'surprised') {
    layers.push(
      `<circle cx="${eyeLx}" cy="${eyeY}" r="5.5" fill="#FFFFFF" stroke="#111111" stroke-width="2.5" />`,
      `<circle cx="${eyeLx}" cy="${eyeY}" r="2" fill="#111111" />`,
      `<circle cx="${eyeRx}" cy="${eyeY}" r="5.5" fill="#FFFFFF" stroke="#111111" stroke-width="2.5" />`,
      `<circle cx="${eyeRx}" cy="${eyeY}" r="2" fill="#111111" />`,
    );
  } else {
    layers.push(
      `<circle cx="${eyeLx}" cy="${eyeY}" r="3.4" fill="#111111" />`,
      `<circle cx="${eyeRx}" cy="${eyeY}" r="3.4" fill="#111111" />`,
    );
  }

  // Eyebrows per expression
  const browY = eyeY - 10;
  if (expression === 'angry') {
    layers.push(
      `<line x1="${eyeLx - 6}" y1="${browY - 3}" x2="${eyeLx + 6}" y2="${browY + 3}" stroke="#111111" stroke-width="3" stroke-linecap="round" />`,
      `<line x1="${eyeRx - 6}" y1="${browY + 3}" x2="${eyeRx + 6}" y2="${browY - 3}" stroke="#111111" stroke-width="3" stroke-linecap="round" />`,
    );
  } else if (expression === 'sad' || expression === 'worried') {
    layers.push(
      `<line x1="${eyeLx - 6}" y1="${browY + 3}" x2="${eyeLx + 6}" y2="${browY - 2}" stroke="#111111" stroke-width="2.6" stroke-linecap="round" />`,
      `<line x1="${eyeRx - 6}" y1="${browY - 2}" x2="${eyeRx + 6}" y2="${browY + 3}" stroke="#111111" stroke-width="2.6" stroke-linecap="round" />`,
    );
  } else if (expression === 'confused' || expression === 'thinking') {
    layers.push(
      `<path d="M${eyeLx - 6} ${browY + 1} Q${eyeLx} ${browY - 4} ${eyeLx + 6} ${browY + 1}" fill="none" stroke="#111111" stroke-width="2.6" stroke-linecap="round" />`,
      `<line x1="${eyeRx - 6}" y1="${browY - 3}" x2="${eyeRx + 6}" y2="${browY - 1}" stroke="#111111" stroke-width="2.6" stroke-linecap="round" />`,
    );
  } else if (expression === 'surprised' || expression === 'excited') {
    layers.push(
      `<path d="M${eyeLx - 6} ${browY - 2} Q${eyeLx} ${browY - 8} ${eyeLx + 6} ${browY - 2}" fill="none" stroke="#111111" stroke-width="2.6" stroke-linecap="round" />`,
      `<path d="M${eyeRx - 6} ${browY - 2} Q${eyeRx} ${browY - 8} ${eyeRx + 6} ${browY - 2}" fill="none" stroke="#111111" stroke-width="2.6" stroke-linecap="round" />`,
    );
  } else {
    layers.push(
      `<line x1="${eyeLx - 5}" y1="${browY}" x2="${eyeLx + 5}" y2="${browY}" stroke="#111111" stroke-width="2.4" stroke-linecap="round" />`,
      `<line x1="${eyeRx - 5}" y1="${browY}" x2="${eyeRx + 5}" y2="${browY}" stroke="#111111" stroke-width="2.4" stroke-linecap="round" />`,
    );
  }

  // 9. Glasses accessory
  if (profile.accessories.includes('round_glasses')) {
    layers.push(
      `<circle cx="${eyeLx}" cy="${eyeY}" r="9" fill="none" stroke="#111111" stroke-width="2.4" />`,
      `<circle cx="${eyeRx}" cy="${eyeY}" r="9" fill="none" stroke="#111111" stroke-width="2.4" />`,
      `<line x1="${eyeLx + 9}" y1="${eyeY}" x2="${eyeRx - 9}" y2="${eyeY}" stroke="#111111" stroke-width="2.2" />`,
    );
  } else if (profile.accessories.includes('square_glasses')) {
    layers.push(
      `<rect x="${eyeLx - 9}" y="${eyeY - 7}" width="18" height="14" rx="2" fill="none" stroke="#111111" stroke-width="2.4" />`,
      `<rect x="${eyeRx - 9}" y="${eyeY - 7}" width="18" height="14" rx="2" fill="none" stroke="#111111" stroke-width="2.4" />`,
      `<line x1="${eyeLx + 9}" y1="${eyeY}" x2="${eyeRx - 9}" y2="${eyeY}" stroke="#111111" stroke-width="2.2" />`,
    );
  }

  // 10. Facial Hair
  if (profile.facialHair === 'neat_beard') {
    layers.push(
      `<path d="M${cx - 21} ${headY + 8} Q${cx} ${headY + 34} ${cx + 22} ${headY + 8}" fill="none" stroke="#111111" stroke-width="3.5" stroke-linecap="round" />`,
    );
  } else if (profile.facialHair === 'philosopher_beard') {
    layers.push(
      `<path d="M${cx - 24} ${headY + 6} Q${cx - 18} ${headY + 46} ${cx + 2} ${headY + 52} Q${cx + 20} ${headY + 46} ${cx + 25} ${headY + 6} Q${cx + 2} ${headY + 26} ${cx - 24} ${headY + 6} Z" fill="#EFEFEF" stroke="#111111" stroke-width="3.2" stroke-linejoin="round" />`,
    );
  }

  // 11. Mouth (speech-synced or expression-specific)
  const mouthY = headY + 14;
  const mouthCx = cx + 2;
  if (mouthOpen) {
    layers.push(
      `<ellipse cx="${mouthCx}" cy="${mouthY + 1}" rx="8.5" ry="6" fill="#111111" />`,
    );
  } else if (expression === 'happy' || expression === 'excited') {
    layers.push(
      `<path d="M${mouthCx - 11} ${mouthY - 2} Q${mouthCx} ${mouthY + 11} ${mouthCx + 11} ${mouthY - 2}" fill="none" stroke="#111111" stroke-width="3" stroke-linecap="round" />`,
    );
  } else if (expression === 'sad' || expression === 'angry' || expression === 'worried') {
    layers.push(
      `<path d="M${mouthCx - 9} ${mouthY + 5} Q${mouthCx} ${mouthY - 4} ${mouthCx + 9} ${mouthY + 5}" fill="none" stroke="#111111" stroke-width="3" stroke-linecap="round" />`,
    );
  } else if (expression === 'surprised') {
    layers.push(
      `<circle cx="${mouthCx}" cy="${mouthY + 2}" r="5.5" fill="none" stroke="#111111" stroke-width="3" />`,
    );
  } else if (expression === 'confused' || expression === 'thinking') {
    layers.push(
      `<path d="M${mouthCx - 8} ${mouthY + 2} Q${mouthCx} ${mouthY - 2} ${mouthCx + 8} ${mouthY + 3}" fill="none" stroke="#111111" stroke-width="2.8" stroke-linecap="round" />`,
    );
  } else {
    layers.push(
      `<path d="M${mouthCx - 8} ${mouthY} Q${mouthCx} ${mouthY + 5} ${mouthCx + 8} ${mouthY}" fill="none" stroke="#111111" stroke-width="2.8" stroke-linecap="round" />`,
    );
  }

  const groupTransform = facing === 'left' ? ` transform="translate(260, 0) scale(-1, 1)"` : '';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 320" width="260" height="320">`,
    `  <!-- Book2Play Modular Character: ${profile.name} (${profile.characterId}) | pose=${pose} | expression=${expression} -->`,
    `  <g${groupTransform}>`,
    ...layers.map((l) => `    ${l}`),
    `  </g>`,
    `</svg>`,
  ].join('\n');
}
