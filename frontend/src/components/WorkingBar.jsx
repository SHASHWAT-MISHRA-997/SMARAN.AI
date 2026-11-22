import React, { useEffect, useState } from 'react';

/**
 * A bar that moves while the AI works: what it is doing, about how far it
 * is, and the seconds so far. A spinner alone for two minutes looked as
 * though nothing was happening (owner, 2026-11-22). The percentage is an
 * estimate from how long such a job usually takes - it creeps toward 90 %
 * and finishes when the answer arrives - so it says "about".
 */
export default function WorkingBar({ busy, label = 'Working', expectSeconds = 60, className = '' }) {
  const [started, setStarted] = useState(0);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!busy) { setStarted(0); return undefined; }
    setStarted(Date.now());
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  if (!busy || !started) return null;
  const seconds = Math.round((Date.now() - started) / 1000);
  const percent = Math.min(90, Math.round(90 * (1 - Math.exp(-seconds / (expectSeconds * 0.55)))));
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={label} className={`space-y-1 ${className}`}>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
        <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 transition-all duration-700" style={{ width: `${Math.max(3, percent)}%` }} />
      </div>
      <p className="flex justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
        <span>{label}… about {percent}%</span>
        <span>{seconds} s</span>
      </p>
    </div>
  );
}
