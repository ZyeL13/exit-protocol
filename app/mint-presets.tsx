"use client";

import React from "react";

const presets = [
  { symbol: "wSOL", mint: "So11111111111111111111111111111111111111112" },
  { symbol: "BLESS", mint: "A1t2UviBYwyfYZDJyKY2W6Td8ritgsCriUDuNaAQN49S" },
  { symbol: "POPCAT", mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr" }
] as const;

export function MintPresets({ onSelect }: { onSelect: (mint: string) => void }) {
  return <div className="mint-presets" role="group" aria-label="Example token mints">
    {presets.map(preset => <button type="button" className="text-button" key={preset.mint}
      onClick={() => onSelect(preset.mint)}>{`LOAD ${preset.symbol} ↗`}</button>)}
  </div>;
}
