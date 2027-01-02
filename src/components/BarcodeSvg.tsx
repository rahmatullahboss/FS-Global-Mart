import React from 'react';
import {
  encodeCode128BPattern,
  encodeProductBarcodePattern,
  patternToBarRuns,
} from '../shared/code128';

/**
 * Pure TypeScript ISO/IEC 15417 Code 128B encoder helper (retained for backward compatibility).
 */
export function encodeCode128B(rawValue: string): {
  bars: Array<{ x: number; w: number }>;
  totalModules: number;
} {
  const sanitized = rawValue.replace(/[^\x20-\x7e]/g, '').slice(0, 48) || 'FSM-0000';
  const pattern = encodeCode128BPattern(sanitized);
  return patternToBarRuns(pattern, 10);
}

interface BarcodeSvgProps {
  value: string;
  height?: number;
  showLabel?: boolean;
  className?: string;
}

export const BarcodeSvg: React.FC<BarcodeSvgProps> = ({
  value,
  height = 46,
  showLabel = true,
  className = '',
}) => {
  const sanitized = value.replace(/[^\x20-\x7e]/g, '').slice(0, 48) || 'FSM-0000';
  const pattern = encodeProductBarcodePattern(sanitized);
  const { bars, totalModules } = patternToBarRuns(pattern, 10);

  return (
    <div className={`inline-flex flex-col items-center ${className}`}>
      <svg
        role="img"
        aria-label={`Code 128 barcode for ${sanitized}`}
        viewBox={`0 0 ${totalModules} ${height}`}
        className="w-full max-w-[260px] h-auto bg-white"
        preserveAspectRatio="xMidYMid meet"
      >
        <rect x={0} y={0} width={totalModules} height={height} fill="#ffffff" />
        {bars.map((bar, idx) => (
          <rect key={idx} x={bar.x} y={0} width={bar.w} height={height} fill="#000000" />
        ))}
      </svg>
      {showLabel && (
        <span className="mt-1 font-mono text-[11px] tracking-[0.18em] text-slate-900">
          {sanitized}
        </span>
      )}
    </div>
  );
};
