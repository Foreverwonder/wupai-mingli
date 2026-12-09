#!/usr/bin/env node
/**
 * wupai.mjs · 五派古典命理无损排盘 + 多维聚合透视引擎（零硬编码吉凶打分）
 *
 * 覆盖五派：
 *   1. 八字（子平四柱/十神/藏干/旺衰调候 + 盲派宾主/体用党派/做功链/多柱并发集火）
 *   2. 紫微斗数（三合十二宫 + 钦天来因/离心向心自化/十二宫飞星 + 五盘叠撞聚合清单）
 *   3. 大六壬（即时问事课：七位立体全景视图 + 三传四课 + 十二宫神煞聚合）
 *   4. 六爻（即时问事卦或出生终身卦：本变互错综卦 + 完整爻辞 + 重点异常爻聚合 + 应期建议）
 *   5. 奇门遁甲（即时问事盘或出生终身盘：九宫门星神干 + 异常与关键用神宫位聚合）
 *
 * 用法：
 *   node scripts/wupai.mjs --birth "1990-06-15 10:30" --gender male --ask "2026-12-09 13:00" --question "近期运势" --days 21
 *   node scripts/wupai.mjs --birth "1990-06-15 10:30" --gender male --month 2026-06
 */
import fs from 'fs';
import path from 'path';
import {
  parseDateTime, pad2, toTrueSolarTime, checkTimeBoundary,
  buildBazi, buildZiwei, buildDaliuren, buildLiuyao, buildQimen,
  buildDailyCalendarAndConvergence,
} from './core.mjs';
import { daysFromConv, computeReferenceDays, personalize, DOMAINS } from './personal.mjs';
import { buildTaijiBrief } from './taiji.mjs';

// ---- 参数解析 ----
const flags = new Map();
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i].startsWith('--')) {
    const k = process.argv[i].slice(2);
    const v = process.argv[i + 1];
    if (v && !v.startsWith('--')) { flags.set(k, v); i++; }
    else flags.set(k, true);
  }
}

const birthStr = flags.get('birth');
if (!birthStr) {
  console.error('用法: node scripts/wupai.mjs --birth "1990-06-15 10:30" --gender male [--ask "2026-12-09 13:00"] [--month 2026-06] [--question "问事"] [--days 21] [--longitude 116.4] [--out chart.json]');
  process.exit(1);
}

const genderRaw = flags.get('gender') || 'male';
const gender = /女|female|f/i.test(String(genderRaw)) ? 'female' : 'male';
const genderZh = gender === 'female' ? '女' : '男';
const birth = parseDateTime(birthStr);
const longitude = flags.get('longitude') ? Number(flags.get('longitude')) : undefined;
const targetMonthStr = flags.get('month') ? String(flags.get('month')) : null;
const hasAskFlag = flags.has('ask');

const now = new Date();
const defaultAsk = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
const askStr = hasAskFlag ? String(flags.get('ask')) : defaultAsk;
const ask = parseDateTime(askStr);
const question = flags.get('question') ? String(flags.get('question')) : '近期运势与关键转折';
const days = Number(flags.get('days') || 21);
const nRefs = flags.has('refs') ? Number(flags.get('refs')) : 30;

// v3：用参照人群扣除“公共天气”，得到真正属于这个人的信号
async function attachPersonal(output, conv, scanStart, scanDays) {
  if (!nRefs) {
    output.personalBaseline = { enabled: false, note: '--refs 0 已关闭个人基线。注意：此时 topConvergenceDays 大部分是所有人共享的日历信号。' };
    return output;
  }
  const ref = await computeReferenceDays(scanStart, scanDays, nRefs);
  const pers = personalize(daysFromConv(conv), ref.days);
  conv.convergenceTimeline.forEach((t, i) => {
    const p = pers[i];
    t.personal = { densityZ: p.densityZ, refDensityMean: p.refDensityMean, highlights: p.highlights, personalTags: p.personalTags, publicTags: p.publicTags };
  });
  conv.dailyCalendar.forEach((d, i) => { d.personalFeatureZ = pers[i].featureZ; });
  const pick = (arr) => arr.map(p => ({ date: p.date, densityZ: p.densityZ, rawDensity: p.rawDensity, refDensityMean: p.refDensityMean, highlights: p.highlights, personalTags: p.personalTags }));
  const topPersonalDays = pick([...pers].sort((a, b) => b.densityZ - a.densityZ).slice(0, Math.min(7, pers.length)));
  const byDomain = {};
  for (const d of Object.keys(DOMAINS)) {
    for (const pol of ['+', '-', '±']) {
      const k = `${d}${pol}`;
      const hits = [...pers].filter(p => p.featureZ[k] >= 1.5).sort((a, b) => b.featureZ[k] - a.featureZ[k]).slice(0, 3).map(p => `${p.date}(z=${p.featureZ[k]})`);
      if (hits.length) byDomain[k] = hits;
    }
  }
  const ordered = {
    meta: output.meta,
    personalBaseline: {
      enabled: true, refs: nRefs, seed: 20261209,
      method: '同一时间窗口排 N 张确定性随机参照命盘；z = (本人计数 − 参照均值) / 参照标准差（下限 0.5）。参照人群 ≥ 50% 也有的标签归为公共天气。',
      warning: '紫微流日/流月四化只由当天干支决定，对所有人相同。publicTags 里的东西不能当作“这个人这天会出事”的证据，只能看它落在本人哪个宫。',
      notValidatedYet: '以下排序只是“比普通人更挤”，尚未被本人的真实事件验证。用 scripts/backtest.mjs 检验。',
    },
    topPersonalDays,
    topPersonalDaysByDomain: byDomain,
    ...output,
  };
  ordered.meta.note = (ordered.meta.note || '') + ' v3：优先看 topPersonalDays（已扣除公共天气）；topConvergenceDays 为原始密度，含大量人人都有的日历信号。';
  return ordered;
}

async function main() {
  const isMonthMode = !!targetMonthStr && !hasAskFlag;
  let refDt = ask;
  let scanStart = ask;
  let scanDays = days;

  if (targetMonthStr) {
    const mm = targetMonthStr.match(/^(\d{4})[-/.](\d{1,2})$/);
    if (!mm) throw new Error(`无效 --month 格式，请用 YYYY-MM，如 2026-06`);
    const ty = +mm[1], tm = +mm[2];
    const totalDays = new Date(ty, tm, 0).getDate();
    scanStart = { year: ty, month: tm, day: 1, hour: 12, minute: 0 };
    scanDays = totalDays;
    refDt = { year: ty, month: tm, day: 15, hour: 12, minute: 0 };
  }

  const effBirth = toTrueSolarTime(birth, longitude);
  const timeBoundaryCheck = checkTimeBoundary(birth, longitude);
  const bazi = buildBazi(birth, gender, refDt, longitude);
  const ziweiFull = await buildZiwei(birth, gender, refDt, longitude);
  const { _astrolabe, ...ziwei } = ziweiFull;

  let output;
  if (isMonthMode) {
    const lifetimeLiuyao = await buildLiuyao(effBirth, '终身卦及流月应期参考', '出生时刻终身卦（用于月份应期对照，非即时起卦）');
    const lifetimeQimen = await buildQimen(effBirth, '出生时刻终身奇门盘（用于月份引动对照，非即时起局）');
    const conv = buildDailyCalendarAndConvergence(scanStart, scanDays, bazi, _astrolabe, ziwei, null);
    const taijiBrief = buildTaijiBrief(bazi, ziwei, _astrolabe, conv.dailyCalendar, gender);
    output = {
      meta: {
        mode: 'month_retrospective',
        birth: birthStr, gender: genderZh, longitude: longitude ?? null,
        timeBoundaryCheck,
        targetMonth: targetMonthStr, calendarDaysScanned: scanDays,
        note: '纯客观五派古典月份神韵回溯数据 + 原局太极简报 + 通用多维聚焦清单（零打分）。',
      },
      taijiBrief,
      topConvergenceDays: conv.topConvergenceDays,
      convergenceTimeline: conv.convergenceTimeline,
      bazi, ziwei,
      qimen_lifetime: lifetimeQimen,
      liuyao_lifetime: lifetimeLiuyao,
      dailyCalendar: conv.dailyCalendar,
    };
    output = await attachPersonal(output, conv, scanStart, scanDays);
  } else {
    const daliuren = buildDaliuren(birth, gender, ask, question);
    const liuyao = await buildLiuyao(ask, question, '当前问事时刻即时起卦（《增删卜易》问事占）');
    const qimen = await buildQimen(ask, '当前问事时刻即时奇门盘');
    const conv = buildDailyCalendarAndConvergence(scanStart, scanDays, bazi, _astrolabe, ziwei, daliuren);
    const taijiBrief = buildTaijiBrief(bazi, ziwei, _astrolabe, conv.dailyCalendar, gender);
    output = {
      meta: {
        mode: 'instant_divination',
        birth: birthStr, gender: genderZh, longitude: longitude ?? null,
        timeBoundaryCheck,
        askTime: askStr, question, calendarDaysScanned: scanDays,
        note: '纯客观五派古典全量排盘 + 原局太极简报 + 通用多维聚焦清单（零打分）。',
      },
      taijiBrief,
      topConvergenceDays: conv.topConvergenceDays,
      convergenceTimeline: conv.convergenceTimeline,
      bazi, ziwei,
      daliuren_instant: daliuren,
      liuyao_instant: liuyao,
      qimen_instant: qimen,
      dailyCalendar: conv.dailyCalendar,
    };
    output = await attachPersonal(output, conv, scanStart, scanDays);
  }

  const outPath = flags.get('out');
  const jsonText = JSON.stringify(output, null, 2);
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, jsonText, 'utf8');
    console.log(`✓ 已生成五派无损聚合盘 [${output.meta.mode}]：${outPath}（覆盖 ${scanDays} 天）`);
  } else {
    console.log(jsonText);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
