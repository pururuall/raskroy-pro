import type { AngleDisplayMode, CuttingPattern, Part, PlacedPart } from "../types";

export interface AngleDisplayModeMeta {
  id: AngleDisplayMode;
  shortLabel: string;
  tabTag: string;
  label: string;
  description: string;
}

export const ANGLE_DISPLAY_MODES: AngleDisplayModeMeta[] = [
  {
    id: "primary",
    shortLabel: "Пл. 1",
    tabTag: "Пл.1",
    label: "Осн. углы (Плоскость 1)",
    description: "Показывать основные углы реза (плоскость 1) на схемах и в отчёте А4",
  },
  {
    id: "secondary",
    shortLabel: "Доп. Пл.2",
    tabTag: "Пл.2",
    label: "Доп. углы (Плоскость 2)",
    description: "Показывать дополнительные углы наклона диска (плоскость 2) на схемах и в отчёте А4",
  },
  {
    id: "both",
    shortLabel: "1 + 2",
    tabTag: "1+2",
    label: "Обе плоскости (Пл. 1 + Пл. 2)",
    description: "Выводить одновременно основные и дополнительные углы для текущей вкладки",
  },
  {
    id: "none",
    shortLabel: "Скрыть",
    tabTag: "Скр.",
    label: "Без углов",
    description: "Скрыть скосы и значения углов на схемах раскроя и в отчёте А4",
  },
];

export function getAngleDisplayModeMeta(mode: AngleDisplayMode): AngleDisplayModeMeta {
  return ANGLE_DISPLAY_MODES.find((m) => m.id === mode) || ANGLE_DISPLAY_MODES[0];
}

export function isNonRightAngle(angle?: number): boolean {
  return Math.abs((angle ?? 90) - 90) >= 0.05;
}

/**
 * Inspects a list of parts or pattern parts to check which cutting angle planes are used.
 */
export function detectAnglePlanesInParts(
  parts: Array<Pick<PlacedPart, "angle_left" | "angle_right" | "angle_extra_left" | "angle_extra_right">>
): { hasPrimary: boolean; hasSecondary: boolean } {
  let hasPrimary = false;
  let hasSecondary = false;
  for (const p of parts) {
    if (isNonRightAngle(p.angle_left) || isNonRightAngle(p.angle_right)) {
      hasPrimary = true;
    }
    if (isNonRightAngle(p.angle_extra_left) || isNonRightAngle(p.angle_extra_right)) {
      hasSecondary = true;
    }
    if (hasPrimary && hasSecondary) break;
  }
  return { hasPrimary, hasSecondary };
}

export function detectAnglePlanesInPatterns(patterns: CuttingPattern[]): {
  hasPrimary: boolean;
  hasSecondary: boolean;
} {
  let hasPrimary = false;
  let hasSecondary = false;
  for (const pat of patterns) {
    const res = detectAnglePlanesInParts(pat.parts);
    if (res.hasPrimary) hasPrimary = true;
    if (res.hasSecondary) hasSecondary = true;
    if (hasPrimary && hasSecondary) break;
  }
  return { hasPrimary, hasSecondary };
}

/**
 * Picks a sensible default angle display mode when opening/importing a tab:
 * - if primary angles are 90°/90° and only secondary angles exist => 'secondary'
 * - if both planes have non-90° angles => 'both'
 * - otherwise => 'primary'
 */
export function inferDefaultAngleDisplayMode(parts: Part[]): AngleDisplayMode {
  const { hasPrimary, hasSecondary } = detectAnglePlanesInParts(parts);
  if (!hasPrimary && hasSecondary) return "secondary";
  if (hasPrimary && hasSecondary) return "both";
  return "primary";
}

function formatCornerLabel(
  primaryAngle: number,
  secondaryAngle: number,
  mode: AngleDisplayMode
): string {
  if (mode === "none") return "";
  const has1 = isNonRightAngle(primaryAngle);
  const has2 = isNonRightAngle(secondaryAngle);
  if (mode === "primary") return has1 ? `${primaryAngle}°` : "";
  if (mode === "secondary") return has2 ? `П2:${secondaryAngle}°` : "";
  // mode === "both"
  if (has1 && has2) return `${primaryAngle}°/${secondaryAngle}°`;
  if (has1) return `${primaryAngle}°`;
  if (has2) return `П2:${secondaryAngle}°`;
  return "";
}

export interface EffectivePartAngles {
  aL: number;
  aR: number;
  eL: number;
  eR: number;
  hasPrimary: boolean;
  hasSecondary: boolean;
  bevelLeft: number;
  bevelRight: number;
  leftDiagramLabel: string;
  rightDiagramLabel: string;
  showPrimaryEdgeL: boolean;
  showPrimaryEdgeR: boolean;
  showSecondaryEdgeL: boolean;
  showSecondaryEdgeR: boolean;
  showPrimaryTag: boolean;
  showSecondaryTag: boolean;
  glyphLeft: number;
  glyphRight: number;
}

/**
 * Computes consistent bevel geometry, SVG bar corner readouts, edge highlights, and
 * sequence chip visibility for one placed part according to the active tab's AngleDisplayMode.
 */
export function getEffectivePartAngles(
  part: Pick<PlacedPart, "angle_left" | "angle_right" | "angle_extra_left" | "angle_extra_right">,
  mode: AngleDisplayMode
): EffectivePartAngles {
  const aL = part.angle_left ?? 90;
  const aR = part.angle_right ?? 90;
  const eL = part.angle_extra_left ?? 90;
  const eR = part.angle_extra_right ?? 90;

  const has1L = isNonRightAngle(aL);
  const has1R = isNonRightAngle(aR);
  const has2L = isNonRightAngle(eL);
  const has2R = isNonRightAngle(eR);
  const hasPrimary = has1L || has1R;
  const hasSecondary = has2L || has2R;

  let bevelLeft = 90;
  let bevelRight = 90;
  if (mode === "primary") {
    bevelLeft = aL;
    bevelRight = aR;
  } else if (mode === "secondary") {
    bevelLeft = eL;
    bevelRight = eR;
  } else if (mode === "both") {
    bevelLeft = has1L ? aL : eL;
    bevelRight = has1R ? aR : eR;
  }

  const showPrimaryTag = (mode === "primary" || mode === "both") && hasPrimary;
  const showSecondaryTag = (mode === "secondary" || mode === "both") && hasSecondary;

  return {
    aL,
    aR,
    eL,
    eR,
    hasPrimary,
    hasSecondary,
    bevelLeft,
    bevelRight,
    leftDiagramLabel: formatCornerLabel(aL, eL, mode),
    rightDiagramLabel: formatCornerLabel(aR, eR, mode),
    showPrimaryEdgeL: (mode === "primary" || mode === "both") && has1L,
    showPrimaryEdgeR: (mode === "primary" || mode === "both") && has1R,
    showSecondaryEdgeL: (mode === "secondary" || mode === "both") && has2L,
    showSecondaryEdgeR: (mode === "secondary" || mode === "both") && has2R,
    showPrimaryTag,
    showSecondaryTag,
    glyphLeft: mode === "secondary" ? eL : mode === "none" ? 90 : bevelLeft,
    glyphRight: mode === "secondary" ? eR : mode === "none" ? 90 : bevelRight,
  };
}

/**
 * Formats clipboard/summary angle text respecting the selected display mode.
 */
export function formatClipboardAngles(
  part: Pick<PlacedPart, "angle_left" | "angle_right" | "angle_extra_left" | "angle_extra_right">,
  mode: AngleDisplayMode
): string {
  if (mode === "none") return "";
  const aL = part.angle_left ?? 90;
  const aR = part.angle_right ?? 90;
  const eL = part.angle_extra_left ?? 90;
  const eR = part.angle_extra_right ?? 90;

  if (mode === "primary") {
    return ` (∠${aL}°/∠${aR}°)`;
  }
  if (mode === "secondary") {
    return ` (Пл.2: ∠${eL}°/∠${eR}°)`;
  }
  // mode === "both"
  const hasExtra = isNonRightAngle(eL) || isNonRightAngle(eR);
  return hasExtra ? ` (∠${aL}°/∠${aR}° [Пл.2: ∠${eL}°/∠${eR}°])` : ` (∠${aL}°/∠${aR}°)`;
}
