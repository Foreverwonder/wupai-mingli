/**
 * personal.mjs · 个人信号 vs 公共天气 分离器（v3）
 *
 * 为什么需要它：
 *   紫微流日/流月四化只由当天干支决定，对所有人都一样；八字“年日同支”等也对所有人一样。
 *   只看原始密度（densityCount）主要在量“公共日历”，而不是量“这个人”。
 *   （对照实验：随机 40 张陌生人命盘里，2026-06-15 有 27 张排进 Top5。）
 *
 * 做法（只计数，不打分，不写死吉凶权重）：
 *   1. 把每天的“当日动态触发”与“全层信号”按 领域(宫位组) × 方向(+ / - / ±交战 / all) 分别计数，
 *      同时统计结构指标（八字多柱+大运集火、命宫重叠踏来因、当日跨层交战）；
 *   2. 同一时间窗口再排 N 张确定性随机的“参照命盘”；
 *   3. 个人信号 = 本人计数相对参照人群的偏离（z 值）。参照人群 ≥50% 都有的标签 = 公共天气。
 *   哪些特征真的对某个人有效，交给 backtest.mjs 用真实事件检验。
 */
import { buildBazi, buildZiwei, buildDailyCalendarAndConvergence, pad2 } from './core.mjs';

// 宫位 → 领域（古典宫职粗分组，只用于计数归类；绝非现代场景词典）
export const DOMAINS = {
  感情: ['夫妻', '子女'],
  财务: ['财帛', '田宅'],
  人际: ['兄弟', '仆役'],
  事业: ['官禄'],
  健康: ['疾厄'],
  家庭: ['父母', '田宅'],
  外出: ['迁移'],
  心境: ['命宫', '福德'],
};
export const DOMAIN_NAMES = [...Object.keys(DOMAINS), '全部'];
export const POLS = ['+', '-', '±', 'all'];
export const STRUCT_KEYS = ['结构:多柱集火', '结构:命宫叠合', '结构:当日交战'];
export const FEATURE_KEYS = [...DOMAIN_NAMES.flatMap(d => POLS.map(p => `${d}${p}`)), ...STRUCT_KEYS];

const ROLE_PREFIX = /^(本命|大限|流年|流月|流日)/;
const BAZI_PILLAR_DOMAINS = { 日: ['感情', '心境'], 月: ['事业', '人际'], 年: ['外出', '家庭'], 时: ['家庭'], 大运: [], 多柱: [] };
const TENGOD_DOMAINS = {
  正官: ['事业'], 七杀: ['事业'],
  正财: ['财务', '感情'], 偏财: ['财务'],
  食神: ['事业', '心境'], 伤官: ['事业', '心境'],
  正印: ['家庭', '心境'], 偏印: ['心境'],
  比肩: ['人际'], 劫财: ['人际', '财务'],
};
const ACTIVE_LAYERS = new Set(['流日', '流日星', '流日大运']);

function domainsOfPalace(p) {
  return Object.entries(DOMAINS).filter(([, ps]) => ps.includes(p)).map(([d]) => d);
}

/** 一个信号落入哪些领域（紫微看本命宫+该层宫职；八字按柱位+十神动态归类，绝不把七杀大运写死成心境） */
export function signalDomains(sig) {
  if (sig.src === 'bazi') {
    const out = new Set(BAZI_PILLAR_DOMAINS[sig.pillar] || []);
    (sig.tenGods || []).forEach(tg => (TENGOD_DOMAINS[tg] || []).forEach(d => out.add(d)));
    return [...out];
  }
  const out = new Set(domainsOfPalace(sig.palace));
  if (sig.role && !String(sig.kind).endsWith('命宫')) {
    const rolePalace = String(sig.role).replace(ROLE_PREFIX, '');
    domainsOfPalace(rolePalace).forEach(d => out.add(d));
  }
  return [...out];
}

/**
 * 逐日特征计数（纯计数、零人工权重）：
 * - 领域 + / - / all：只计“流日动态触发 + 当日跨层引动”（剥离整月不变的静态常数噪声）；
 * - 领域 ±：计“当日跨层吉凶交战（如流年/流月禄权科撞上流日忌，或流月忌撞上流日权禄科）”；
 * - 结构项：计八字一柱多触+大运引动、紫微命宫叠合踏来因、当日交战总数。
 */
export function featurize(signals, dayStructure) {
  const f = Object.fromEntries(FEATURE_KEYS.map(k => [k, 0]));
  for (const s of signals || []) {
    if (!ACTIVE_LAYERS.has(s.layer)) continue;
    const doms = [...signalDomains(s), '全部'];
    for (const d of doms) {
      f[`${d}all`]++;
      if (s.pol === '+' || s.pol === '-') f[`${d}${s.pol}`]++;
    }
  }
  const ds = dayStructure || {};
  for (const ev of (ds.dynamicEvents || [])) {
    const domSet = new Set(['全部']);
    (ev.palaces || []).forEach(p => domainsOfPalace(p).forEach(d => domSet.add(d)));
    for (const d of domSet) {
      f[`${d}all`]++;
      if (ev.kind === 'clash') f[`${d}±`]++;
      else if (ev.kind === 'stack+') f[`${d}+`]++;
      else if (ev.kind === 'heavy-') f[`${d}-`]++;
    }
  }
  f['结构:多柱集火'] = (ds.baziPillarsHitCount || 0) + (ds.baziDayunHitCount || 0);
  f['结构:命宫叠合'] = ds.roleOverlapCount || 0;
  f['结构:当日交战'] = ds.dailyClashCount || 0;
  return f;
}

/**
 * 提取可跨人精确比较的原子信号键（v3.1 修复误伤）：
 * 保留“叠层深度（如 4层 vs 2层）”，绝不把个人 0/60 才有的四重武曲禄压成 87% 陌生人都有的两重吉象叠照！
 */
export function tagKeysOf(conv) {
  const keys = new Set();
  for (const t of (conv?.ziweiStarCollisions || [])) {
    const starKind = String(t).split(' @')[0].replace(/\([^)]*\)/g, '').trim(); // e.g. 武曲[吉象叠照]
    const layerMatch = String(t).match(/\(([^)]*(?:生年|大限|流年|流月|流日)[^)]*)\)/);
    const depth = layerMatch ? layerMatch[1].split('+').length : 2;
    const isDailyMing = String(t).includes('流日命宫');
    keys.add(`${starKind}·${depth}层${isDailyMing ? '·入流日命宫' : ''}`);
  }
  const norm = s => String(s).split(' @')[0].replace(/\([^)]*\)/g, '').replace(/（[^）]*）/g, '').trim();
  ['ziweiRoleOverlaps', 'baziMultiTriggers', 'calendarAndDivinationHits'].forEach(k => {
    (conv?.[k] || []).forEach(t => keys.add(norm(t)));
  });
  return keys;
}

/** 把 wupai.mjs 已算好的 conv 转成与参照人群可比的逐日特征 */
export function daysFromConv(conv) {
  return conv.dailyCalendar.map((d, i) => ({
    date: d.date,
    density: conv.convergenceTimeline[i].densityCount,
    features: featurize(d.signals, d.dayStructure),
    tagKeys: tagKeysOf(d.convergences),
  }));
}

/** 计算一张命盘在窗口内的逐日计数特征 */
export async function computeChartDays(birth, gender, startDt, numDays, longitude, opts = {}) {
  const mid = new Date(startDt.year, startDt.month - 1, startDt.day + Math.floor(numDays / 2));
  const refDt = { year: mid.getFullYear(), month: mid.getMonth() + 1, day: mid.getDate(), hour: 12, minute: 0 };
  const bazi = buildBazi(birth, gender, refDt, longitude);
  const z = await buildZiwei(birth, gender, refDt, longitude, opts);
  const conv = buildDailyCalendarAndConvergence(startDt, numDays, bazi, z._astrolabe, z, null);
  return daysFromConv(conv);
}

/** 确定性随机参照命盘（固定种子 → 任何人、任何时候重跑结果一致） */
export function referenceCharts(n, seed = 20261209, refYear = 2026) {
  let s = seed >>> 0;
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  const maxY = Math.min(refYear - 18, 2008);
  const minY = maxY - 50;
  const out = [];
  for (let i = 0; i < n; i++) {
    const y = minY + Math.floor(r() * 51), m = 1 + Math.floor(r() * 12), d = 1 + Math.floor(r() * 28);
    const h = Math.floor(r() * 24), mi = Math.floor(r() * 60);
    out.push({
      id: `ref${i}`,
      birth: { year: y, month: m, day: d, hour: h, minute: mi },
      birthStr: `${y}-${pad2(m)}-${pad2(d)} ${pad2(h)}:${pad2(mi)}`,
      gender: r() < 0.5 ? 'male' : 'female',
    });
  }
  return out;
}

export async function computeReferenceDays(startDt, numDays, nRefs, seed) {
  const refs = referenceCharts(nRefs, seed, startDt.year);
  const all = [];
  for (const c of refs) all.push(await computeChartDays(c.birth, c.gender, startDt, numDays));
  return { refs, days: all };
}

const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const SD_FLOOR = 0.5;
export const zOf = (v, arr) => (v - mean(arr)) / Math.max(sd(arr), SD_FLOOR);

/**
 * 把本人逐日特征与参照人群对比，得到个人化指标。
 * refDays: 二维数组 [refIdx][dayIdx]
 */
export function personalize(userDays, refDays, { publicShare = 0.5 } = {}) {
  return userDays.map((u, di) => {
    const refsToday = refDays.map(r => r[di]);
    const refDens = refsToday.map(r => r.density);
    const featureZ = {};
    for (const k of FEATURE_KEYS) featureZ[k] = +zOf(u.features[k], refsToday.map(r => r.features[k])).toFixed(2);
    const tagShare = {};
    for (const key of u.tagKeys) tagShare[key] = +(refsToday.filter(r => r.tagKeys.has(key)).length / (refsToday.length || 1)).toFixed(2);
    const publicTags = Object.entries(tagShare).filter(([, v]) => v >= publicShare).map(([k, v]) => `${k}(参照人群${Math.round(v * 100)}%也有)`);
    const personalTags = Object.entries(tagShare).filter(([, v]) => v < publicShare).map(([k, v]) => `${k}(参照人群仅${Math.round(v * 100)}%)`);
    const highlights = Object.entries(featureZ)
      .filter(([k, v]) => !k.startsWith('全部') && v >= 1.5)
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([k, v]) => `${k} z=${v}`);
    return {
      date: u.date,
      rawDensity: u.density,
      refDensityMean: +mean(refDens).toFixed(1),
      densityZ: +zOf(u.density, refDens).toFixed(2),
      featureZ,
      highlights,
      publicTags,
      personalTags,
    };
  });
}

/** 平均中位秩百分位：值越大越靠前，返回 0~1（0.5 = 与随机无异） */
export function percentileInWindow(values, idx) {
  const v = values[idx];
  let below = 0, ties = 0;
  values.forEach((x, i) => { if (i === idx) return; if (x < v) below++; else if (x === v) ties++; });
  return (below + 0.5 * ties) / Math.max(values.length - 1, 1);
}
