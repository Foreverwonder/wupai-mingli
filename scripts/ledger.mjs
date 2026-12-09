#!/usr/bin/env node
/**
 * ledger.mjs · 盲测账本：先封存预测，事后再打分。防止“事后诸葛亮”。
 *
 * 子命令：
 *   seal    --file private/pred-2027-01.json [--ledger private/ledger.jsonl]
 *           计算预测文件的 SHA-256 并连同封存时间写入账本。封存后再改预测文件，verify 会报警。
 *   verify  --file private/pred-2027-01.json [--ledger ...]
 *           检查文件是否与封存时一致、是否在预测窗口开始前封存。
 *   score   --file private/pred-2027-01.json --events private/events.json
 *           逐条判断命中，并计算 Brier 分数与“只会报基准率”的对照分数。
 *   decoys  --gender male --n 2 [--seed 7] [--near 1990]
 *           生成诱饵出生时间，用于“换盘盲测”（把真盘和诱饵盘的解读打乱给当事人挑）。
 *
 * 预测文件格式：
 * {
 *   "subject": "只写代号，不写真名",
 *   "madeAt": "2026-12-09T15:00:00+08:00",
 *   "claims": [
 *     { "id": "c1", "start": "2027-01-10", "end": "2027-01-12", "domain": "感情", "valence": "+", "prob": 0.4,
 *       "text": "这三天内出现一次让你明显心动/被主动示好的互动" }
 *   ]
 * }
 * 命中规则：events 中存在 date ∈ [start, end]、domain 相同、且 valence 相容（± 与 +/- 都相容）的事件。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [, , cmd, ...rest] = process.argv;
const flags = new Map();
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) { const v = rest[i + 1]; if (v && !v.startsWith('--')) { flags.set(rest[i].slice(2), v); i++; } else flags.set(rest[i].slice(2), true); }
}
const ledgerPath = flags.get('ledger') || 'private/ledger.jsonl';
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const readLedger = () => fs.existsSync(ledgerPath) ? fs.readFileSync(ledgerPath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)) : [];

function earliestStart(pred) { return (pred.claims || []).map(c => c.start).sort()[0]; }

if (cmd === 'seal') {
  const f = flags.get('file');
  const pred = readJson(f);
  const entry = { sealedAt: new Date().toISOString(), file: path.basename(f), sha256: sha(f), claims: (pred.claims || []).length, windowStart: earliestStart(pred) };
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  fs.appendFileSync(ledgerPath, JSON.stringify(entry) + '\n', 'utf8');
  console.log('已封存：', JSON.stringify(entry));
  console.log('提示：把 sha256 发给任何第三方（或发条消息给自己）就能证明预测在事前做出。');
} else if (cmd === 'verify') {
  const f = flags.get('file');
  const h = sha(f);
  const hit = readLedger().filter(e => e.sha256 === h);
  if (!hit.length) { console.log('✗ 账本中没有与当前文件一致的封存记录（文件被改过，或从未封存）。'); process.exit(2); }
  const e = hit[0];
  const before = e.windowStart ? new Date(e.sealedAt) < new Date(`${e.windowStart}T00:00:00+08:00`) : null;
  console.log(`✓ 文件与封存记录一致。封存时间 ${e.sealedAt}；最早预测窗口 ${e.windowStart}；${before === true ? '封存早于窗口开始，有效盲测' : before === false ? '⚠ 封存晚于窗口开始，不算盲测' : '无窗口信息'}`);
} else if (cmd === 'score') {
  const pred = readJson(flags.get('file'));
  const evs = readJson(flags.get('events')).events || [];
  const compat = (a, b) => a === b || a === '±' || b === '±';
  const rows = pred.claims.map(c => {
    const hit = evs.some(e => e.date >= c.start && e.date <= (c.end || c.start) && e.domain === c.domain && compat(e.valence, c.valence));
    return { id: c.id, window: `${c.start}~${c.end || c.start}`, domain: c.domain, valence: c.valence, prob: c.prob, hit };
  });
  const n = rows.length;
  const base = rows.filter(r => r.hit).length / (n || 1);
  const brier = rows.reduce((s, r) => s + (r.prob - (r.hit ? 1 : 0)) ** 2, 0) / (n || 1);
  const brierRef = rows.reduce((s, r) => s + (base - (r.hit ? 1 : 0)) ** 2, 0) / (n || 1);
  const skill = brierRef > 0 ? 1 - brier / brierRef : null;
  console.table(rows);
  console.log(JSON.stringify({
    claims: n, hits: rows.filter(r => r.hit).length, hitRate: +base.toFixed(3),
    meanStatedProb: +(rows.reduce((s, r) => s + r.prob, 0) / (n || 1)).toFixed(3),
    brier: +brier.toFixed(4), brierIfOnlyBaseRate: +brierRef.toFixed(4),
    skillScore: skill == null ? null : +skill.toFixed(3),
    howToRead: 'brier 越小越好。skillScore > 0 = 比“永远报同一个平均概率”更准；≤ 0 = 没有比瞎报平均数更好。命中率高但 meanStatedProb 也高，不代表有本事；要看 skillScore。',
  }, null, 2));
} else if (cmd === 'decoys') {
  let s = Number(flags.get('seed') || Date.now() % 100000) >>> 0;
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  const n = Number(flags.get('n') || 2);
  const near = flags.get('near') ? Number(flags.get('near')) : null;
  const pad = x => String(x).padStart(2, '0');
  const out = [];
  for (let i = 0; i < n; i++) {
    const y = near ? near - 3 + Math.floor(r() * 7) : 1960 + Math.floor(r() * 45);
    out.push(`${y}-${pad(1 + Math.floor(r() * 12))}-${pad(1 + Math.floor(r() * 28))} ${pad(Math.floor(r() * 24))}:${pad(Math.floor(r() * 60))}`);
  }
  console.log(JSON.stringify({ gender: flags.get('gender') || 'male', decoyBirths: out }, null, 2));
} else {
  console.log('用法: node scripts/ledger.mjs seal|verify|score|decoys ...（见文件头注释）');
  process.exit(1);
}
