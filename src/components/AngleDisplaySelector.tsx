import React from "react";
import { AngleDisplayMode } from "../types";
import { ANGLE_DISPLAY_MODES } from "../utils/angleDisplay";

interface AngleDisplaySelectorProps {
  value: AngleDisplayMode;
  onChange: (mode: AngleDisplayMode) => void;
  hasPrimary?: boolean;
  hasSecondary?: boolean;
  compact?: boolean;
  label?: string;
}

export const AngleDisplaySelector: React.FC<AngleDisplaySelectorProps> = ({
  value,
  onChange,
  hasPrimary = false,
  hasSecondary = false,
  compact = false,
  label = "Углы:",
}) => {
  return (
    <div
      className={`inline-flex items-center bg-[var(--bg-subtle)] border border-[var(--border-main)] rounded-md ${
        compact ? "p-0.5 gap-0.5" : "p-0.5 gap-1"
      }`}
    >
      {label && (
        <span
          className={`text-[var(--text-secondary)] font-medium select-none ${
            compact ? "text-[10.5px] pl-1.5 pr-1" : "text-[11px] pl-2 pr-1"
          }`}
        >
          {label}
        </span>
      )}
      {ANGLE_DISPLAY_MODES.map((mode) => {
        const isActive = value === mode.id;
        const activeClasses =
          mode.id === "secondary"
            ? "bg-sky-600 text-white shadow-xs"
            : mode.id === "none"
            ? "bg-slate-600 text-white shadow-xs"
            : "bg-[var(--accent)] text-white shadow-xs";

        const showPrimaryDot = !isActive && mode.id === "primary" && hasPrimary;
        const showSecondaryDot = !isActive && mode.id === "secondary" && hasSecondary;

        return (
          <button
            key={mode.id}
            type="button"
            onClick={() => onChange(mode.id)}
            title={mode.description}
            className={`inline-flex items-center gap-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
              compact ? "px-1.5 py-0.5 text-[10.5px]" : "px-2 py-1 text-[11px]"
            } ${
              isActive
                ? `${activeClasses} font-semibold`
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] font-medium"
            }`}
          >
            {showPrimaryDot && (
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
            )}
            {showSecondaryDot && (
              <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0" />
            )}
            <span>{mode.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
};
