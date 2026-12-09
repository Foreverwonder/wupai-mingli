#!/usr/bin/env node
/**
 * calibrate.mjs · 定盘校时 & 三盘诱饵盲测生成器（v3）
 *
 * 为什么顶级命理师准？第一步永远不是直接铁口断未来，而是“定盘校时 + 前事盲验”：
 *   1. --mode hour-check（双时辰定盘对比）：
 *      出生时间靠近换时辰边界（或未提供经度做真太阳时校正）时，同时排出当前时辰与相邻时辰两张盘，
 *      只提炼两张盘的“最大差异点”（时柱/做功链/命宫/来因宫/夫妻财官/目标月个人峰值日），
 *      方便 AI 用 2~3 个高区分度问题锁定真实时辰。
 *
 *   2. --mode blind-pack（三盘诱饵盲测包）：
 *      针对某个过去月份，把【真盘 + 2 张同性别同龄诱饵盘】随机打乱为 chart_A / chart_B / chart_C，
 *      并剥离元信息里的真实出生日期，单独把答案写入 answer_key.json。
 *      AI 在不看 answer_key.json 的前提下分别生成 3 份“易经神韵画像 + 关键转折日”，交由当事人盲选。
 *      能稳定盲选中真盘，才说明这套分析真的捕捉到了个人信号，而不是巴纳姆效应。
 *
 * 用法：
 *   node scripts/calibrate.mjs --mode hour-check --birth "1990-06-15 07:30" --gender male [--longitude 113.3] [--month 2026-06] [--refs 20] [--out private/hour_check.json]
 *   node scripts/calibrate.mjs --mode blind-pack --birth "1990-06-15 07:30" --gender male [--longitude 113.3] --month 2026-06 [--decoys 2] [--seed 42] [--refs 20] --out-dir private/blind_202606
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  parseDateTime, pad2, fmtDateTime, timeIndex, SHICHEN_NAMES,
  toTrueSolarTime, checkTimeBoundary,
  buildBazi, buildZiwei, buildDailyCalendarAndConvergence,
} from './core.mjs';
import { daysFromConv, computeReferenceDays, personalize, DOMAINS } from './personal.mjs';

const flags = new Map();
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i].startsWith('--')) {
    const k = process.argv[i].slice(2), v = process.argv[i + 1];
    if (v && !v.startsWith('--')) { flags.set(k, v); i++; } else flags.set(k, true);
  }
}

const mode = String(flags.get('mode') || '');
const birthStr = flags.get('birth');
if (!mode || !birthStr) {
  console.error('用法: node scripts/calibrate.mjs --mode hour-check|blind-pack --birth "YYYY-MM-DD HH:MM" --gender male|female [--month YYYY-MM] [--longitude 113.3] [--out file | --out-dir dir]');
  process.exit(1);
}

const gender = /女|female|^f$/i.test(String(flags.get('gender') || 'male')) ? 'female' : 'male';
const genderZh = gender === 'female' ? '女' : '男';
const birth = parseDateTime(birthStr);
const longitude = flags.get('longitude') ? Number(flags.get('longitude')) : undefined;
const monthStr = flags.get('month') ? String(flags.get('month')) : null;
const nRefs = flags.has('refs') ? Number(flags.get('refs')) : 20;
const seed = Number(flags.get('seed') || 20261209);

function parseMonthWindow(mStr) {
  const mm = String(mStr).match(/^(\d{4})[-/.](\d{1,2})$/);
  if (!mm) throw new Error(`无效 --month 格式，请用 YYYY-MM，如 2026-06`);
  const ty = +mm[1], tm = +mm[2];
  const totalDays = new Date(ty, tm, 0).getDate();
  return {
    targetMonth: `${ty}-${pad2(tm)}`,
    scanStart: { year: ty, month: tm, day: 1, hour: 12, minute: 0 },
    scanDays: totalDays,
    refDt: { year: ty, month: tm, day: 15, hour: 12, minute: 0 },
  };
}

function shiftMinutes(dt, deltaMin) {
  const base = new Date(Date.UTC(dt.year, dt.month - 1, dt.day, dt.hour, dt.minute || 0, 0));
  const next = new Date(base.getTime() + deltaMin * 60000);
  return {
    year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(),
    hour: next.getUTCHours(), minute: next.getUTCMinutes(),
  };
}

function summarizeNatal(bazi, ziwei) {
  const keyPalaces = ['命宫', '夫妻', '财帛', '官禄', '迁移', '田宅', '兄弟', '子女'];
  const palMap = {};
  for (const name of keyPalaces) {
    const p = ziwei.palaces.find(x => x.name === name);
    if (p) palMap[name] = {
      ganZhi: p.ganZhi,
      majorStars: p.majorStars,
      liXinSelfMutagens: p.liXinSelfMutagens,
      xiangXinSelfMutagens: p.xiangXinSelfMutagens,
    };
  }
  return {
    baziPillars: bazi.pillars,
    hourPillar: bazi.pillars[3],
    gongChains: bazi.mangpaiTopology.gongChains,
    muKuPositions: bazi.mangpaiTopology.muKuPositions,
    ziweiFiveElements: ziwei.fiveElementsClass,
    laiYinPalace: ziwei.laiYinPalace,
    mingLord: ziwei.mingLord,
    soulLord: ziwei.soulLord,
    keyPalaces: palMap,
  };
}

async function buildCandidateMonth(candBirth, candGender, candLon, win, refDays) {
  const bazi = buildBazi(candBirth, candGender, win.refDt, candLon);
  const ziweiFull = await buildZiwei(candBirth, candGender, win.refDt, candLon);
  const { _astrolabe, ...ziwei } = ziweiFull;
  const conv = buildDailyCalendarAndConvergence(win.scanStart, win.scanDays, bazi, _astrolabe, ziwei, null);
  const pers = refDays ? personalize(daysFromConv(conv), refDays) : null;
  let topPersonalDays = null;
  let topPersonalDaysByDomain = null;
  if (pers) {
    conv.convergenceTimeline.forEach((t, i) => {
      const p = pers[i];
      t.personal = { densityZ: p.densityZ, refDensityMean: p.refDensityMean, highlights: p.highlights, personalTags: p.personalTags, publicTags: p.publicTags };
    });
    topPersonalDays = [...pers].sort((a, b) => b.densityZ - a.densityZ).slice(0, 7).map(p => ({
      date: p.date, densityZ: p.densityZ, rawDensity: p.rawDensity, refDensityMean: p.refDensityMean,
      highlights: p.highlights, personalTags: p.personalTags,
    }));
    topPersonalDaysByDomain = {};
    for (const d of Object.keys(DOMAINS)) {
      for (const pol of ['+', '-', '±']) {
        const k = `${d}${pol}`;
        const hits = [...pers].filter(p => p.featureZ[k] >= 1.5).sort((a, b) => b.featureZ[k] - a.featureZ[k]).slice(0, 3).map(p => `${p.date}(z=${p.featureZ[k]})`);
        if (hits.length) topPersonalDaysByDomain[k] = hits;
      }
    }
  }
  return { bazi, ziwei, conv, topPersonalDays, topPersonalDaysByDomain };
}

async function runHourCheck() {
  const boundary = checkTimeBoundary(birth, longitude);
  const eff = toTrueSolarTime(birth, longitude);
  const totalMin = eff.hour * 60 + (eff.minute || 0);
  const mod120 = (totalMin - 60 + 1440) % 120;
  const shiftDir = mod120 <= 60 ? -120 : 120;
  const altBirth = shiftMinutes(birth, shiftDir);
  const altEff = toTrueSolarTime(altBirth, longitude);

  const now = new Date();
  const win = monthStr
    ? parseMonthWindow(monthStr)
    : { targetMonth: null, refDt: { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(), hour: 12, minute: 0 } };

  const refObj = (monthStr && nRefs > 0) ? await computeReferenceDays(win.scanStart, win.scanDays, nRefs, seed) : null;

  const pack = async (label, bDt, effDt) => {
    if (monthStr) {
      const res = await buildCandidateMonth(bDt, gender, longitude, win, refObj?.days);
      return {
        label,
        shichen: `${SHICHEN_NAMES[timeIndex(effDt.hour)]}时`,
        effectiveTime: fmtDateTime(effDt),
        natal: summarizeNatal(res.bazi, res.ziwei),
        topPersonalDays: res.topPersonalDays,
        topPersonalDaysByDomain: res.topPersonalDaysByDomain,
      };
    }
    const bazi = buildBazi(bDt, gender, win.refDt, longitude);
    const { _astrolabe, ...ziwei } = await buildZiwei(bDt, gender, win.refDt, longitude);
    return {
      label,
      shichen: `${SHICHEN_NAMES[timeIndex(effDt.hour)]}时`,
      effectiveTime: fmtDateTime(effDt),
      natal: summarizeNatal(bazi, ziwei),
    };
  };

  const candA = await pack('当前记录时辰 (A)', birth, eff);
  const candB = await pack('相邻边界时辰 (B)', altBirth, altEff);

  const sharpDiffs = [];
  if (candA.natal.hourPillar !== candB.natal.hourPillar) sharpDiffs.push(`八字时柱：A=${candA.natal.hourPillar} vs B=${candB.natal.hourPillar}`);
  if (candA.natal.laiYinPalace !== candB.natal.laiYinPalace) sharpDiffs.push(`紫微来因宫：A=${candA.natal.laiYinPalace} vs B=${candB.natal.laiYinPalace}`);
  for (const pn of ['命宫', '夫妻', '财帛', '官禄', '田宅']) {
    const aStars = candA.natal.keyPalaces[pn]?.majorStars?.join(',') || '空宫';
    const bStars = candB.natal.keyPalaces[pn]?.majorStars?.join(',') || '空宫';
    if (aStars !== bStars) sharpDiffs.push(`本命${pn}主星：A=[${aStars}] vs B=[${bStars}]`);
  }

  const report = {
    mode: 'hour_check',
    boundary,
    targetMonth: win.targetMonth,
    howToUse: '让 AI 基于 sharpDiffs 和两盘在历史验证月 topPersonalDays 的截然不同之处，向当事人提 2~3 个可核实的生活/事件区分题，先锁准真实时辰，再谈预测未来。',
    sharpDiffs,
    candidateA: candA,
    candidateB: candB,
  };

  const outPath = flags.get('out');
  const txt = JSON.stringify(report, null, 2);
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, txt, 'utf8');
    console.log(`✓ 已生成双时辰定盘对比：${outPath}（${candA.shichen} vs ${candB.shichen}）`);
  } else {
    console.log(txt);
  }
}

async function runBlindPack() {
  if (!monthStr) throw new Error('blind-pack 模式必须指定 --month YYYY-MM（历史已知月份）');
  const outDir = flags.get('out-dir');
  if (!outDir) throw new Error('blind-pack 模式必须指定 --out-dir <目录>（如 private/blind_202606）');
  const nDecoys = Number(flags.get('decoys') || 2);
  const win = parseMonthWindow(monthStr);

  // 确定性生成同性别、出生年份相近（±5年）的诱饵盘，防止通过年龄大限轻易猜出真盘
  let s = seed >>> 0;
  const rand = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  const candidates = [{ isReal: true, birth, longitude }];
  let guard = 0;
  while (candidates.length < 1 + nDecoys && guard++ < 50) {
    const y = birth.year - 5 + Math.floor(rand() * 11);
    const m = 1 + Math.floor(rand() * 12);
    const d = 1 + Math.floor(rand() * 28);
    const h = Math.floor(rand() * 24);
    const mi = Math.floor(rand() * 60);
    if (y === birth.year && m === birth.month && d === birth.day) continue;
    candidates.push({ isReal: false, birth: { year: y, month: m, day: d, hour: h, minute: mi }, longitude: undefined });
  }

  // Fisher-Yates 洗牌
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const refObj = nRefs > 0 ? await computeReferenceDays(win.scanStart, win.scanDays, nRefs, seed) : null;
  fs.mkdirSync(outDir, { recursive: true });

  const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
  const keyRows = [];
  for (let i = 0; i < candidates.length; i++) {
    const lbl = labels[i] || String(i + 1);
    const c = candidates[i];
    const res = await buildCandidateMonth(c.birth, gender, c.longitude, win, refObj?.days);
    // 剥离出生年月日字面信息，只保留盲解所需的匿名盘面与流月流日数据
    const scrubbed = {
      meta: {
        mode: 'blind_test_chart',
        chartLabel: `Chart_${lbl}`,
        gender: genderZh,
        targetMonth: win.targetMonth,
        note: '这是盲测匿名盘。AI 禁止猜测此盘是否真盘，也不得偷看 answer_key.json；请纯粹依据此盘的个人化信号与古籍理法写出锐利、反巴纳姆的月度神韵画像与 2~3 个关键转折日。',
      },
      topPersonalDays: res.topPersonalDays,
      topPersonalDaysByDomain: res.topPersonalDaysByDomain,
      convergenceTimeline: res.conv.convergenceTimeline,
      bazi: {
        pillars: res.bazi.pillars,
        dayMaster: res.bazi.dayMaster,
        tenGods: res.bazi.tenGods,
        wuxingStrength: res.bazi.wuxingStrength,
        analysis: res.bazi.analysis,
        mangpaiTopology: res.bazi.mangpaiTopology,
        currentDayun: res.bazi.currentDayun ? { ganZhi: res.bazi.currentDayun.ganZhi, tenGod: res.bazi.currentDayun.tenGod, tenGodZhi: res.bazi.currentDayun.tenGodZhi } : null,
        refMomentGanZhi: res.bazi.refMomentGanZhi,
      },
      ziwei: {
        fiveElementsClass: res.ziwei.fiveElementsClass,
        mingLord: res.ziwei.mingLord,
        soulLord: res.ziwei.soulLord,
        laiYinPalace: res.ziwei.laiYinPalace,
        palaces: res.ziwei.palaces.map(({ decadal, ...rest }) => rest),
        refMomentHoroscope: res.ziwei.refMomentHoroscope,
      },
    };
    const chartFile = path.join(outDir, `chart_${lbl}.json`);
    fs.writeFileSync(chartFile, JSON.stringify(scrubbed, null, 2), 'utf8');
    keyRows.push({ chartLabel: `Chart_${lbl}`, file: `chart_${lbl}.json`, isReal: c.isReal, birth: fmtDateTime(c.birth) });
  }

  const answerKey = {
    createdAt: new Date().toISOString(),
    targetMonth: win.targetMonth,
    warning: 'AI 在用户完成盲选之前严禁读取此文件！',
    realChart: keyRows.find(x => x.isReal).chartLabel,
    charts: keyRows,
  };
  fs.writeFileSync(path.join(outDir, 'answer_key.json'), JSON.stringify(answerKey, null, 2), 'utf8');
  console.log(`✓ 已生成 ${candidates.length} 盘盲测包：${outDir}（chart_A..chart_${labels[candidates.length - 1]}.json + answer_key.json）`);
  console.log('提醒：AI 请只读取 chart_*.json 分别独立解盘，等用户盲选完再打开 answer_key.json 揭晓！');
}

if (mode === 'hour-check') {
  runHourCheck().catch(e => { console.error(e); process.exit(1); });
} else if (mode === 'blind-pack') {
  runBlindPack().catch(e => { console.error(e); process.exit(1); });
} else {
  console.error(`未知 --mode: ${mode}，请使用 hour-check 或 blind-pack`);
  process.exit(1);
}
