#!/usr/bin/env node
/**
 * backtest.mjs · 准确率的唯一真实来源：用真实事件检验“这张命盘到底能不能指向这个人的日子”
 *
 * 核心问题：同样的事件日期，换成陌生人的命盘，是不是也能“对上”？
 *   - 如果陌生人命盘也一样能对上 → 这个信号不是你的命，是日历（公共天气），不能拿来断你的事；
 *   - 只有本人命盘显著比陌生人命盘更能指向你的事件日 → 这个信号对你才真的有用。
 *
 * 用法：
 *   node scripts/backtest.mjs --events private/events.json [--refs 40] [--window month|15] [--out private/backtest.json]
 *
 * events.json 格式（放在 private/，已被 .gitignore 排除，绝不上传）：
 * {
 *   "subject": { "birth": "1990-06-15 10:30", "gender": "male" },
 *   "events": [
 *     { "date": "2026-06-16", "domain": "感情", "valence": "-", "intensity": 3, "note": "可选，仅自己看" }
 *   ]
 * }
 *   domain ∈ 感情 / 财务 / 人际 / 事业 / 健康 / 家庭 / 外出 / 心境
 *   valence ∈ "+"（好事）/ "-"（坏事）/ "±"（先好后坏或好坏并见）
 *   date 只写你确定的日子；只记得月份的事件请不要放进来（会污染统计）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseDateTime } from './core.mjs';
import {
  computeChartDays, referenceCharts, FEATURE_KEYS, DOMAINS, zOf, percentileInWindow,
} from './personal.mjs';

const flags = new Map();
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i].startsWith('--')) {
    const k = process.argv[i].slice(2), v = process.argv[i + 1];
    if (v && !v.startsWith('--')) { flags.set(k, v); i++; } else flags.set(k, true);
  }
}
const evPath = flags.get('events');
if (!evPath) { console.error('用法: node scripts/backtest.mjs --events private/events.json [--refs 40] [--window month|15] [--out file]'); process.exit(1); }
const nRefs = Number(flags.get('refs') || 40);
const windowMode = String(flags.get('window') || 'month');
const seed = Number(flags.get('seed') || 20261209);

const spec = JSON.parse(fs.readFileSync(evPath, 'utf8').replace(/^\uFEFF/, ''));
const birth = parseDateTime(spec.subject.birth);
const gender = /女|female|^f$/i.test(spec.subject.gender) ? 'female' : 'male';
const longitude = spec.subject.longitude != null ? Number(spec.subject.longitude) : undefined;
const events = (spec.events || []).filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e.date));
if (!events.length) { console.error('events 为空或日期格式不对（需要 YYYY-MM-DD）'); process.exit(1); }
for (const e of events) {
  if (!DOMAINS[e.domain]) { console.error(`未知 domain: ${e.domain}，可选：${Object.keys(DOMAINS).join('/')}`); process.exit(1); }
  if (!['+', '-', '±'].includes(e.valence)) { console.error(`未知 valence: ${e.valence}，可选 + / - / ±`); process.exit(1); }
}

// 每个事件的检验窗口
function windowOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (windowMode === 'month') {
    const n = new Date(y, m, 0).getDate();
    return { key: `${y}-${m}`, start: { year: y, month: m, day: 1, hour: 12, minute: 0 }, days: n };
  }
  const half = Number(windowMode) || 15;
  const s = new Date(y, m - 1, d - half);
  return { key: `${s.getFullYear()}-${s.getMonth() + 1}-${s.getDate()}+${2 * half + 1}`, start: { year: s.getFullYear(), month: s.getMonth() + 1, day: s.getDate(), hour: 12, minute: 0 }, days: 2 * half + 1 };
}

// 同一池子：本人 + N 张参照命盘；参照命盘轮流“假装是本人”（留一法），构成零假设分布
const pool = [{ id: 'SUBJECT', birth, gender, longitude }, ...referenceCharts(nRefs, seed).map(r => ({ id: r.id, birth: r.birth, gender: r.gender }))];
const cache = new Map(); // windowKey -> days[chartIdx][dayIdx]
async function windowData(w) {
  if (!cache.has(w.key)) {
    const all = [];
    for (const c of pool) all.push(await computeChartDays(c.birth, c.gender, w.start, w.days, c.longitude, { fast: true }));
    cache.set(w.key, all);
  }
  return cache.get(w.key);
}

const primaryKey = e => `${e.domain}${e.valence === '±' ? 'all' : e.valence}`;
const METRICS = ['legacyDensity', 'personalDensityZ', 'primaryRaw', 'primaryZ', ...FEATURE_KEYS.map(k => `z:${k}`)];

// 对池子里每张命盘（本人 + 每个参照）算：每个事件在窗口内的百分位
async function percentilesFor(chartIdx) {
  const per = Object.fromEntries(METRICS.map(m => [m, []]));
  for (const e of events) {
    const w = windowOf(e.date);
    const all = await windowData(w);
    const me = all[chartIdx];
    const others = all.filter((_, i) => i !== chartIdx); // 留一法基线
    const di = me.findIndex(d => d.date === e.date);
    if (di < 0) throw new Error(`事件日期不在窗口内: ${e.date}`);
    const series = (fn) => me.map((d, j) => fn(d, others.map(o => o[j])));
    const pk = primaryKey(e);
    per.legacyDensity.push(percentileInWindow(series(d => d.density), di));
    per.personalDensityZ.push(percentileInWindow(series((d, os) => zOf(d.density, os.map(o => o.density))), di));
    per.primaryRaw.push(percentileInWindow(series(d => d.features[pk]), di));
    per.primaryZ.push(percentileInWindow(series((d, os) => zOf(d.features[pk], os.map(o => o.features[pk]))), di));
    for (const k of FEATURE_KEYS) per[`z:${k}`].push(percentileInWindow(series((d, os) => zOf(d.features[k], os.map(o => o.features[k]))), di));
  }
  return per;
}

const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const t0 = Date.now();
const subject = await percentilesFor(0);
const nullStats = Object.fromEntries(METRICS.map(m => [m, []]));
for (let i = 1; i < pool.length; i++) {
  const p = await percentilesFor(i);
  for (const m of METRICS) nullStats[m].push(mean(p[m]));
}

const rows = METRICS.map(m => {
  const s = mean(subject[m]);
  const ge = nullStats[m].filter(x => x >= s).length;
  return { metric: m, subjectMeanPercentile: +s.toFixed(3), nullMean: +mean(nullStats[m]).toFixed(3), pValue: +((ge + 1) / (nullStats[m].length + 1)).toFixed(3) };
});

const primary = rows.filter(r => ['legacyDensity', 'personalDensityZ', 'primaryRaw', 'primaryZ'].includes(r.metric));
const exploratory = rows.filter(r => r.metric.startsWith('z:')).sort((a, b) => a.pValue - b.pValue);
const nEv = events.length;
const minP = +(1 / (nRefs + 1)).toFixed(3);
const verdict = [];
if (nEv < 10) verdict.push(`⚠ 只有 ${nEv} 个事件。少于 10 个事件时任何结论都只能当“线索”，不能当“证明”。请继续记录事件。`);
verdict.push(`p 值的最小可能值是 ${minP}（由参照命盘数量 ${nRefs} 决定）。p ≤ 0.05 才算“本人命盘比陌生人命盘更能指向这些日子”。`);
verdict.push('预注册主指标是 primaryZ（事件所属领域 × 方向，扣除公共天气）。探索性指标有几十个，按 0.05 筛总会撞上几个，不能单独作为证据。');

const report = {
  meta: { subjectBirth: spec.subject.birth, gender, events: nEv, refs: nRefs, window: windowMode, seconds: Math.round((Date.now() - t0) / 1000) },
  howToRead: {
    subjectMeanPercentile: '事件日在窗口内的平均排名百分位（1=总是排第一，0.5=和瞎猜一样）',
    nullMean: '把同样的事件日期套到陌生人命盘上得到的平均百分位',
    pValue: '陌生人命盘里“对得和你一样好甚至更好”的比例。越小越说明信号是你个人的',
  },
  verdict,
  primary,
  exploratoryTop10: exploratory.slice(0, 10),
  perEvent: events.map((e, i) => ({
    date: e.date, domain: e.domain, valence: e.valence,
    legacyDensity: +subject.legacyDensity[i].toFixed(2),
    personalDensityZ: +subject.personalDensityZ[i].toFixed(2),
    primaryZ: +subject.primaryZ[i].toFixed(2),
  })),
};

const out = flags.get('out');
if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2), 'utf8'); }
console.log(JSON.stringify(report, null, 2));
