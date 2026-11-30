import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  AngleDisplayMode,
  BarDensity,
  CUTTING_ALGORITHMS,
  CuttingAlgorithm,
  CuttingPattern,
} from "../types";
import { Printer, Copy, Check, Cpu } from "lucide-react";
import { ResizeHandle } from "./ResizeHandle";
import { AngleDisplaySelector } from "./AngleDisplaySelector";
import {
  detectAnglePlanesInPatterns,
  formatClipboardAngles,
  getAngleDisplayModeMeta,
  getEffectivePartAngles,
} from "../utils/angleDisplay";

interface CuttingVisualizerProps {
  patterns: CuttingPattern[];
  hoveredLength: number | null;
  onHoverLength: (length: number | null) => void;
  onOpenReport?: () => void;
  barDensity?: BarDensity;
  onBarDensityChange?: (density: BarDensity) => void;
  angleDisplayMode?: AngleDisplayMode;
  onAngleDisplayModeChange?: (mode: AngleDisplayMode) => void;
  trimLeft?: number;
  trimRight?: number;
  activeAlgorithm?: CuttingAlgorithm;
  onOpenAlgorithmSettings?: () => void;
}

interface SegmentPalette {
  fill: string;
  stroke: string;
  text: string;
  angleText: string;
}

// High-contrast industrial colors inspired by architectural drawings (no AI gradients)
const SEGMENT_PALETTE: SegmentPalette[] = [
  { fill: "#1e3a5f", stroke: "#0f233d", text: "#ffffff", angleText: "#cbd5e1" },
  { fill: "#d97706", stroke: "#b45309", text: "#ffffff", angleText: "#fef3c7" },
  { fill: "#0f766e", stroke: "#115e59", text: "#ffffff", angleText: "#ccfbf1" },
  { fill: "#2563eb", stroke: "#1d4ed8", text: "#ffffff", angleText: "#dbeafe" },
  { fill: "#475569", stroke: "#334155", text: "#ffffff", angleText: "#e2e8f0" },
];

const HOVER_PALETTE: SegmentPalette = {
  fill: "var(--accent)",
  stroke: "var(--accent-hover)",
  text: "#ffffff",
  angleText: "#ffedd5",
};

function getPartPalette(len: number, label: string | undefined, isHovered: boolean): SegmentPalette {
  if (isHovered) return HOVER_PALETTE;
  const intLen = Math.round(len * 100);
  const seed = label
    ? label.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), intLen)
    : intLen * 17;
  return SEGMENT_PALETTE[Math.abs(seed) % SEGMENT_PALETTE.length];
}

/**
 * Computes horizontal cut slant (px) from angle in degrees.
 * 90° => 0px; <90° => positive slant; >90° => negative slant.
 */
function computeBevelOffset(angleDeg: number, height: number, maxWidth: number): number {
  const clamped = Math.max(15, Math.min(165, angleDeg));
  if (Math.abs(clamped - 90) < 0.5) return 0;

  const rad = (clamped * Math.PI) / 180;
  // At 45°: cot(45°) = 1 => shift by ~0.7 * height so miter slope is unmistakable
  const raw = height * 0.7 * (1 / Math.tan(rad));
  const limit = Math.min(height * 0.85, maxWidth * 0.28);
  return Math.max(-limit, Math.min(limit, raw));
}

function SmallCutShapeGlyph({ left, right }: { left: number; right: number }) {
  const w = 22;
  const h = 11;
  const lOff = left === 90 ? 0 : left < 90 ? 4 : -4;
  const rOff = right === 90 ? 0 : right < 90 ? 4 : -4;

  const tlX = lOff >= 0 ? 1 : 1 - lOff;
  const blX = lOff >= 0 ? 1 + lOff : 1;
  const trX = rOff >= 0 ? w - 1 : w - 1 + rOff;
  const brX = rOff >= 0 ? w - 1 - rOff : w - 1;

  return (
    <svg width={w} height={h} className="shrink-0 stroke-current fill-current/15">
      <polygon
        points={`${tlX},1 ${trX},1 ${brX},${h - 1} ${blX},${h - 1}`}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface BarSvgProps {
  pattern: CuttingPattern;
  barHeight: number;
  hoveredLength: number | null;
  onHoverLength: (length: number | null) => void;
  angleDisplayMode: AngleDisplayMode;
  trimLeft?: number;
  trimRight?: number;
}

const PatternSvgBar: React.FC<BarSvgProps> = ({
  pattern,
  barHeight,
  hoveredLength,
  onHoverLength,
  angleDisplayMode,
  trimLeft = 0,
  trimRight = 0,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [barWidth, setBarWidth] = useState<number>(680);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setBarWidth(el.clientWidth || 680);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setBarWidth(entry.contentRect.width);
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const totalLen = Math.max(1, pattern.stock_length);
  const isReusable = pattern.remnant_type === "Reusable";
  const scale = barWidth / totalLen;
  const patternId = `hatch-${pattern.stock_length}-${isReusable ? "re" : "ws"}`;

  let cursorX = trimLeft * scale;

  return (
    <div
      ref={containerRef}
      className="w-full rounded border border-[var(--border-main)] bg-[var(--bar-track)] overflow-hidden"
      style={{ height: barHeight }}
    >
      <svg
        width={barWidth}
        height={barHeight}
        viewBox={`0 0 ${barWidth} ${barHeight}`}
        className="block select-none"
      >
        <defs>
          <pattern
            id={patternId}
            width="8"
            height="8"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="8"
              stroke={isReusable ? "var(--bar-reusable-stroke)" : "var(--bar-waste-stroke)"}
              strokeWidth="2"
            />
          </pattern>
        </defs>

        {pattern.parts.map((part, idx) => {
          // Use exact start_pos/end_pos if available, or sequential fallback
          const xStart =
            typeof part.start_pos === "number" ? part.start_pos * scale : cursorX;
          const xEnd =
            typeof part.end_pos === "number"
              ? part.end_pos * scale
              : xStart + part.length * scale;
          const w = Math.max(4, xEnd - xStart);
          cursorX = xEnd;

          const eff = getEffectivePartAngles(part, angleDisplayMode);
          const lSlant = computeBevelOffset(eff.bevelLeft, barHeight, w);
          const rSlant = computeBevelOffset(eff.bevelRight, barHeight, w);

          // Left < 90 => top outer, bottom inner (\); Left > 90 => top inner, bottom outer (/)
          const tlX = lSlant >= 0 ? xStart + 0.5 : xStart + Math.abs(lSlant) + 0.5;
          const blX = lSlant >= 0 ? xStart + lSlant + 0.5 : xStart + 0.5;

          // Right < 90 => top outer, bottom inner (/); Right > 90 => top inner, bottom outer (\)
          const trX = rSlant >= 0 ? xEnd - 0.5 : xEnd - Math.abs(rSlant) - 0.5;
          const brX = rSlant >= 0 ? xEnd - rSlant - 0.5 : xEnd - 0.5;

          const safeLeft = Math.max(tlX, blX);
          const safeRight = Math.min(trX, brX);
          const safeWidth = Math.max(0, safeRight - safeLeft);

          const isHovered = hoveredLength === part.length;
          const palette = getPartPalette(part.length, part.label, isHovered);

          const angleFontSize = safeWidth < 130 ? 8 : 9;
          const leftNeedPx = eff.leftDiagramLabel
            ? Math.max(24, eff.leftDiagramLabel.length * (angleFontSize * 0.62) + 8)
            : 0;
          const rightNeedPx = eff.rightDiagramLabel
            ? Math.max(24, eff.rightDiagramLabel.length * (angleFontSize * 0.62) + 8)
            : 0;
          const canShowCorners = safeWidth >= leftNeedPx + rightNeedPx + 28;
          const showLeftAngle = Boolean(eff.leftDiagramLabel) && canShowCorners;
          const showRightAngle = Boolean(eff.rightDiagramLabel) && canShowCorners;

          const textStart = safeLeft + (showLeftAngle ? leftNeedPx : 0);
          const textEnd = safeRight - (showRightAngle ? rightNeedPx : 0);
          const innerTextWidth = Math.max(0, textEnd - textStart);
          const centerX = (textStart + textEnd) / 2;

          const fullText = part.label ? `${part.label} · ${part.length}` : `${part.length}`;
          const lenText = `${part.length}`;
          const fullTextNeedPx = fullText.length * 7.6 + 14;
          const lenTextNeedPx = lenText.length * 7.2 + 8;

          const mainLabel =
            part.label && innerTextWidth >= fullTextNeedPx
              ? fullText
              : innerTextWidth >= Math.max(28, lenTextNeedPx)
              ? lenText
              : "";

          const fontSize = innerTextWidth >= 42 ? (barHeight <= 30 ? 11.5 : 12.5) : 9.5;
          const leftAngleColor =
            angleDisplayMode === "secondary" && !isHovered ? "#e0f2fe" : palette.angleText;
          const rightAngleColor =
            angleDisplayMode === "secondary" && !isHovered ? "#e0f2fe" : palette.angleText;

          return (
            <g
              key={idx}
              onMouseEnter={() => onHoverLength(part.length)}
              onMouseLeave={() => onHoverLength(null)}
              className="cursor-pointer"
            >
              <title>
                {`${part.label ? part.label + " • " : ""}${part.length} мм | Пл.1: L=${eff.aL}°, R=${eff.aR}°${
                  eff.hasSecondary ? ` | Пл.2 (наклон): L2=${eff.eL}°, R2=${eff.eR}°` : ""
                }`}
              </title>

              <polygon
                points={`${tlX},1 ${trX},1 ${brX},${barHeight - 1} ${blX},${barHeight - 1}`}
                fill={palette.fill}
                stroke={palette.stroke}
                strokeWidth="1.2"
                strokeLinejoin="round"
              />

              {/* Highlighted Primary cut edge strokes */}
              {eff.showPrimaryEdgeL && (
                <line
                  x1={tlX}
                  y1={1.5}
                  x2={blX}
                  y2={barHeight - 1.5}
                  stroke="#fbbf24"
                  strokeWidth="2"
                />
              )}
              {eff.showPrimaryEdgeR && (
                <line
                  x1={trX}
                  y1={1.5}
                  x2={brX}
                  y2={barHeight - 1.5}
                  stroke="#fbbf24"
                  strokeWidth="2"
                />
              )}

              {/* Secondary plane (Пл. 2) edge highlight: solid sky bevel in secondary mode, dashed alongside primary in both mode */}
              {eff.showSecondaryEdgeL && (
                <line
                  x1={tlX + (eff.showPrimaryEdgeL ? 4 : 0)}
                  y1={eff.showPrimaryEdgeL ? 2 : 1.5}
                  x2={blX + (eff.showPrimaryEdgeL ? 4 : 0)}
                  y2={barHeight - (eff.showPrimaryEdgeL ? 2 : 1.5)}
                  stroke="#38bdf8"
                  strokeWidth={eff.showPrimaryEdgeL ? 1.6 : 2.1}
                  strokeDasharray={eff.showPrimaryEdgeL ? "3 2" : undefined}
                />
              )}
              {eff.showSecondaryEdgeR && (
                <line
                  x1={trX - (eff.showPrimaryEdgeR ? 4 : 0)}
                  y1={eff.showPrimaryEdgeR ? 2 : 1.5}
                  x2={brX - (eff.showPrimaryEdgeR ? 4 : 0)}
                  y2={barHeight - (eff.showPrimaryEdgeR ? 2 : 1.5)}
                  stroke="#38bdf8"
                  strokeWidth={eff.showPrimaryEdgeR ? 1.6 : 2.1}
                  strokeDasharray={eff.showPrimaryEdgeR ? "3 2" : undefined}
                />
              )}

              {/* Left / Right corner angle readouts when space allows */}
              {showLeftAngle && (
                <text
                  x={safeLeft + 4}
                  y={barHeight / 2 + 3.5}
                  fill={leftAngleColor}
                  fontSize={angleFontSize}
                  fontFamily="ui-monospace, monospace"
                  fontWeight="600"
                  textAnchor="start"
                >
                  {eff.leftDiagramLabel}
                </text>
              )}

              {showRightAngle && (
                <text
                  x={safeRight - 4}
                  y={barHeight / 2 + 3.5}
                  fill={rightAngleColor}
                  fontSize={angleFontSize}
                  fontFamily="ui-monospace, monospace"
                  fontWeight="600"
                  textAnchor="end"
                >
                  {eff.rightDiagramLabel}
                </text>
              )}

              {/* Centered Length (and optional mark) */}
              {mainLabel && (
                <text
                  x={centerX}
                  y={barHeight / 2 + 4}
                  fill={palette.text}
                  fontSize={fontSize}
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {mainLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* Optional leading edge trim */}
        {trimLeft > 0 && (
          <g>
            <title>{`Торцовка левой кромки: ${trimLeft} мм`}</title>
            <rect
              x={0}
              y={1}
              width={Math.max(2, trimLeft * scale)}
              height={barHeight - 2}
              fill={`url(#${patternId})`}
              stroke="var(--bar-waste-stroke)"
              strokeWidth="1"
            />
          </g>
        )}

        {/* Remnant segment */}
        {pattern.remnant_length > 0 && (() => {
          const remStart = Math.max(
            0,
            (pattern.stock_length - pattern.remnant_length - trimRight) * scale
          );
          const remW = Math.max(2, pattern.remnant_length * scale);
          return (
            <g>
              <title>
                {isReusable
                  ? `Деловой остаток на склад: ${pattern.remnant_length} мм`
                  : `Невозвратный отход: ${pattern.remnant_length} мм`}
              </title>
              <rect
                x={remStart + 0.5}
                y={1}
                width={Math.max(1, remW - 1)}
                height={barHeight - 2}
                fill={isReusable ? "var(--bar-reusable-fill)" : `url(#${patternId})`}
                stroke={isReusable ? "var(--bar-reusable-stroke)" : "var(--bar-waste-stroke)"}
                strokeWidth="1"
              />
              {remW >= 32 && (
                <text
                  x={remStart + remW / 2}
                  y={barHeight / 2 + 3.5}
                  fill={isReusable ? "var(--bar-reusable-text)" : "var(--bar-waste-text)"}
                  fontSize="10"
                  fontFamily="ui-monospace, monospace"
                  fontWeight={isReusable ? "700" : "500"}
                  textAnchor="middle"
                >
                  {isReusable ? `+${pattern.remnant_length}` : `${pattern.remnant_length}`}
                </text>
              )}
            </g>
          );
        })()}

        {/* Optional trailing edge trim */}
        {trimRight > 0 && (
          <g>
            <title>{`Торцовка правой кромки: ${trimRight} мм`}</title>
            <rect
              x={Math.max(0, barWidth - Math.max(2, trimRight * scale))}
              y={1}
              width={Math.max(2, trimRight * scale)}
              height={barHeight - 2}
              fill={`url(#${patternId})`}
              stroke="var(--bar-waste-stroke)"
              strokeWidth="1"
            />
          </g>
        )}
      </svg>
    </div>
  );
};

export const CuttingVisualizer: React.FC<CuttingVisualizerProps> = ({
  patterns,
  hoveredLength,
  onHoverLength,
  onOpenReport,
  barDensity = "compact",
  onBarDensityChange,
  angleDisplayMode = "primary",
  onAngleDisplayModeChange,
  trimLeft = 0,
  trimRight = 0,
  activeAlgorithm = "auto",
  onOpenAlgorithmSettings,
}) => {
  const activeAlgoInfo =
    CUTTING_ALGORITHMS.find((a) => a.id === activeAlgorithm) || CUTTING_ALGORITHMS[0];
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [localAngleMode, setLocalAngleMode] = useState<AngleDisplayMode>(angleDisplayMode);
  const effectiveAngleMode = onAngleDisplayModeChange ? angleDisplayMode : localAngleMode;
  const setAngleMode = onAngleDisplayModeChange || setLocalAngleMode;
  const [listMaxHeight, setListMaxHeight] = useState<number>(620);

  const { hasPrimary, hasSecondary } = useMemo(
    () => detectAnglePlanesInPatterns(patterns),
    [patterns]
  );
  const modeMeta = getAngleDisplayModeMeta(effectiveAngleMode);

  const barHeight = barDensity === "compact" ? 28 : barDensity === "normal" ? 36 : 44;

  const handlePrint = () => {
    if (onOpenReport) {
      onOpenReport();
    } else {
      window.print();
    }
  };

  const copyPatternText = (pattern: CuttingPattern, index: number) => {
    const partsStr = pattern.parts
      .map((p) => {
        const mark = p.label ? `[${p.label}] ` : "";
        const ang = formatClipboardAngles(p, effectiveAngleMode);
        return `${mark}${p.length} мм${ang}`;
      })
      .join(" + ");
    const text = `Карта #${index + 1} (${pattern.count} шт. по ${pattern.stock_length} мм): ${partsStr} | Остаток: ${pattern.remnant_length} мм`;
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 1500);
  };

  if (patterns.length === 0) {
    return (
      <div className="bg-[var(--bg-surface)] border border-[var(--border-main)] rounded-lg p-12 text-center text-[var(--text-muted)] text-xs font-mono">
        Нет данных для отображения. Заполните спецификацию и нажмите «Обновить».
      </div>
    );
  }

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-main)] rounded-lg overflow-hidden flex flex-col">
      <div className="p-3.5 pb-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between flex-wrap gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Карты раскроя ({patterns.length} типов)
            </h3>
            {onOpenAlgorithmSettings && (
              <button
                type="button"
                onClick={onOpenAlgorithmSettings}
                className="inline-flex items-center gap-1 text-[10.5px] font-medium px-2 py-0.5 rounded bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)] border border-[var(--border-main)] transition-colors cursor-pointer"
                title={activeAlgoInfo.howItWorks}
              >
                <Cpu className="w-3 h-3 text-[var(--accent)]" />
                <span>{activeAlgoInfo.name}</span>
              </button>
            )}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 flex items-center gap-2 flex-wrap">
            <span
              className={
                effectiveAngleMode === "secondary"
                  ? "text-sky-600 dark:text-sky-400 font-medium"
                  : effectiveAngleMode === "none"
                  ? "text-[var(--text-muted)]"
                  : "text-[var(--text-secondary)]"
              }
            >
              На этой вкладке показаны: {modeMeta.label}
            </span>
            <span className="text-[var(--text-muted)]">
              • применяется к картам и отчёту А4 (сохраняется для вкладки)
            </span>
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Bar Thickness Toggle */}
          {onBarDensityChange && (
            <div className="flex items-center bg-[var(--bg-subtle)] border border-[var(--border-main)] rounded p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onBarDensityChange("compact")}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  barDensity === "compact"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
                title="Узкие компактные полосы (28 px)"
              >
                Узкие
              </button>
              <button
                type="button"
                onClick={() => onBarDensityChange("normal")}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  barDensity === "normal"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
                title="Средняя высота полос (36 px)"
              >
                Средние
              </button>
              <button
                type="button"
                onClick={() => onBarDensityChange("tall")}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  barDensity === "tall"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
                title="Широкие полосы (44 px)"
              >
                Крупные
              </button>
            </div>
          )}

          {/* Per-Tab Angle Plane Display Switcher */}
          <AngleDisplaySelector
            value={effectiveAngleMode}
            onChange={setAngleMode}
            hasPrimary={hasPrimary}
            hasSecondary={hasSecondary}
            compact
          />

          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 text-xs text-[var(--text-primary)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] px-3 py-1.5 rounded border border-[var(--border-main)] transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            <span>Печать карт</span>
          </button>
        </div>
      </div>

      {/* Scrollable & Vertically Resizable Pattern List */}
      <div
        className="overflow-y-auto p-3 space-y-2.5"
        style={{ maxHeight: listMaxHeight }}
      >
        {patterns.map((pattern, pIdx) => {
          const isReusable = pattern.remnant_type === "Reusable";

          return (
            <div
              key={pIdx}
              className="bg-[var(--bg-subtle)] border border-[var(--border-main)] rounded-lg p-2.5 hover:border-[var(--accent)]/40 transition-colors"
            >
              {/* Pattern Header */}
              <div className="flex items-center justify-between gap-2 mb-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-[var(--text-muted)] font-mono text-[11px]">
                    #{pIdx + 1}
                  </span>
                  <span className="font-semibold text-[var(--text-primary)] font-mono">
                    {pattern.count} хлыст{pattern.count === 1 ? "" : pattern.count < 5 ? "а" : "ов"}
                  </span>
                  <span className="text-[var(--text-muted)] font-mono text-[11px]">
                    L={pattern.stock_length} мм
                  </span>
                </div>

                <div className="flex items-center gap-2.5 font-mono text-[11px]">
                  <span className="text-[var(--text-secondary)]">
                    Расход: <strong className="text-[var(--text-primary)]">{pattern.used_length} мм</strong>
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                      isReusable
                        ? "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/25"
                        : "bg-[var(--bg-muted)] text-[var(--text-secondary)] border-[var(--border-main)]"
                    }`}
                  >
                    {isReusable
                      ? `Деловой остаток: ${pattern.remnant_length} мм`
                      : `Отход: ${pattern.remnant_length} мм`}
                  </span>
                  <button
                    onClick={() => copyPatternText(pattern, pIdx)}
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded transition-colors cursor-pointer"
                    title="Скопировать строку карты"
                  >
                    {copiedIndex === pIdx ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Vector SVG Bar with Real Geometric Bevels */}
              <PatternSvgBar
                pattern={pattern}
                barHeight={barHeight}
                hoveredLength={hoveredLength}
                onHoverLength={onHoverLength}
                angleDisplayMode={effectiveAngleMode}
                trimLeft={trimLeft}
                trimRight={trimRight}
              />

              {/* Compact Visual Angle Sequence Chips */}
              <div className="mt-2 text-[11px] font-mono flex items-center gap-1.5 flex-wrap">
                <span className="text-[var(--text-secondary)]">Распил:</span>
                {pattern.parts.map((p, idx) => {
                  const eff = getEffectivePartAngles(p, effectiveAngleMode);
                  const showGlyph = eff.showPrimaryTag || eff.showSecondaryTag;
                  const isHovered = hoveredLength === p.length;

                  return (
                    <span
                      key={idx}
                      onMouseEnter={() => onHoverLength(p.length)}
                      onMouseLeave={() => onHoverLength(null)}
                      className={`px-1.5 py-0.5 rounded border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                        isHovered
                          ? "bg-[var(--accent)] text-white border-[var(--accent)] font-medium"
                          : "bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-main)]"
                      }`}
                    >
                      {showGlyph && <SmallCutShapeGlyph left={eff.glyphLeft} right={eff.glyphRight} />}
                      {p.label && (
                        <span className={isHovered ? "text-white/90 font-sans" : "text-[var(--text-secondary)] font-sans"}>
                          {p.label}:
                        </span>
                      )}
                      <span className="font-semibold">{p.length}</span>
                      {eff.showPrimaryTag && (
                        <span className={isHovered ? "text-amber-100" : "text-amber-600 dark:text-amber-400 font-medium"}>
                          ({eff.aL}°/{eff.aR}°)
                        </span>
                      )}
                      {eff.showSecondaryTag && (
                        <span className={isHovered ? "text-sky-100" : "text-sky-600 dark:text-sky-400 font-medium"}>
                          [Пл.2:{eff.eL}°/{eff.eR}°]
                        </span>
                      )}
                    </span>
                  );
                })}
                <span className="text-[var(--text-muted)]">&rarr;</span>
                <span
                  className={
                    isReusable
                      ? "text-sky-600 font-semibold"
                      : "text-[var(--text-secondary)]"
                  }
                >
                  ост. {pattern.remnant_length} мм
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Vertical Height Resizer */}
      <ResizeHandle
        orientation="horizontal"
        onResize={(dy) =>
          setListMaxHeight((prev) => Math.max(200, Math.min(1100, prev + dy)))
        }
        onReset={() => setListMaxHeight(620)}
      />
    </div>
  );
};
