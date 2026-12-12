import { readFileSync, writeFileSync } from 'node:fs';

const p = 'src/app/page.tsx';
let s = readFileSync(p, 'utf8');

const panels = [
  { step: 4, id: 'plan' },
  { step: 5, id: 'output' },
  { step: 6, id: 'changelog' },
  { step: 7, id: 'verification' },
  { step: 8, id: 'disclosure' },
  { step: 9, id: 'gate' },
  { step: 10, id: 'provenance' },
];

for (const { step, id } of panels) {
  const marker = `<Step n={${step}}`;
  const markerIdx = s.indexOf(marker);
  if (markerIdx < 0) {
    console.error(`MARKER NOT FOUND: ${marker}`);
    process.exit(1);
  }

  const from = Math.max(0, markerIdx - 300);
  const window = s.slice(from, markerIdx + 300);

  // Find the nearest panel-opening div before the Step. It may carry a plain
  // className or a template-literal one (the verdict panel does).
  const candidates = [...window.matchAll(/<div\s+(className=(?:\{`|"))/g)];
  if (!candidates.length) {
    console.error(`NO PANEL DIV near: ${marker}`);
    process.exit(1);
  }

  // The panel is the closest preceding div that opens a panel — take the last
  // candidate that appears before the Step within the window.
  const before = candidates.filter((c) => from + c.index < markerIdx);
  const target = before[before.length - 1];
  if (!target) {
    console.error(`NO PRECEDING PANEL DIV near: ${marker}`);
    process.exit(1);
  }

  const insertAt = from + target.index + '<div'.length;
  s = s.slice(0, insertAt) + ` id="${id}"` + s.slice(insertAt);
}

writeFileSync(p, s);
console.log('added anchor ids to the panels');
