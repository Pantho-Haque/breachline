// The BREACHLINE wordmark, drawn (not a font): angular letters on one grid, so it looks the same on every device.
// Each letter is a stroked path in a box 100 high; `--i` staggers the intro animation (app/home.css).
const LETTERS: [d: string, width: number][] = [
  ["M10 10H40L50 20V41L41 50H10M41 50L51 60V80L41 90H0M10 0V100", 61], // B
  ["M10 100V10H40L50 20V46L41 55H10M31 50L51 70V100", 61], // R
  ["M56 10H10V90H56M10 50H49", 58], // E
  ["M10 100V25L25 10H37L52 25V100M10 64H52", 62], // A
  ["M55 10H24L10 24V76L24 90H55", 57], // C
  ["M10 0V100M52 0V100M10 50H52", 62], // H
  ["M10 0V90H54", 56], // L
  ["M10 0V100", 20], // I
  ["M10 100V0M52 100V0M10 6L52 94", 62], // N
  ["M56 10H10V90H56M10 50H49", 58], // E
];
const GAP = 13;

export function Logo({ className }: { className?: string }) {
  let x = 0;
  const at = LETTERS.map(([, w], i) => { if (i === 6) x += 8; const here = x; x += w + GAP; return here; }); // a little more air between the two words
  return (
    <svg className={`logo ${className ?? ""}`} viewBox={`-2 0 ${x - GAP + 22} 100`} aria-hidden="true">
      <g transform="translate(18) skewX(-10)">
        {LETTERS.map(([d], i) => (
          <g key={i} transform={`translate(${at[i]})`}><path d={d} className={i > 5 ? "line" : undefined} style={{ ["--i" as string]: i }} /></g>
        ))}
      </g>
    </svg>
  );
}
