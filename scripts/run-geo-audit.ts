import fs from 'node:fs';
import path from 'node:path';
import { runGeoAudit } from '../workers/automation-worker/src/geo-audit';

const args = process.argv.slice(2);
const baseIndex = args.indexOf('--base');
const baseUrl = baseIndex !== -1 && args[baseIndex + 1] ? args[baseIndex + 1] : 'https://felizbay.com';
const siteIndex = args.indexOf('--site');
const siteUrl = siteIndex !== -1 && args[siteIndex + 1] ? args[siteIndex + 1] : baseUrl;

const report = await runGeoAudit({ baseUrl, siteUrl });

const outDir = path.resolve(import.meta.dirname, '..', 'reports');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'geo-audit.json');
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

console.log(
  `[geo-audit] ${report.summary.targets} targets, ${report.summary.checks} checks: ` +
    `${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.unverifiable} unverifiable ` +
    `(verifiable pass rate ${report.summary.verifiablePassRate ?? 'n/a'}%)`
);
for (const target of report.targets) {
  for (const item of target.checks) {
    if (item.status !== 'pass') {
      console.log(`[${item.status}] ${target.url} ${item.id}${item.recommendation ? ` — ${item.recommendation}` : ''}`);
    }
  }
}
console.log(`[geo-audit] report: ${outFile}`);

if (report.summary.fail > 0 && args.includes('--fail-on-fail')) process.exit(1);
