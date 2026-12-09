#!/usr/bin/env node
/**
 * wupai.mjs · 五派古典命理无损排盘引擎（零硬编码打分，只出客观盘面事实）
 *
 * 覆盖五派：
 *   1. 八字（子平四柱/十神/藏干/旺衰调候 + 盲派宾主/禄刃/墓库/合冲刑害穿破底座）
 *   2. 紫微斗数（三合十二宫 + 钦天四化来因宫/离心自化/向心自化/十二宫飞星 + 大限流年流月流日）
 *   3. 大六壬（即时问事课：四课/三传/课体/十二天将/月将/丁马驿马桃花空亡/本命行年）
 *   4. 六爻（即时问事卦或出生终身卦：本变卦/世应/六亲/伏神/动变/旺衰/旬空/六神/完整爻辞与应期）
 *   5. 奇门遁甲（即时问事盘或出生终身盘：阴阳遁局/值符值使/九宫门星神干/格局/空亡驿马）
 *
 * 用法：
 *   # 1) 即时问事五派合参 + 未来21天逐日流日扫描（如：近期何时进账/遇异性缘）
 *   node scripts/wupai.mjs --birth "1990-06-15 10:30" --gender male --ask "2026-12-09 13:00" --question "近期何时有进账与异性缘" --days 21
 *
 *   # 2) 历史/指定月份神韵回溯（自动按节气+农历初一切分全月每一天，不虚构即时卦）
 *   node scripts/wupai.mjs --birth "1990-06-15 10:30" --gender male --month 2026-06
 *
 *   # 3) 可选真太阳时经度 & 输出文件
 *   node scripts/wupai.mjs --birth "1990-06-15 10:30" --gender male --longitude 116.4 --out chart.json
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NM = path.resolve(HERE, '..', 'node_modules');
const require = createRequire(import.meta.url);
const iztro = require(path.join(NM, 'iztro'));
const taibu = require(path.join(NM, 'taibu-core'));
const mingyu = require(path.join(NM, 'mingyu-core', 'dist', 'bazi', 'index.js'));
const { Solar } = require(path.join(NM, 'lunar-javascript'));
const { getTenGod, getTenGodForBranch } = mingyu;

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

function parseDateTime(str) {
  const m = String(str).trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):?(\d{0,2}))?/);
  if (!m) throw new Error(`无效时间格式: ${str}`);
  return { year: +m[1], month: +m[2], day: +m[3], hour: m[4] != null ? +m[4] : 12, minute: m[5] ? +m[5] : 0 };
}

const timeIndex = (h) => Math.floor(((h + 1) % 24) / 2);
const pad2 = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.year}-${pad2(d.month)}-${pad2(d.day)}`;
const fmtIso = (d) => `${fmtDate(d)}T${pad2(d.hour)}:${pad2(d.minute)}:00+08:00`;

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
const question = flags.get('question') ? String(flags.get('question')) : '近期何时有进账与异性缘';
const days = Number(flags.get('days') || 21);

// ---- 干支合冲刑害破基础表（纯客观关系） ----
const WU_HE = { 甲: '己', 乙: '庚', 丙: '辛', 丁: '壬', 戊: '癸', 己: '甲', 庚: '乙', 辛: '丙', 壬: '丁', 癸: '戊' };
const GAN_CHONG = { 甲: '庚', 乙: '辛', 丙: '壬', 丁: '癸', 庚: '甲', 辛: '乙', 壬: '丙', 癸: '丁' };
const LIU_HE = { 子: '丑', 丑: '子', 寅: '亥', 亥: '寅', 卯: '戌', 戌: '卯', 辰: '酉', 酉: '辰', 巳: '申', 申: '巳', 午: '未', 未: '午' };
const LIU_CHONG = { 子: '午', 午: '子', 丑: '未', 未: '丑', 寅: '申', 申: '寅', 卯: '酉', 酉: '卯', 辰: '戌', 戌: '辰', 巳: '亥', 亥: '巳' };
const LIU_HAI = { 子: '未', 未: '子', 丑: '午', 午: '丑', 寅: '巳', 巳: '寅', 卯: '辰', 辰: '卯', 申: '亥', 亥: '申', 酉: '戌', 戌: '酉' };
const LIU_PO = { 子: '酉', 酉: '子', 卯: '午', 午: '卯', 辰: '丑', 丑: '辰', 未: '戌', 戌: '未', 寅: '亥', 亥: '寅', 巳: '申', 申: '巳' };
const SAN_HE = { 水: ['申', '子', '辰'], 木: ['亥', '卯', '未'], 火: ['寅', '午', '戌'], 金: ['巳', '酉', '丑'] };
const SAN_XING = {
  子: ['卯'], 卯: ['子'], 寅: ['巳', '申'], 巳: ['申', '寅'], 申: ['寅', '巳'],
  丑: ['戌', '未'], 戌: ['未', '丑'], 未: ['丑', '戌'], 辰: ['辰'], 午: ['午'], 酉: ['酉'], 亥: ['亥']
};
const LU_GAN = { 甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '巳', 己: '午', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子' };
const REN_GAN = { 甲: '卯', 乙: '辰', 丙: '午', 丁: '未', 戊: '午', 己: '未', 庚: '酉', 辛: '戌', 壬: '子', 癸: '丑' };
const TAO_HUA = { 申: '酉', 子: '酉', 辰: '酉', 寅: '卯', 午: '卯', 戌: '卯', 巳: '午', 酉: '午', 丑: '午', 亥: '子', 卯: '子', 未: '子' };
const YI_MA = { 申: '寅', 子: '寅', 辰: '寅', 寅: '申', 午: '申', 戌: '申', 巳: '亥', 酉: '亥', 丑: '亥', 亥: '巳', 卯: '巳', 未: '巳' };
const MUTAGEN_NAMES = ['禄', '权', '科', '忌'];

function calcPairRelations(pillars, targetLabel, targetGz) {
  const tg = targetGz[0], tz = targetGz[1];
  const labels = ['年', '月', '日', '时'];
  const rels = [];
  pillars.forEach((p, idx) => {
    const lb = labels[idx];
    const pg = p[0], pz = p[1];
    if (WU_HE[pg] === tg) rels.push(`${targetLabel}(${targetGz})天干五合${lb}干(${pg})`);
    if (GAN_CHONG[pg] === tg) rels.push(`${targetLabel}(${targetGz})天干相冲${lb}干(${pg})`);
    if (LIU_HE[pz] === tz) rels.push(`${targetLabel}(${targetGz})六合${lb}支(${pz})`);
    if (LIU_CHONG[pz] === tz) rels.push(`${targetLabel}(${targetGz})六冲${lb}支(${pz})`);
    if (LIU_HAI[pz] === tz) rels.push(`${targetLabel}(${targetGz})六害${lb}支(${pz})`);
    if (LIU_PO[pz] === tz) rels.push(`${targetLabel}(${targetGz})相破${lb}支(${pz})`);
    if (SAN_XING[pz]?.includes(tz)) rels.push(`${targetLabel}(${targetGz})相刑${lb}支(${pz})`);
    if (p === targetGz) rels.push(`${targetLabel}(${targetGz})伏吟${lb}柱`);
  });
  const allZhi = [...new Set([...pillars.map(p => p[1]), tz])];
  for (const [wx, arr] of Object.entries(SAN_HE)) {
    if (arr.includes(tz)) {
      const hits = arr.filter(z => allZhi.includes(z));
      if (hits.length === 3) rels.push(`${targetLabel}(${tz})凑齐${wx}三合局(${hits.join('')})`);
    }
  }
  return rels;
}

// ---- 1. 八字 + 盲派底座 ----
function buildBazi(b, g, refDt) {
  const r = mingyu.baziCalculator.calculateBazi({
    year: b.year, month: b.month, day: b.day, timeIndex: timeIndex(b.hour), gender: g
  });
  const p = r.pillars;
  const pillars = [p.year.ganZhi, p.month.ganZhi, p.day.ganZhi, p.hour.ganZhi];
  const dm = r.dayMaster.gan;

  const dayun = (r.luckInfo?.cycles || []).filter(c => !c.isXiaoyun).map(c => ({
    age: c.age, startYear: c.startSolarTime?.year, endYear: c.endSolarTime?.year,
    ganZhi: c.ganZhi,
    tenGod: getTenGod(c.ganZhi[0], dm),
    tenGodZhi: getTenGodForBranch(c.ganZhi[1], dm),
  }));
  const currentDayun = dayun.find(d => d.startYear <= refDt.year && d.endYear >= refDt.year) || null;

  const refSolar = Solar.fromYmdHms(refDt.year, refDt.month, refDt.day, refDt.hour, refDt.minute, 0);
  const refEc = refSolar.getLunar().getEightChar();
  const refYearGz = refEc.getYear();
  const refMonthGz = refEc.getMonth();
  const refDayGz = refEc.getDay();

  const mangpaiBase = {
    binWei_Wai: { year: p.year.ganZhi, month: p.month.ganZhi },
    zhuWei_Wo: { day: p.day.ganZhi, hour: p.hour.ganZhi },
    dayMasterLu: LU_GAN[dm],
    dayMasterRen: REN_GAN[dm],
    natalTaoHua_byYear: TAO_HUA[pillars[0][1]],
    natalTaoHua_byDay: TAO_HUA[pillars[2][1]],
    natalYiMa_byYear: YI_MA[pillars[0][1]],
    natalYiMa_byDay: YI_MA[pillars[2][1]],
    muKuPositions: pillars.map((gz, i) => ['辰', '戌', '丑', '未'].includes(gz[1]) ? `${['年','月','日','时'][i]}(${gz})` : null).filter(Boolean),
    natalGongRelations: r.pillarRelations,
  };

  return {
    pillars,
    dayMaster: r.dayMaster,
    tenGods: r.tenGods,
    hiddenStems: r.hiddenStems,
    hiddenTenGods: r.hiddenTenGods,
    nayin: r.nayin,
    shensha: r.shensha,
    kongWang: r.kongWang,
    wuxingStrength: r.wuxingStrength,
    analysis: r.analysis,
    mangpaiBase,
    dayun,
    currentDayun,
    refMomentGanZhi: {
      year: { gz: refYearGz, tenGod: getTenGod(refYearGz[0], dm), tenGodZhi: getTenGodForBranch(refYearGz[1], dm), relations: calcPairRelations(pillars, '流年', refYearGz) },
      month: { gz: refMonthGz, tenGod: getTenGod(refMonthGz[0], dm), tenGodZhi: getTenGodForBranch(refMonthGz[1], dm), relations: calcPairRelations(pillars, '流月', refMonthGz) },
      day: { gz: refDayGz, tenGod: getTenGod(refDayGz[0], dm), tenGodZhi: getTenGodForBranch(refDayGz[1], dm), relations: calcPairRelations(pillars, '当日', refDayGz) },
    }
  };
}

// ---- 2. 紫微斗数 + 钦天四化（来因宫、离心/向心自化、taibu十二宫飞星） ----
async function buildZiwei(b, g, refDt) {
  let a;
  if (longitude != null) {
    const res = taibu.calculateZiweiDataWithAstrolabe({
      gender: g, birthYear: b.year, birthMonth: b.month, birthDay: b.day,
      birthHour: b.hour, birthMinute: b.minute || 0, calendarType: 'solar', longitude
    });
    a = res.astrolabe;
  } else {
    a = iztro.astro.bySolar(`${b.year}-${b.month}-${b.day}`, timeIndex(b.hour), g === 'female' ? '女' : '男', true, 'zh-CN');
  }

  const yearStem = a.chineseDate.trim()[0];
  const flyingRes = await taibu.calculateZiweiFlyingStar({
    gender: g, birthYear: b.year, birthMonth: b.month, birthDay: b.day,
    birthHour: b.hour, birthMinute: b.minute || 0, calendarType: 'solar',
    ...(longitude != null ? { longitude } : {}),
    queries: a.palaces.map(p => ({ type: 'mutagedPlaces', palace: p.name })),
  });
  const flightsByPalace = new Map();
  (flyingRes.results || []).forEach(res => {
    flightsByPalace.set(res.queryTarget.palace, res.actualFlights || []);
  });

  const palacesRaw = a.palaces.map((p, idx) => {
    const rawFlights = flightsByPalace.get(p.name) || [];
    const flights = rawFlights.map(f => ({
      mutagen: f.mutagen,
      starName: f.starName,
      targetPalace: f.targetPalace,
      isSelfMutaged: f.targetPalace === p.name,
    }));
    const liXinSelfMutagens = flights.filter(f => f.isSelfMutaged).map(f => `离心自化${f.mutagen}(${f.starName})`);
    return {
      index: idx,
      name: p.name,
      heavenlyStem: p.heavenlyStem,
      earthlyBranch: p.earthlyBranch,
      ganZhi: `${p.heavenlyStem}${p.earthlyBranch}`,
      isLaiYinPalace: p.isOriginalPalace || p.heavenlyStem === yearStem,
      isBodyPalace: p.isBodyPalace,
      majorStars: p.majorStars.map(s => `${s.name}(${s.brightness}${s.mutagen ? '·生年' + s.mutagen : ''})`),
      minorStars: p.minorStars.map(s => `${s.name}${s.mutagen ? '(生年' + s.mutagen + ')' : ''}`),
      adjectiveStars: p.adjectiveStars.map(s => s.name),
      decadal: p.decadal,
      liXinSelfMutagens,
      flights,
    };
  });

  const palaces = palacesRaw.map((p, idx) => {
    const opp = palacesRaw[(idx + 6) % 12];
    const xiangXinFromOpp = opp.flights
      .filter(f => f.targetPalace === p.name)
      .map(f => `对宫(${opp.name}${opp.ganZhi})向心化${f.mutagen}(${f.starName})入本宫`);
    const incomingFromWo = palacesRaw
      .filter(src => src.name !== p.name && ['命宫', '财帛', '官禄', '田宅', '福德', '疾厄'].includes(src.name))
      .flatMap(src => src.flights.filter(f => f.targetPalace === p.name).map(f => `${src.name}飞${f.mutagen}(${f.starName})`));
    return {
      ...p,
      xiangXinSelfMutagens: xiangXinFromOpp,
      incomingFromWoPalaces: incomingFromWo,
    };
  });

  const laiYin = palaces.find(p => p.isLaiYinPalace);
  const h = a.horoscope(fmtDate(refDt), timeIndex(refDt.hour));

  const formatScope = (sc) => ({
    stemBranch: `${sc.heavenlyStem}${sc.earthlyBranch}`,
    natalPalace: `${a.palaces[sc.index]?.name}(${a.palaces[sc.index]?.earthlyBranch})`,
    mutagenTargets: sc.mutagen.map((star, mi) => {
      const tp = a.palaces.find(pp => [...pp.majorStars, ...pp.minorStars].some(s => s.name === star));
      const roleIdx = tp ? tp.index : -1;
      const scopeRole = roleIdx >= 0 ? sc.palaceNames[roleIdx] : '';
      return `${MUTAGEN_NAMES[mi]}:${star}->本命${tp?.name || '?'}(${tp?.earthlyBranch || '?'})/${sc.name}${scopeRole}`;
    }),
  });

  return {
    fiveElementsClass: a.fiveElementsClass,
    mingLord: a.soul,
    soulLord: a.body,
    laiYinPalace: laiYin ? `${laiYin.name}(${laiYin.ganZhi})` : null,
    palaces,
    refMomentHoroscope: {
      date: fmtDate(refDt),
      decadal: formatScope(h.decadal),
      yearly: formatScope(h.yearly),
      monthly: formatScope(h.monthly),
      daily: formatScope(h.daily),
    },
    _astrolabe: a,
  };
}

// ---- 3. 大六壬（即时问事课） ----
function buildDaliuren(b, g, dt, q) {
  const r = taibu.calculateDaliuren({
    date: fmtDate(dt), hour: dt.hour, minute: dt.minute || 0,
    question: q, birthYear: b.year, gender: g,
  });
  return {
    dateInfo: r.dateInfo, keName: r.keName, keTi: r.keTi,
    siKe: r.siKe, sanChuan: r.sanChuan,
    benMing: r.benMing, xingNian: r.xingNian,
    shenSha: r.shenSha, gongInfos: r.gongInfos,
  };
}

// ---- 4. 六爻（即时问事卦 或 出生终身卦） ----
async function buildLiuyao(dt, q, note) {
  const r = await taibu.calculateLiuyao({
    question: q, method: 'time',
    yongShenTargets: ['官鬼', '妻财', '子孙', '父母', '兄弟'],
    date: fmtIso(dt),
  });
  return {
    note,
    hexagramName: r.hexagramName, hexagramGong: r.hexagramGong, hexagramElement: r.hexagramElement,
    changedHexagramName: r.changedHexagramName, changedHexagramGong: r.changedHexagramGong,
    guaCi: r.guaCi, xiangCi: r.xiangCi, changedGuaCi: r.changedGuaCi,
    ganZhiTime: r.ganZhiTime, kongWang: r.kongWang,
    liuChongGuaInfo: r.liuChongGuaInfo, liuHeGuaInfo: r.liuHeGuaInfo, fuShen: r.fuShen,
    fullYaos: (r.fullYaos || []).map(y => ({
      position: y.position, liuQin: y.liuQin, naJia: y.naJia, element: y.wuXing,
      changing: y.isChanging, movementLabel: y.movementLabel,
      isShiYao: y.isShiYao, isYingYao: y.isYingYao,
      liuShen: y.liuShen, kongWangState: y.kongWangState, strength: y.strength?.wangShuai,
      changedYao: y.changedYao ? { liuQin: y.changedYao.liuQin, naJia: y.changedYao.naJia, element: y.changedYao.wuXing, relation: y.changedYao.relation } : null,
      yaoCi: y.yaoCi,
    })),
    yongShen: r.yongShen, warnings: r.warnings, timeRecommendations: r.timeRecommendations,
  };
}

// ---- 5. 奇门遁甲 ----
async function buildQimen(dt, note) {
  const r = await taibu.calculateQimen({ year: dt.year, month: dt.month, day: dt.day, hour: dt.hour, minute: dt.minute || 0 });
  return {
    note, siZhu: r.siZhu, dunType: r.dunType, juNumber: r.juNumber, yuan: r.yuan,
    xunShou: r.xunShou, zhiFu: r.zhiFu, zhiShi: r.zhiShi, kongWang: r.kongWang, yiMa: r.yiMa,
    globalFormations: r.globalFormations,
    palaces: r.palaces.map(p => ({
      palaceIndex: p.palaceIndex, palaceName: p.palaceName, direction: p.direction,
      earthStem: p.earthStem, heavenStem: p.heavenStem, star: p.star, gate: p.gate, deity: p.deity,
      formations: p.formations, isKongWang: p.isKongWang, elementState: p.elementState, isRuMu: !!p.isRuMu, isYiMa: !!p.isYiMa
    })),
  };
}

// ---- 6. 逐日客观测算表（零打分，含节气与农历初一换月界线） ----
function buildDailyCalendar(startDt, numDays, baziObj, astrolabe, daliurenObj) {
  const dm = baziObj.dayMaster.gan;
  const pillars = baziObj.pillars;
  const moZhi = daliurenObj?.sanChuan?.mo?.[0]?.slice(-1) || '';
  const chuZhi = daliurenObj?.sanChuan?.chu?.[0]?.slice(-1) || '';
  const list = [];

  const baseDate = new Date(startDt.year, startDt.month - 1, startDt.day);
  for (let i = 0; i < numDays; i++) {
    const dt = new Date(baseDate.getTime() + i * 86400000);
    const y = dt.getFullYear(), m = dt.getMonth() + 1, d = dt.getDate();
    const dateStr = `${y}-${pad2(m)}-${pad2(d)}`;
    const solar = Solar.fromYmdHms(y, m, d, 12, 0, 0);
    const lunar = solar.getLunar();
    const ec = lunar.getEightChar();
    const dayGz = ec.getDay();
    const monthGz = ec.getMonth();

    const h = astrolabe.horoscope(dateStr, 6);
    const dailyMingNatal = astrolabe.palaces[h.daily.index];
    const monthlyMingNatal = astrolabe.palaces[h.monthly.index];

    const fmtMut = (sc) => sc.mutagen.map((star, mi) => {
      const tp = astrolabe.palaces.find(pp => [...pp.majorStars, ...pp.minorStars].some(s => s.name === star));
      const scopeRole = tp ? sc.palaceNames[tp.index] : '?';
      return `${MUTAGEN_NAMES[mi]}:${star}->本命${tp?.name || '?'}(${tp?.earthlyBranch || '?'})/${sc.name}${scopeRole}`;
    });

    const dailyStars = [];
    (h.daily.stars || []).forEach((arr, pi) => {
      if (arr && arr.length) {
        const pn = astrolabe.palaces[pi].name;
        const rn = h.daily.palaceNames[pi];
        arr.forEach(s => {
          if (['日禄', '日马', '日鸾', '日喜', '日羊', '日陀'].includes(s.name)) {
            dailyStars.push(`${s.name}@本命${pn}(日${rn})`);
          }
        });
      }
    });

    const liurenMatches = [];
    if (daliurenObj) {
      const dz = dayGz[1];
      if (chuZhi) {
        if (dz === chuZhi) liurenMatches.push(`值初传(${chuZhi})`);
        if (LIU_HE[chuZhi] === dz) liurenMatches.push(`合初传(${chuZhi})`);
      }
      if (moZhi) {
        if (dz === moZhi) liurenMatches.push(`值末传(${moZhi})`);
        if (LIU_HE[moZhi] === dz) liurenMatches.push(`合末传(${moZhi})`);
        if (LIU_CHONG[moZhi] === dz) liurenMatches.push(`冲末传(${moZhi})`);
      }
      if ((daliurenObj.dateInfo?.kongWang || []).includes(dz)) liurenMatches.push(`填大六壬日空(${dz})`);
    }

    list.push({
      date: dateStr,
      lunar: `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`,
      jieQi: lunar.getJieQi() || '',
      baziMonthGz: monthGz,
      baziDayGz: dayGz,
      tenGodStem: getTenGod(dayGz[0], dm),
      tenGodBranch: getTenGodForBranch(dayGz[1], dm),
      baziNatalTriggers: calcPairRelations(pillars, '流日', dayGz),
      ziweiMonthly: `${h.monthly.heavenlyStem}${h.monthly.earthlyBranch}@本命${monthlyMingNatal.name}(${monthlyMingNatal.earthlyBranch})`,
      ziweiMonthlyMutagens: fmtMut(h.monthly),
      ziweiDaily: `${h.daily.heavenlyStem}${h.daily.earthlyBranch}@本命${dailyMingNatal.name}(${dailyMingNatal.earthlyBranch})`,
      ziweiDailyMutagens: fmtMut(h.daily),
      ziweiDailyStars: dailyStars,
      ...(daliurenObj ? { daliurenTriggers: liurenMatches } : {}),
    });
  }
  return list;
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

  const bazi = buildBazi(birth, gender, refDt);
  const ziweiFull = await buildZiwei(birth, gender, refDt);
  const { _astrolabe, ...ziwei } = ziweiFull;

  let output;
  if (isMonthMode) {
    const lifetimeLiuyao = await buildLiuyao(birth, '终身卦及流月应期参考', '出生时刻终身卦（用于月份应期对照，非即时起卦）');
    const lifetimeQimen = await buildQimen(birth, '出生时刻终身奇门盘（用于月份引动对照，非即时起局）');
    const dailyCalendar = buildDailyCalendar(scanStart, scanDays, bazi, _astrolabe, null);
    output = {
      meta: {
        mode: 'month_retrospective',
        birth: birthStr, gender: genderZh, longitude: longitude ?? null,
        targetMonth: targetMonthStr, calendarDaysScanned: scanDays,
        note: '纯客观五派古典月份神韵回溯数据（零打分）。严格按节气(baziMonthGz)与农历初一(ziweiMonthly)切分全月转折。',
      },
      bazi, ziwei,
      qimen_lifetime: lifetimeQimen,
      liuyao_lifetime: lifetimeLiuyao,
      dailyCalendar,
    };
  } else {
    const daliuren = buildDaliuren(birth, gender, ask, question);
    const liuyao = await buildLiuyao(ask, question, '当前问事时刻即时起卦（《增删卜易》问事占）');
    const qimen = await buildQimen(ask, '当前问事时刻即时奇门盘');
    const dailyCalendar = buildDailyCalendar(scanStart, scanDays, bazi, _astrolabe, daliuren);
    output = {
      meta: {
        mode: 'instant_divination',
        birth: birthStr, gender: genderZh, longitude: longitude ?? null,
        askTime: askStr, question, calendarDaysScanned: scanDays,
        note: '纯客观五派古典全量排盘事实（零打分），含即时大六壬/六爻/奇门与逐日流日飞星。',
      },
      bazi, ziwei,
      daliuren_instant: daliuren,
      liuyao_instant: liuyao,
      qimen_instant: qimen,
      dailyCalendar,
    };
  }

  const outPath = flags.get('out');
  const jsonText = JSON.stringify(output, null, 2);
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, jsonText, 'utf8');
    console.log(`✓ 已生成五派无损盘 [${output.meta.mode}]：${outPath}（覆盖 ${scanDays} 天）`);
  } else {
    console.log(jsonText);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
