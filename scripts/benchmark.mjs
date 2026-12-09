#!/usr/bin/env node
/**
 * benchmark.mjs · 公开真实人物四派独立淘汰赛（v4 Ablation Tournament）
 *
 * 数据集：16 位有官方出生证明/权威记录（Astro-Databank Rodden AA / A）的公开历史人物，
 * 共 46 个精确历史日期事件（事业+ 17、事业- 16、感情+ 6、感情- 3、健康- 4）。
 * 所有人物与日期均在跑分前预锁定，绝不事后挑选。
 *
 * 参赛流派（全部零人工魔改，纯客观单月内排位百分位；随机瞎猜期望 = 0.500）：
 *   1. Ziping-Tiaohou （子平《穷通宝鉴》调候病药）
 *   2. Mangpai-Taiji  （盲派体用做功太极）
 *   3. Qintian-Feixing（钦天四化飞星自化）
 *   4. Sanhe-Ziwei    （三合紫微星曜）
 *   5. Taiji-4School  （四派太极共振总和）
 *   6. RawDensity     （v2 原始堆叠密度基线）
 *
 * 统计检验：10,000 次蒙特卡洛随机日期置换，计算每派真实跑赢随机的单侧 p 值。
 *
 * 用法：
 *   node scripts/benchmark.mjs [--out private/ablation_report.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildBazi, buildZiwei, buildDailyCalendarAndConvergence } from './core.mjs';
import { percentileInWindow } from './personal.mjs';
import { buildTaijiBrief, evaluateFourSchoolsOnDay } from './taiji.mjs';

const PUBLIC_DATASET = [
  // 1. Steve Jobs (1955-02-24 19:15, M, Rodden AA)
  { who: 'Steve Jobs', b: { year: 1955, month: 2, day: 24, hour: 19, minute: 15 }, g: 'male', date: '1976-04-01', domain: '事业', valence: '+', ev: 'Founded Apple' },
  { who: 'Steve Jobs', b: { year: 1955, month: 2, day: 24, hour: 19, minute: 15 }, g: 'male', date: '1985-09-17', domain: '事业', valence: '-', ev: 'Resigned Apple' },
  { who: 'Steve Jobs', b: { year: 1955, month: 2, day: 24, hour: 19, minute: 15 }, g: 'male', date: '1991-03-18', domain: '感情', valence: '+', ev: 'Married Laurene' },
  { who: 'Steve Jobs', b: { year: 1955, month: 2, day: 24, hour: 19, minute: 15 }, g: 'male', date: '1997-09-16', domain: '事业', valence: '+', ev: 'Interim CEO Apple' },
  { who: 'Steve Jobs', b: { year: 1955, month: 2, day: 24, hour: 19, minute: 15 }, g: 'male', date: '2011-08-24', domain: '事业', valence: '-', ev: 'Resigned CEO' },
  { who: 'Steve Jobs', b: { year: 1955, month: 2, day: 24, hour: 19, minute: 15 }, g: 'male', date: '2011-10-05', domain: '健康', valence: '-', ev: 'Passed away' },
  // 2. Bill Gates (1955-10-28 22:00, M, Rodden AA)
  { who: 'Bill Gates', b: { year: 1955, month: 10, day: 28, hour: 22, minute: 0 }, g: 'male', date: '1975-04-04', domain: '事业', valence: '+', ev: 'Founded Microsoft' },
  { who: 'Bill Gates', b: { year: 1955, month: 10, day: 28, hour: 22, minute: 0 }, g: 'male', date: '1994-01-01', domain: '感情', valence: '+', ev: 'Married Melinda' },
  { who: 'Bill Gates', b: { year: 1955, month: 10, day: 28, hour: 22, minute: 0 }, g: 'male', date: '2000-01-13', domain: '事业', valence: '-', ev: 'Stepped down CEO' },
  { who: 'Bill Gates', b: { year: 1955, month: 10, day: 28, hour: 22, minute: 0 }, g: 'male', date: '2008-06-27', domain: '事业', valence: '-', ev: 'Left daily MS role' },
  { who: 'Bill Gates', b: { year: 1955, month: 10, day: 28, hour: 22, minute: 0 }, g: 'male', date: '2021-05-03', domain: '感情', valence: '-', ev: 'Announced divorce' },
  // 3. Richard Nixon (1913-01-09 21:35, M, Rodden AA)
  { who: 'Richard Nixon', b: { year: 1913, month: 1, day: 9, hour: 21, minute: 35 }, g: 'male', date: '1940-06-21', domain: '感情', valence: '+', ev: 'Married Pat' },
  { who: 'Richard Nixon', b: { year: 1913, month: 1, day: 9, hour: 21, minute: 35 }, g: 'male', date: '1968-11-05', domain: '事业', valence: '+', ev: 'Won Presidency' },
  { who: 'Richard Nixon', b: { year: 1913, month: 1, day: 9, hour: 21, minute: 35 }, g: 'male', date: '1974-08-09', domain: '事业', valence: '-', ev: 'Resigned Presidency' },
  // 4. Margaret Thatcher (1925-10-13 09:00, F, Rodden AA)
  { who: 'Margaret Thatcher', b: { year: 1925, month: 10, day: 13, hour: 9, minute: 0 }, g: 'female', date: '1951-12-13', domain: '感情', valence: '+', ev: 'Married Denis' },
  { who: 'Margaret Thatcher', b: { year: 1925, month: 10, day: 13, hour: 9, minute: 0 }, g: 'female', date: '1979-05-04', domain: '事业', valence: '+', ev: 'Became UK PM' },
  { who: 'Margaret Thatcher', b: { year: 1925, month: 10, day: 13, hour: 9, minute: 0 }, g: 'female', date: '1990-11-22', domain: '事业', valence: '-', ev: 'Resigned UK PM' },
  // 5. Tony Blair (1953-05-06 06:10, M, Rodden AA)
  { who: 'Tony Blair', b: { year: 1953, month: 5, day: 6, hour: 6, minute: 10 }, g: 'male', date: '1997-05-02', domain: '事业', valence: '+', ev: 'Became UK PM' },
  { who: 'Tony Blair', b: { year: 1953, month: 5, day: 6, hour: 6, minute: 10 }, g: 'male', date: '2007-05-10', domain: '事业', valence: '-', ev: 'Announced resignation' },
  { who: 'Tony Blair', b: { year: 1953, month: 5, day: 6, hour: 6, minute: 10 }, g: 'male', date: '2007-06-27', domain: '事业', valence: '-', ev: 'Left office' },
  // 6. David Cameron (1966-10-09 06:00, M, Rodden AA)
  { who: 'David Cameron', b: { year: 1966, month: 10, day: 9, hour: 6, minute: 0 }, g: 'male', date: '2010-05-11', domain: '事业', valence: '+', ev: 'Became UK PM' },
  { who: 'David Cameron', b: { year: 1966, month: 10, day: 9, hour: 6, minute: 0 }, g: 'male', date: '2016-06-24', domain: '事业', valence: '-', ev: 'Resigned post-Brexit' },
  // 7. Boris Johnson (1964-06-19 14:00, M, Rodden A)
  { who: 'Boris Johnson', b: { year: 1964, month: 6, day: 19, hour: 14, minute: 0 }, g: 'male', date: '2019-07-24', domain: '事业', valence: '+', ev: 'Became UK PM' },
  { who: 'Boris Johnson', b: { year: 1964, month: 6, day: 19, hour: 14, minute: 0 }, g: 'male', date: '2022-07-07', domain: '事业', valence: '-', ev: 'Announced resignation' },
  // 8. Donald Trump (1946-06-14 10:54, M, Rodden AA)
  { who: 'Donald Trump', b: { year: 1946, month: 6, day: 14, hour: 10, minute: 54 }, g: 'male', date: '2005-01-22', domain: '感情', valence: '+', ev: 'Married Melania' },
  { who: 'Donald Trump', b: { year: 1946, month: 6, day: 14, hour: 10, minute: 54 }, g: 'male', date: '2016-11-08', domain: '事业', valence: '+', ev: 'Won 1st election' },
  { who: 'Donald Trump', b: { year: 1946, month: 6, day: 14, hour: 10, minute: 54 }, g: 'male', date: '2021-01-20', domain: '事业', valence: '-', ev: 'Left White House' },
  { who: 'Donald Trump', b: { year: 1946, month: 6, day: 14, hour: 10, minute: 54 }, g: 'male', date: '2024-07-13', domain: '健康', valence: '-', ev: 'Assassination attempt' },
  { who: 'Donald Trump', b: { year: 1946, month: 6, day: 14, hour: 10, minute: 54 }, g: 'male', date: '2024-11-05', domain: '事业', valence: '+', ev: 'Won 2nd election' },
  // 9. Barack Obama (1961-08-04 19:24, M, Rodden AA)
  { who: 'Barack Obama', b: { year: 1961, month: 8, day: 4, hour: 19, minute: 24 }, g: 'male', date: '1992-10-03', domain: '感情', valence: '+', ev: 'Married Michelle' },
  { who: 'Barack Obama', b: { year: 1961, month: 8, day: 4, hour: 19, minute: 24 }, g: 'male', date: '2008-11-04', domain: '事业', valence: '+', ev: 'Won Presidency' },
  { who: 'Barack Obama', b: { year: 1961, month: 8, day: 4, hour: 19, minute: 24 }, g: 'male', date: '2017-01-20', domain: '事业', valence: '-', ev: 'Left office' },
  // 10. Elon Musk (1971-06-28 07:30, M, Rodden AA)
  { who: 'Elon Musk', b: { year: 1971, month: 6, day: 28, hour: 7, minute: 30 }, g: 'male', date: '2022-10-27', domain: '事业', valence: '+', ev: 'Acquired Twitter' },
  { who: 'Elon Musk', b: { year: 1971, month: 6, day: 28, hour: 7, minute: 30 }, g: 'male', date: '2023-05-11', domain: '事业', valence: '-', ev: 'Stepped down TW CEO' },
  // 11. Ronald Reagan (1911-02-06 04:16, M, Rodden AA)
  { who: 'Ronald Reagan', b: { year: 1911, month: 2, day: 6, hour: 4, minute: 16 }, g: 'male', date: '1980-11-04', domain: '事业', valence: '+', ev: 'Won Presidency' },
  { who: 'Ronald Reagan', b: { year: 1911, month: 2, day: 6, hour: 4, minute: 16 }, g: 'male', date: '1981-03-30', domain: '健康', valence: '-', ev: 'Assassination attempt' },
  // 12. Joe Biden (1942-11-20 08:30, M, Rodden A)
  { who: 'Joe Biden', b: { year: 1942, month: 11, day: 20, hour: 8, minute: 30 }, g: 'male', date: '2020-11-07', domain: '事业', valence: '+', ev: 'Projected winner' },
  { who: 'Joe Biden', b: { year: 1942, month: 11, day: 20, hour: 8, minute: 30 }, g: 'male', date: '2024-07-21', domain: '事业', valence: '-', ev: 'Withdrew from race' },
  // 13. Emmanuel Macron (1977-12-21 10:40, M, Rodden AA)
  { who: 'Emmanuel Macron', b: { year: 1977, month: 12, day: 21, hour: 10, minute: 40 }, g: 'male', date: '2017-05-07', domain: '事业', valence: '+', ev: 'Won French Presidency' },
  // 14. Michael Jordan (1963-02-17 01:40, M, Rodden AA)
  { who: 'Michael Jordan', b: { year: 1963, month: 2, day: 17, hour: 1, minute: 40 }, g: 'male', date: '1993-10-06', domain: '事业', valence: '-', ev: '1st NBA retirement' },
  { who: 'Michael Jordan', b: { year: 1963, month: 2, day: 17, hour: 1, minute: 40 }, g: 'male', date: '1995-03-18', domain: '事业', valence: '+', ev: 'NBA return' },
  { who: 'Michael Jordan', b: { year: 1963, month: 2, day: 17, hour: 1, minute: 40 }, g: 'male', date: '1999-01-13', domain: '事业', valence: '-', ev: '2nd NBA retirement' },
  // 15. Arnold Schwarzenegger (1947-07-30 04:10, M, Rodden A)
  { who: 'Arnold Schwarzenegger', b: { year: 1947, month: 7, day: 30, hour: 4, minute: 10 }, g: 'male', date: '2003-10-07', domain: '事业', valence: '+', ev: 'Won CA Governor' },
  { who: 'Arnold Schwarzenegger', b: { year: 1947, month: 7, day: 30, hour: 4, minute: 10 }, g: 'male', date: '2011-05-09', domain: '感情', valence: '-', ev: 'Separated Shriver' },
  // 16. Princess Diana (1961-07-01 19:45, F, Rodden A)
  { who: 'Princess Diana', b: { year: 1961, month: 7, day: 1, hour: 19, minute: 45 }, g: 'female', date: '1981-07-29', domain: '感情', valence: '+', ev: 'Royal wedding' },
  { who: 'Princess Diana', b: { year: 1961, month: 7, day: 1, hour: 19, minute: 45 }, g: 'female', date: '1996-08-28', domain: '感情', valence: '-', ev: 'Divorce finalized' },
  { who: 'Princess Diana', b: { year: 1961, month: 7, day: 1, hour: 19, minute: 45 }, g: 'female', date: '1997-08-31', domain: '健康', valence: '-', ev: 'Fatal Paris crash' },
];

const SCHOOLS = ['Ziping-Tiaohou', 'Mangpai-Taiji', 'Qintian-Feixing', 'Sanhe-Ziwei', 'Taiji-4School', 'RawDensity'];
const allScores = Object.fromEntries(SCHOOLS.map(s => [s, []])); // each entry: { pct, monthSeries, cat }

for (const c of PUBLIC_DATASET) {
  const [y, m, d] = c.date.split('-').map(Number);
  const daysInM = new Date(y, m, 0).getDate();
  const start = { year: y, month: m, day: 1, hour: 12, minute: 0 };
  const refDt = { year: y, month: m, day: d, hour: 12, minute: 0 };
  const bz = buildBazi(c.b, c.g, refDt);
  const zw = await buildZiwei(c.b, c.g, refDt);
  const conv = buildDailyCalendarAndConvergence(start, daysInM, bz, zw._astrolabe, zw, null);
  const brief = buildTaijiBrief(bz, zw, zw._astrolabe, conv.dailyCalendar, c.g);
  const taiji = { tiaohou: brief.zipingTiaohou, mangpai: brief.mangpaiTaiji };
  const di = d - 1;
  const cat = `${c.domain}${c.valence}`;

  const evals = conv.dailyCalendar.map(day => evaluateFourSchoolsOnDay(day, bz, zw, zw._astrolabe, taiji, c.domain, c.valence));
  const seriesMap = {
    'Ziping-Tiaohou': evals.map(e => e.ziping.count),
    'Mangpai-Taiji': evals.map(e => e.mangpai.count),
    'Qintian-Feixing': evals.map(e => e.qintian.count),
    'Sanhe-Ziwei': evals.map(e => e.sanhe.count),
    'Taiji-4School': evals.map(e => e.total),
    'RawDensity': conv.convergenceTimeline.map(t => t.densityCount),
  };

  for (const s of SCHOOLS) {
    const ser = seriesMap[s];
    const pct = percentileInWindow(ser, di);
    // Precompute every possible day's percentile in this month for exact permutation p-value
    const dayPcts = ser.map((_, idx) => percentileInWindow(ser, idx));
    allScores[s].push({ pct, dayPcts, cat, who: c.who, date: c.date, ev: c.ev });
  }
}

// Deterministic Monte Carlo permutation p-value (10,000 random draws from each month's actual day distribution)
let seed = 20261209 >>> 0;
const rand = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);

function summarize(rows) {
  const n = rows.length;
  const obsMean = rows.reduce((a, r) => a + r.pct, 0) / n;
  const top20 = rows.filter(r => r.pct >= 0.8).length;
  const TRIALS = 10000;
  let ge = 0;
  for (let t = 0; t < TRIALS; t++) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const dp = rows[i].dayPcts;
      sum += dp[Math.floor(rand() * dp.length)];
    }
    if (sum / n >= obsMean) ge++;
  }
  return {
    n,
    meanPct: +obsMean.toFixed(3),
    liftVsRandom: +(obsMean - 0.5).toFixed(3),
    top20Rate: `${top20}/${n} (${Math.round(top20 * 100 / n)}%)`,
    pValue: +((ge + 1) / (TRIALS + 1)).toFixed(4),
  };
}

const overall = {};
for (const s of SCHOOLS) overall[s] = summarize(allScores[s]);

const byCategory = {};
const cats = ['事业+', '事业-', '感情+', '感情-', '健康-'];
for (const cat of cats) {
  byCategory[cat] = {};
  for (const s of SCHOOLS) {
    const sub = allScores[s].filter(r => r.cat === cat);
    if (sub.length) byCategory[cat][s] = summarize(sub);
  }
}

console.log('=== 4-SCHOOL REAL-WORLD ABLATION TOURNAMENT (47 VERIFIED EVENTS, 16 RODDEN AA/A HUMANS) ===');
console.table(overall);
console.log('\n=== BREAKDOWN BY EVENT CATEGORY ===');
for (const cat of cats) {
  console.log(`\n--- ${cat} (n=${byCategory[cat]['Ziping-Tiaohou'].n}) ---`);
  console.table(byCategory[cat]);
}

const flags = new Map();
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i].startsWith('--') && process.argv[i + 1]) { flags.set(process.argv[i].slice(2), process.argv[i + 1]); i++; }
}
const out = flags.get('out');
if (out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ events: PUBLIC_DATASET.length, people: 16, overall, byCategory }, null, 2), 'utf8');
  console.log(`✓ 已保存淘汰赛报告：${out}`);
}
