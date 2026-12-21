import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { routeOf } from './route.js';

// The official version-change log (src/vendor-changes.json): a model id the vendor now serves with another model or
// checkpoint, as the vendor's own changelog states it. It is supporting evidence only. It ships with each release and
// always lags behind, so a missing entry never means "the vendor changed nothing", and nothing here ever concludes
// "no change on record, so it is the relay".

export const VENDOR_CHANGES_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'vendor-changes.json');

let cached = null;

// -> { records_up_to, changes } with the changes newest first
export function loadVendorChanges(file = VENDOR_CHANGES_FILE) {
  if (file === VENDOR_CHANGES_FILE && cached) return cached;
  const raw = JSON.parse(fs.readFileSync(file, 'utf-8'));
  const table = { records_up_to: raw.records_up_to || null, changes: [...(raw.changes || [])].sort((a, b) => b.date.localeCompare(a.date)) };
  if (file === VENDOR_CHANGES_FILE) cached = table;
  return table;
}

// UTC day of a time stamp or epoch milliseconds: '2026-12-14T03:00:00.000Z' -> '2026-12-14'; null when unreadable
export function dayOf(t) {
  const ms = typeof t === 'number' ? t : Date.parse(t);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
}

const bare = (id) => String(id || '').trim().toLowerCase().replace(/^.*\//, ''); // 'deepseek/deepseek-flash', 'models/gemini-4-argon'
export const changeMatches = (entry, id) => !!bare(id) && (entry.models || []).some((m) => bare(m) === bare(id));
export const changesFor = (ids, table = loadVendorChanges()) => table.changes.filter((e) => ids.some((id) => changeMatches(e, id)));

// Changes of any of `ids` dated after the day of `after` and up to the day of `upTo`: anchor day < change day ≤ check day.
// A change on the anchor's own day is left out: the anchor may already have been recorded on the new version.
export function changesBetween(ids, after, upTo, table = loadVendorChanges()) {
  const a = dayOf(after);
  const b = dayOf(upTo);
  if (!a || !b) return [];
  return changesFor(ids, table).filter((e) => a < e.date && e.date <= b);
}

// Both ends must be the vendor's own API: an anchor recorded on a relay says nothing about the vendor.
const routeOfPair = (earlier, later) => (routeOf(earlier) === 'official' && routeOf(later) === 'official' ? 'official' : 'other');

// `ccfp baseline check`: only when the verdict is suspect / confirmed or the returned model field has a new value,
// and only for a change between the anchor's day and this check. `comparison` is the official-API comparison
// (baseline.js): an official check after the change that is still normal says more than the table, so no hint then.
export function anchorChangeHint({ anchor, record, level = 0, signals = [], comparison = null }, table = loadVendorChanges()) {
  if (!(level >= 1 || signals.some((s) => (s?.kind ?? s) === 'model-field'))) return null;
  if (comparison?.outcome === 'only-this-route') return null;
  const changes = changesBetween([...new Set([record.model, anchor.params?.model].filter(Boolean))], anchor.pinned_at, record.at, table);
  if (!changes.length) return null;
  const hint = { route: routeOfPair(anchor.endpoint, record.endpoint), records_up_to: table.records_up_to, changes };
  return { ...hint, message: changeHintLines(hint, 'anchor').join('\n') };
}

// Run history (`ccfp run` / `watch` / `history`, `probe --history`): the previous run of the same endpoint plays the
// anchor; a hint only for a run that was flagged as changed.
export function historyChangeHint(prev, cur, drift, table = loadVendorChanges()) {
  if (!prev || !cur || !drift?.length) return null;
  const changes = changesBetween([cur.model], prev.at, cur.at, table);
  if (!changes.length) return null;
  const hint = { route: routeOfPair(prev.endpoint, cur.endpoint), records_up_to: table.records_up_to, changes };
  return { ...hint, message: changeHintLines(hint, 'history').join('\n') };
}

const mmdd = (changes) => [...new Set(changes.map((e) => e.date.slice(5)))].join(', ');

// One line per change, then the advice; every line is "中文 / English".
export function changeHintLines(hint, kind = 'anchor') {
  const L = hint.changes.map((e) => `${e.date} ${e.vendor}：${e.note_zh || e.note || `${e.from} → ${e.to}`} / ${e.note || `${e.from} → ${e.to}`}（来源 / source: ${e.source}）`);
  const d = mmdd(hint.changes);
  if (hint.route === 'official') {
    L.push(kind === 'anchor'
      ? `厂商在 ${d} 换了版本，这次变化很可能来自厂商。可以用 --repin 重新录制锚点（旧锚点会保留）。/ The vendor switched versions on ${d}; this change very likely comes from the vendor. Consider \`--repin\`.`
      : `厂商在 ${d} 换了版本，这次变化很可能来自厂商。/ The vendor switched versions on ${d}; this change very likely comes from the vendor.`);
  } else {
    L.push(kind === 'anchor'
      ? '锚点是在厂商换版本之前录制的，已经过时；这次差异既不能归到厂商，也不能归到这条线路。先在官方接口上 --repin，再拿这条中转和新锚点比。/ The anchor was recorded before the vendor\'s version change, so it is stale; this difference can\'t be attributed to the vendor or to the route. First `--repin` on the official API, then compare the relay to the new anchor.'
      : '上一次检测在厂商换版本之前；这次差异既不能归到厂商，也不能归到这条线路。先检测一次官方接口，再拿这条中转和它比。/ The previous run was before the vendor\'s version change; this difference can\'t be attributed to the vendor or to the route. Probe the official API first, then compare the relay with it.');
  }
  return L;
}
