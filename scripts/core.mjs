/**
 * core.mjs · 五派排盘与逐日聚合核心库（供 wupai.mjs / baseline / backtest 进程内复用）
 * 本文件由 v2 wupai.mjs 原样拆分而来，逻辑未改；仅 longitude 由全局变量改为参数。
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

function parseDateTime(str) {
  const m = String(str).trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):?(\d{0,2}))?/);
  if (!m) throw new Error(`无效时间格式: ${str}`);
  return { year: +m[1], month: +m[2], day: +m[3], hour: m[4] != null ? +m[4] : 12, minute: m[5] ? +m[5] : 0 };
}

const timeIndex = (h) => Math.floor(((h + 1) % 24) / 2);
const SHICHEN_NAMES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const pad2 = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.year}-${pad2(d.month)}-${pad2(d.day)}`;
const fmtDateTime = (d) => `${fmtDate(d)} ${pad2(d.hour)}:${pad2(d.minute || 0)}`;
const fmtIso = (d) => `${fmtDate(d)}T${pad2(d.hour)}:${pad2(d.minute)}:00+08:00`;

/** 真太阳时换算（平太阳时经度差 + 均时差 Equation of Time，基准东八区 120°E） */
function toTrueSolarTime(dt, longitude) {
  if (longitude == null || Number.isNaN(Number(longitude))) return { ...dt, offsetMinutes: 0, adjusted: false };
  const lon = Number(longitude);
  const base = new Date(Date.UTC(dt.year, dt.month - 1, dt.day, dt.hour, dt.minute || 0, 0));
  const jan1 = new Date(Date.UTC(dt.year, 0, 1));
  const doy = Math.floor((base - jan1) / 86400000) + 1;
  const B = (2 * Math.PI * (doy - 81)) / 365;
  const eotMin = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const lonMin = (lon - 120) * 4;
  const totalMin = Math.round(lonMin + eotMin);
  const adj = new Date(base.getTime() + totalMin * 60000);
  return {
    year: adj.getUTCFullYear(), month: adj.getUTCMonth() + 1, day: adj.getUTCDate(),
    hour: adj.getUTCHours(), minute: adj.getUTCMinutes(),
    offsetMinutes: totalMin, lonMinutes: +lonMin.toFixed(1), eotMinutes: +eotMin.toFixed(1),
    adjusted: true,
  };
}

/** 出生时辰边界敏感度检查（距离最近奇数整点边界的分钟数） */
function checkTimeBoundary(dt, longitude) {
  const eff = toTrueSolarTime(dt, longitude);
  const totalMin = eff.hour * 60 + (eff.minute || 0);
  // 奇数整点是换时辰界线：01:00(60), 03:00(180), ..., 23:00(1380)
  const mod120 = (totalMin - 60 + 1440) % 120; // 距前一条奇数边界的分钟数 [0, 119]
  const distPrev = mod120;
  const distNext = 120 - mod120;
  const nearestDist = Math.min(distPrev, distNext);
  const curIdx = timeIndex(eff.hour);
  const altIdx = distPrev <= distNext ? (curIdx + 11) % 12 : (curIdx + 1) % 12;
  const threshold = longitude == null ? 45 : 20;
  const nearBoundary = nearestDist <= threshold;
  return {
    inputTime: fmtDateTime(dt),
    effectiveTime: fmtDateTime(eff),
    trueSolarOffsetMinutes: eff.offsetMinutes,
    shichen: `${SHICHEN_NAMES[curIdx]}时`,
    nearestBoundaryMinutes: nearestDist,
    adjacentShichen: `${SHICHEN_NAMES[altIdx]}时`,
    nearBoundary,
    warning: nearBoundary
      ? `出生时间距换时辰边界仅 ${nearestDist} 分钟（${longitude == null ? '且未提供出生地经度，真太阳时偏移可能跨入' : '若记录误差超过此值可能跨入'}${SHICHEN_NAMES[altIdx]}时）。高准确率要求下，请先用 scripts/calibrate.mjs --mode hour-check 对拍前事定盘！`
      : null,
  };
}

// ---- 基础干支关系表（纯客观结构） ----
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

function analyzeTargetAgainstNatal(pillars, targetLabel, targetGz) {
  const tg = targetGz[0], tz = targetGz[1];
  const labels = ['年', '月', '日', '时'];
  const rels = [];
  const pillarsHit = new Set();
  const hitsByPillar = { 年: [], 月: [], 日: [], 时: [] };

  pillars.forEach((p, idx) => {
    const lb = labels[idx];
    const pg = p[0], pz = p[1];
    const add = (kind, desc) => {
      rels.push(desc);
      pillarsHit.add(lb);
      hitsByPillar[lb].push(kind);
    };
    if (WU_HE[pg] === tg) add('天干合', `${targetLabel}(${targetGz})天干五合${lb}干(${pg})`);
    if (GAN_CHONG[pg] === tg) add('天干冲', `${targetLabel}(${targetGz})天干相冲${lb}干(${pg})`);
    if (LIU_HE[pz] === tz) add('六合', `${targetLabel}(${targetGz})六合${lb}支(${pz})`);
    if (LIU_CHONG[pz] === tz) add('六冲', `${targetLabel}(${targetGz})六冲${lb}支(${pz})`);
    if (LIU_HAI[pz] === tz) add('六害', `${targetLabel}(${targetGz})六害${lb}支(${pz})`);
    if (LIU_PO[pz] === tz) add('相破', `${targetLabel}(${targetGz})相破${lb}支(${pz})`);
    if (SAN_XING[pz]?.includes(tz)) add('相刑', `${targetLabel}(${targetGz})相刑${lb}支(${pz})`);
    if (p === targetGz) add('伏吟', `${targetLabel}(${targetGz})伏吟${lb}柱`);
  });

  const formations = [];
  const allZhi = [...new Set([...pillars.map(p => p[1]), tz])];
  for (const [wx, arr] of Object.entries(SAN_HE)) {
    if (arr.includes(tz)) {
      const hits = arr.filter(z => allZhi.includes(z));
      if (hits.length === 3) {
        const msg = `${targetLabel}(${tz})凑齐${wx}三合局(${hits.join('')})`;
        rels.push(msg);
        formations.push(msg);
      }
    }
  }
  if (allZhi.includes('寅') && allZhi.includes('巳') && allZhi.includes('申') && ['寅', '巳', '申'].includes(tz)) {
    const msg = `${targetLabel}(${tz})凑齐寅巳申三刑`;
    rels.push(msg);
    formations.push(msg);
  }
  if (allZhi.includes('丑') && allZhi.includes('戌') && allZhi.includes('未') && ['丑', '戌', '未'].includes(tz)) {
    const msg = `${targetLabel}(${tz})凑齐丑戌未三刑`;
    rels.push(msg);
    formations.push(msg);
  }

  return { rels, pillarsHit: [...pillarsHit], hitsByPillar, formations };
}

// ---- 1. 八字 + 盲派做功拓扑 ----
function buildBazi(b, g, refDt, longitude) {
  const eb = toTrueSolarTime(b, longitude);
  const r = mingyu.baziCalculator.calculateBazi({
    year: eb.year, month: eb.month, day: eb.day, timeIndex: timeIndex(eb.hour), gender: g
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

  // 盲派做功拓扑（体用党派 + 内部做功连线）
  const tiSet = new Set(['比肩', '劫财', '正印', '偏印', '食神', '伤官', '日主']);
  const labels = ['年', '月', '日', '时'];
  const pillarNodes = pillars.map((gz, i) => {
    const pos = i < 2 ? '宾位(外)' : '主位(我)';
    const tgGan = i === 2 ? '日主' : getTenGod(gz[0], dm);
    const tgZhi = getTenGodForBranch(gz[1], dm);
    return {
      pillar: labels[i],
      ganZhi: gz,
      weiZhi: pos,
      ganTenGod: tgGan,
      ganParty: tiSet.has(tgGan) ? '体党' : '用党(财官)',
      zhiTenGod: tgZhi,
      zhiParty: tiSet.has(tgZhi) ? '体党' : '用党(财官)',
      isLu: gz[1] === LU_GAN[dm],
      isRen: gz[1] === REN_GAN[dm],
      isMuKu: ['辰', '戌', '丑', '未'].includes(gz[1]),
    };
  });

  const gongChains = [];
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const A = pillarNodes[i], B = pillarNodes[j];
      const ag = A.ganZhi[0], az = A.ganZhi[1], bg = B.ganZhi[0], bz = B.ganZhi[1];
      const tag = `${A.pillar}${A.ganZhi}(${A.weiZhi}) ↔ ${B.pillar}${B.ganZhi}(${B.weiZhi})`;
      if (WU_HE[ag] === bg) gongChains.push(`天干五合：${tag} [${A.ganTenGod}合${B.ganTenGod}]`);
      if (GAN_CHONG[ag] === bg) gongChains.push(`天干相冲：${tag} [${A.ganTenGod}冲${B.ganTenGod}]`);
      if (LIU_HE[az] === bz) gongChains.push(`地支六合：${tag} [${A.zhiTenGod}合${B.zhiTenGod}]`);
      if (LIU_CHONG[az] === bz) gongChains.push(`地支六冲：${tag} [${A.zhiTenGod}冲${B.zhiTenGod}]`);
      if (LIU_HAI[az] === bz) gongChains.push(`地支穿害：${tag} [${A.zhiTenGod}穿${B.zhiTenGod}]`);
      if (LIU_PO[az] === bz) gongChains.push(`地支相破：${tag} [${A.zhiTenGod}破${B.zhiTenGod}]`);
      if (SAN_XING[az]?.includes(bz)) gongChains.push(`地支相刑：${tag} [${A.zhiTenGod}刑${B.zhiTenGod}]`);
    }
  }

  const mangpaiTopology = {
    pillarNodes,
    gongChains,
    dayMasterLu: LU_GAN[dm],
    dayMasterRen: REN_GAN[dm],
    natalTaoHua_byYear: TAO_HUA[pillars[0][1]],
    natalTaoHua_byDay: TAO_HUA[pillars[2][1]],
    natalYiMa_byYear: YI_MA[pillars[0][1]],
    natalYiMa_byDay: YI_MA[pillars[2][1]],
    muKuPositions: pillarNodes.filter(n => n.isMuKu).map(n => `${n.pillar}(${n.ganZhi}·${n.zhiTenGod})`),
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
    mangpaiTopology,
    dayun,
    currentDayun,
    refMomentGanZhi: {
      year: { gz: refYearGz, tenGod: getTenGod(refYearGz[0], dm), tenGodZhi: getTenGodForBranch(refYearGz[1], dm), ...analyzeTargetAgainstNatal(pillars, '流年', refYearGz) },
      month: { gz: refMonthGz, tenGod: getTenGod(refMonthGz[0], dm), tenGodZhi: getTenGodForBranch(refMonthGz[1], dm), ...analyzeTargetAgainstNatal(pillars, '流月', refMonthGz) },
      day: { gz: refDayGz, tenGod: getTenGod(refDayGz[0], dm), tenGodZhi: getTenGodForBranch(refDayGz[1], dm), ...analyzeTargetAgainstNatal(pillars, '当日', refDayGz) },
    }
  };
}

// ---- 2. 紫微斗数 + 钦天四化 ----
async function buildZiwei(b, g, refDt, longitude, opts = {}) {
  const eb = toTrueSolarTime(b, longitude);
  const a = iztro.astro.bySolar(`${eb.year}-${eb.month}-${eb.day}`, timeIndex(eb.hour), g === 'female' ? '女' : '男', true, 'zh-CN');

  const yearStem = a.chineseDate.trim()[0];
  const flightsByPalace = new Map();
  if (opts.fast !== false && !opts.legacyTaibuFlights) {
    // v3 默认路径：用同一张 iztro 命盘的宫干直接计算飞化。
    // 修复 v2 两个 bug：① taibu 把交友宫叫“交友”、iztro 叫“仆役”，导致该宫飞化全部丢失；
    // ② 23:00-23:59 出生者 taibu 与 iztro 子时规则不同，飞化取自另一张盘。对拍 30 盘：除这两点外完全一致。
    const starHome = new Map();
    a.palaces.forEach(pp => [...pp.majorStars, ...pp.minorStars].forEach(s => starHome.set(s.name, pp.name)));
    a.palaces.forEach(pp => {
      const stars = iztro.util.getMutagensByHeavenlyStem(pp.heavenlyStem) || [];
      flightsByPalace.set(pp.name, stars.map((s, mi) => ({ mutagen: MUTAGEN_NAMES[mi], starName: s, targetPalace: starHome.get(s) })).filter(f => f.targetPalace));
    });
  } else {
  const flyingRes = await taibu.calculateZiweiFlyingStar({
    gender: g, birthYear: b.year, birthMonth: b.month, birthDay: b.day,
    birthHour: b.hour, birthMinute: b.minute || 0, calendarType: 'solar',
    ...(longitude != null ? { longitude } : {}),
    queries: a.palaces.map(p => ({ type: 'mutagedPlaces', palace: p.name })),
  });
  (flyingRes.results || []).forEach(res => {
    flightsByPalace.set(res.queryTarget.palace, res.actualFlights || []);
  });
  }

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

// ---- 3. 大六壬（七位立体聚合视图 + 神煞按地支分组） ----
function buildDaliuren(b, g, dt, q) {
  const r = taibu.calculateDaliuren({
    date: fmtDate(dt), hour: dt.hour, minute: dt.minute || 0,
    question: q, birthYear: b.year, gender: g,
  });

  const shenShaByBranch = {};
  for (const s of (r.shenSha || [])) {
    const val = String(s.value || '');
    const zhi = val.length === 2 ? val[1] : val; // e.g. 天赦 甲子 -> 子
    if (!zhi) continue;
    if (!shenShaByBranch[zhi]) shenShaByBranch[zhi] = [];
    shenShaByBranch[zhi].push(s.name);
  }

  const kongSet = new Set(r.dateInfo?.kongWang || []);
  const infoByTianZhi = new Map();
  const infoByDiZhi = new Map();
  (r.gongInfos || []).forEach(gi => {
    infoByTianZhi.set(gi.tianZhi, gi);
    infoByDiZhi.set(gi.diZhi, gi);
  });

  const makePos = (role, targetZhi, byDiZhi = false, extra = {}) => {
    if (!targetZhi) return null;
    const gi = byDiZhi ? infoByDiZhi.get(targetZhi) : infoByTianZhi.get(targetZhi);
    const tianZhi = gi ? gi.tianZhi : targetZhi;
    const diZhi = gi ? gi.diZhi : '';
    return {
      role,
      ...extra,
      diZhiGround: diZhi,
      tianZhi,
      tianJiang: gi?.tianJiang || extra.tianJiang || '',
      dunGan: gi?.dunGan || extra.dunGan || '',
      wuXing: gi?.wuXing || '',
      wangShuai: gi?.wangShuai || '',
      changSheng: gi?.changSheng || '',
      jianChu: gi?.jianChu || '',
      isKongWang: kongSet.has(tianZhi),
      shenShaOnTianZhi: shenShaByBranch[tianZhi] || [],
      shenShaOnDiZhi: diZhi ? (shenShaByBranch[diZhi] || []) : [],
    };
  };

  const ganUpper = r.siKe?.yiKe?.[0]?.[0] || '';
  const zhiUpper = r.siKe?.sanKe?.[0]?.[0] || '';
  const sevenPositions = [
    makePos(`干上(${r.dateInfo?.ganZhi?.day?.[0] || ''}寄宫上神·代表问事人)`, ganUpper, false),
    makePos(`支上(${r.dateInfo?.ganZhi?.day?.[1] || ''}上神·代表对方/事体)`, zhiUpper, false),
    makePos(`初传(${r.sanChuan?.chu?.[2] || ''})`, r.sanChuan?.chu?.[0], false, { tianJiang: r.sanChuan?.chu?.[1], dunGan: r.sanChuan?.chu?.[3] }),
    makePos(`中传(${r.sanChuan?.zhong?.[2] || ''})`, r.sanChuan?.zhong?.[0], false, { tianJiang: r.sanChuan?.zhong?.[1], dunGan: r.sanChuan?.zhong?.[3] }),
    makePos(`末传(${r.sanChuan?.mo?.[2] || ''})`, r.sanChuan?.mo?.[0], false, { tianJiang: r.sanChuan?.mo?.[1], dunGan: r.sanChuan?.mo?.[3] }),
    r.benMing ? makePos(`本命(${r.benMing})地盘上神`, r.benMing[1], true) : null,
    r.xingNian ? makePos(`行年(${r.xingNian})地盘上神`, r.xingNian[1], true) : null,
  ].filter(Boolean);

  return {
    dateInfo: r.dateInfo, keName: r.keName, keTi: r.keTi,
    siKe: r.siKe, sanChuan: r.sanChuan,
    benMing: r.benMing, xingNian: r.xingNian,
    sevenPositions,
    shenShaByBranch,
    gongInfos: r.gongInfos,
  };
}

// ---- 4. 六爻（含互卦/错卦/综卦/卦身 + 重点异常爻聚合） ----
async function buildLiuyao(dt, q, note) {
  const r = await taibu.calculateLiuyao({
    question: q, method: 'time',
    yongShenTargets: ['官鬼', '妻财', '子孙', '父母', '兄弟'],
    date: fmtIso(dt),
  });
  const fullYaos = (r.fullYaos || []).map(y => ({
    position: y.position, liuQin: y.liuQin, naJia: y.naJia, element: y.wuXing,
    changing: y.isChanging, movementLabel: y.movementLabel,
    isShiYao: y.isShiYao, isYingYao: y.isYingYao,
    liuShen: y.liuShen, kongWangState: y.kongWangState, strength: y.strength?.wangShuai,
    changedYao: y.changedYao ? { liuQin: y.changedYao.liuQin, naJia: y.changedYao.naJia, element: y.changedYao.wuXing, relation: y.changedYao.relation } : null,
    yaoCi: y.yaoCi,
  }));

  const focusYaos = fullYaos.filter(y =>
    y.changing || y.movementLabel !== '静' || y.isShiYao || y.isYingYao || y.kongWangState !== 'not_kong'
  ).map(y => {
    const tags = [];
    if (y.isShiYao) tags.push('世爻');
    if (y.isYingYao) tags.push('应爻');
    if (y.movementLabel !== '静') tags.push(y.movementLabel);
    if (y.kongWangState !== 'not_kong') tags.push(y.kongWangState);
    if (y.changedYao) tags.push(`变${y.changedYao.liuQin}${y.changedYao.naJia}(${y.changedYao.relation})`);
    return {
      position: y.position,
      summary: `${y.liuShen} · ${y.liuQin}${y.naJia}(${y.element}/${y.strength})`,
      tags,
      yaoCi: y.yaoCi,
    };
  });

  return {
    note,
    hexagramName: r.hexagramName, hexagramGong: r.hexagramGong, hexagramElement: r.hexagramElement,
    changedHexagramName: r.changedHexagramName, changedHexagramGong: r.changedHexagramGong,
    guaCi: r.guaCi, xiangCi: r.xiangCi, changedGuaCi: r.changedGuaCi,
    nuclearHexagram: r.nuclearHexagram || null,
    oppositeHexagram: r.oppositeHexagram || null,
    reversedHexagram: r.reversedHexagram || null,
    guaShen: r.guaShen || null,
    ganZhiTime: r.ganZhiTime, kongWang: r.kongWang,
    liuChongGuaInfo: r.liuChongGuaInfo, liuHeGuaInfo: r.liuHeGuaInfo,
    chongHeTransition: r.chongHeTransition || null,
    guaFanFuYin: r.guaFanFuYin || null,
    sanHeAnalysis: r.sanHeAnalysis || null,
    fuShen: r.fuShen,
    focusYaos,
    fullYaos,
    yongShen: r.yongShen,
    warnings: r.warnings,
    timeRecommendations: r.timeRecommendations,
  };
}

// ---- 5. 奇门遁甲（含重点异常宫位聚合） ----
async function buildQimen(dt, note) {
  const r = await taibu.calculateQimen({ year: dt.year, month: dt.month, day: dt.day, hour: dt.hour, minute: dt.minute || 0 });
  const dayStem = r.siZhu?.day?.[0] || '';
  const hourStem = r.siZhu?.hour?.[0] || '';
  const palaces = r.palaces.map(p => ({
    palaceIndex: p.palaceIndex, palaceName: p.palaceName, direction: p.direction,
    earthStem: p.earthStem, heavenStem: p.heavenStem, star: p.star, gate: p.gate, deity: p.deity,
    formations: p.formations, isKongWang: p.isKongWang, elementState: p.elementState, isRuMu: !!p.isRuMu, isYiMa: !!p.isYiMa
  }));

  const focusPalaces = palaces.filter(p =>
    p.palaceIndex !== 5 && (
      p.isKongWang || p.isRuMu || p.isYiMa || p.formations.length > 0 ||
      p.deity === '六合' || p.deity === '值符' || p.gate === '生门' || p.gate === '开门' ||
      p.heavenStem === dayStem || p.heavenStem === hourStem || p.heavenStem === '戊'
    )
  ).map(p => {
    const roles = [];
    if (p.deity === '值符') roles.push('值符');
    if (p.gate === r.zhiShi?.gate) roles.push('值使');
    if (p.heavenStem === dayStem) roles.push(`日干(${dayStem})`);
    if (p.heavenStem === hourStem) roles.push(`时干(${hourStem})`);
    if (p.heavenStem === '戊') roles.push('天盘戊(财)');
    if (p.deity === '六合') roles.push('六合(情/合)');
    if (p.gate === '生门') roles.push('生门(财/生)');
    if (p.gate === '开门') roles.push('开门(局/业)');
    if (p.isKongWang) roles.push('空亡');
    if (p.isRuMu) roles.push('入墓');
    if (p.isYiMa) roles.push('驿马');
    return {
      palace: `${p.palaceName}${p.palaceIndex}(${p.direction})`,
      combo: `${p.deity} + ${p.star} + ${p.gate} + 天${p.heavenStem}/地${p.earthStem}`,
      elementState: p.elementState,
      roles,
      formations: p.formations,
    };
  });

  return {
    note, siZhu: r.siZhu, dunType: r.dunType, juNumber: r.juNumber, yuan: r.yuan,
    xunShou: r.xunShou, zhiFu: r.zhiFu, zhiShi: r.zhiShi, kongWang: r.kongWang, yiMa: r.yiMa,
    globalFormations: r.globalFormations,
    focusPalaces,
    palaces,
  };
}

// ---- 6. 跨层通用“高密度聚合透视扫描器”（零打分，只客观聚合好/坏/反转/多触发） ----
function classifyCollisionCombo(muts) {
  const hasLu = muts.includes('禄');
  const hasQuan = muts.includes('权');
  const hasKe = muts.includes('科');
  const hasJi = muts.includes('忌');
  if (hasJi && (hasLu || hasQuan || hasKe)) {
    const parts = [];
    if (hasLu) parts.push('禄');
    if (hasQuan) parts.push('权');
    if (hasKe) parts.push('科');
    return `吉凶交战(${parts.join('')}+忌·高落差/反转/得失并见)`;
  }
  if (muts.filter(m => m === '忌').length >= 2) return '重忌叠压(高压/卡点/执念集中)';
  if (!hasJi && muts.length >= 2) return `吉象叠照(${muts.join('+')})`;
  return muts.join('+');
}

function buildDailyCalendarAndConvergence(startDt, numDays, baziObj, astrolabe, ziweiObj, daliurenObj) {
  const dm = baziObj.dayMaster.gan;
  const pillars = baziObj.pillars;
  const moZhi = daliurenObj?.sanChuan?.mo?.[0]?.slice(-1) || '';
  const chuZhi = daliurenObj?.sanChuan?.chu?.[0]?.slice(-1) || '';

  // 生年四化查表（星名 -> 生年四化）
  const natalStarMutagens = new Map();
  const natalStarPalace = new Map();
  const liXinByPalace = new Map();
  ziweiObj.palaces.forEach(p => {
    if (p.liXinSelfMutagens?.length) liXinByPalace.set(p.name, p.liXinSelfMutagens);
  });
  astrolabe.palaces.forEach(p => {
    [...p.majorStars, ...p.minorStars].forEach(s => {
      natalStarPalace.set(s.name, { palaceName: p.name, branch: p.earthlyBranch });
      if (s.mutagen) natalStarMutagens.set(s.name, s.mutagen);
    });
  });

  const list = [];
  const timeline = [];
  let prevBaziMonth = null;
  let prevZiweiMonth = null;
  let prevDayun = null;

  const baseDate = new Date(startDt.year, startDt.month - 1, startDt.day);
  for (let i = 0; i < numDays; i++) {
    const dt = new Date(baseDate.getTime() + i * 86400000);
    const y = dt.getFullYear(), m = dt.getMonth() + 1, d = dt.getDate();
    const dateStr = `${y}-${pad2(m)}-${pad2(d)}`;
    const solar = Solar.fromYmdHms(y, m, d, 12, 0, 0);
    const lunar = solar.getLunar();
    const ec = lunar.getEightChar();
    const yearGz = ec.getYear();
    const monthGz = ec.getMonth();
    const dayGz = ec.getDay();

    const h = astrolabe.horoscope(dateStr, 6);
    const dailyMingNatal = astrolabe.palaces[h.daily.index];
    const monthlyMingNatal = astrolabe.palaces[h.monthly.index];
    const yearlyMingNatal = astrolabe.palaces[h.yearly.index];
    const decadalMingNatal = astrolabe.palaces[h.decadal.index];

    const fmtMut = (sc) => sc.mutagen.map((star, mi) => {
      const loc = natalStarPalace.get(star);
      const roleIdx = loc ? astrolabe.palaces.findIndex(pp => pp.name === loc.palaceName) : -1;
      const scopeRole = roleIdx >= 0 ? sc.palaceNames[roleIdx] : '?';
      return `${MUTAGEN_NAMES[mi]}:${star}->本命${loc?.palaceName || '?'}(${loc?.branch || '?'})/${sc.name}${scopeRole}`;
    });

    // ---- 紫微五盘（生年 × 大限 × 流年 × 流月 × 流日）全量聚合 ----
    const starEvents = new Map(); // star -> [{ layer, mut, targetPalace, scopeRole }]
    const palaceSignals = new Map(); // palaceName -> [signalText]
    const pushPalaceSig = (pName, sig) => {
      if (!pName) return;
      if (!palaceSignals.has(pName)) palaceSignals.set(pName, []);
      palaceSignals.get(pName).push(sig);
    };

    // 生年
    for (const [star, mut] of natalStarMutagens.entries()) {
      const loc = natalStarPalace.get(star);
      if (!starEvents.has(star)) starEvents.set(star, []);
      starEvents.get(star).push({ layer: '生年', mut, targetPalace: loc.palaceName, scopeRole: `本命${loc.palaceName}` });
      pushPalaceSig(loc.palaceName, `生年${star}化${mut}`);
    }
    // 离心自化
    for (const [pName, arr] of liXinByPalace.entries()) {
      arr.forEach(t => pushPalaceSig(pName, t));
    }
    // 大限/流年/流月/流日四化
    const scopes = [
      { label: '大限', sc: h.decadal },
      { label: '流年', sc: h.yearly },
      { label: '流月', sc: h.monthly },
      { label: '流日', sc: h.daily },
    ];
    scopes.forEach(({ label, sc }) => {
      sc.mutagen.forEach((star, mi) => {
        const mut = MUTAGEN_NAMES[mi];
        const loc = natalStarPalace.get(star);
        if (!loc) return;
        const roleIdx = astrolabe.palaces.findIndex(pp => pp.name === loc.palaceName);
        const scopeRole = roleIdx >= 0 ? sc.palaceNames[roleIdx] : '?';
        if (!starEvents.has(star)) starEvents.set(star, []);
        starEvents.get(star).push({ layer: label, mut, targetPalace: loc.palaceName, scopeRole: `${label}${scopeRole}` });
        pushPalaceSig(loc.palaceName, `${label}${star}化${mut}(${label}${scopeRole})`);
      });
    });

    // 流日星曜
    const dailyStars = [];
    (h.daily.stars || []).forEach((arr, pi) => {
      if (arr && arr.length) {
        const pn = astrolabe.palaces[pi].name;
        const rn = h.daily.palaceNames[pi];
        arr.forEach(s => {
          if (['日禄', '日马', '日鸾', '日喜', '日羊', '日陀'].includes(s.name)) {
            dailyStars.push(`${s.name}@本命${pn}(日${rn})`);
            pushPalaceSig(pn, `${s.name}(日${rn})`);
          }
        });
      }
    });

    // 重要宫位重叠身份
    if (decadalMingNatal) pushPalaceSig(decadalMingNatal.name, `大限命宫(${h.decadal.heavenlyStem}${h.decadal.earthlyBranch})`);
    if (yearlyMingNatal) pushPalaceSig(yearlyMingNatal.name, `流年命宫(${h.yearly.heavenlyStem}${h.yearly.earthlyBranch})`);
    if (monthlyMingNatal) pushPalaceSig(monthlyMingNatal.name, `流月命宫(${h.monthly.heavenlyStem}${h.monthly.earthlyBranch})`);
    if (dailyMingNatal) pushPalaceSig(dailyMingNatal.name, `流日命宫(${h.daily.heavenlyStem}${h.daily.earthlyBranch})`);
    const laiYinName = ziweiObj.laiYinPalace?.split('(')[0];
    if (laiYinName) pushPalaceSig(laiYinName, '本命来因宫');

    // 1) 同星跨层叠化（只要涉及流月或流日且层数>=2，或总层数>=3）
    const ziweiStarCollisions = [];
    for (const [star, evs] of starEvents.entries()) {
      const hasRecent = evs.some(e => e.layer === '流日' || e.layer === '流月');
      if (evs.length >= 2 && hasRecent) {
        const muts = evs.map(e => e.mut);
        const target = evs[0].targetPalace;
        const roles = [...new Set(evs.map(e => e.scopeRole))].join(' / ');
        const desc = `${star}[${classifyCollisionCombo(muts)}] @本命${target} (${evs.map(e => e.layer + e.mut).join('+')}) [${roles}]`;
        ziweiStarCollisions.push(desc);
      }
    }

    // 2) 单宫多象扎堆（>=3条信号且包含流月/流日动态信号）
    const ziweiPalaceClusters = [];
    for (const [pName, sigs] of palaceSignals.entries()) {
      const hasDailyOrMonthly = sigs.some(s => s.startsWith('流日') || s.startsWith('流月') || s.startsWith('日'));
      if (sigs.length >= 3 && hasDailyOrMonthly) {
        ziweiPalaceClusters.push(`本命${pName}(${sigs.length}象聚): ${sigs.join(' + ')}`);
      }
    }

    // 3) 跨层命宫重叠
    const ziweiRoleOverlaps = [];
    if (monthlyMingNatal.name === laiYinName) ziweiRoleOverlaps.push(`流月命踏入来因宫(${laiYinName})`);
    if (dailyMingNatal.name === laiYinName) ziweiRoleOverlaps.push(`流日命踏入来因宫(${laiYinName})`);
    if (decadalMingNatal && monthlyMingNatal.name === decadalMingNatal.name) ziweiRoleOverlaps.push(`流月命叠大限命(${decadalMingNatal.name})`);
    if (dailyMingNatal.name === monthlyMingNatal.name) ziweiRoleOverlaps.push(`流日命叠流月命(${monthlyMingNatal.name})`);
    if (dailyMingNatal.name === yearlyMingNatal.name) ziweiRoleOverlaps.push(`流日命叠流年命(${yearlyMingNatal.name})`);

    // ---- 八字多柱并发、大运引动与流年月集火 ----
    const baziDayCheck = analyzeTargetAgainstNatal(pillars, '流日', dayGz);
    const baziMultiTriggers = [];
    if (baziDayCheck.pillarsHit.length >= 2) {
      baziMultiTriggers.push(`一柱多触(同时牵动${baziDayCheck.pillarsHit.length}柱:${baziDayCheck.pillarsHit.join('+')})`);
    }
    baziDayCheck.formations.forEach(f => baziMultiTriggers.push(f));
    const dayunGz = baziObj.currentDayun?.ganZhi;
    const dayunHits = [];
    if (dayunGz) {
      if (WU_HE[dayunGz[0]] === dayGz[0]) dayunHits.push('天干合');
      if (GAN_CHONG[dayunGz[0]] === dayGz[0]) dayunHits.push('天干冲');
      if (LIU_HE[dayunGz[1]] === dayGz[1]) dayunHits.push('六合');
      if (LIU_CHONG[dayunGz[1]] === dayGz[1]) dayunHits.push('六冲');
      if (LIU_HAI[dayunGz[1]] === dayGz[1]) dayunHits.push('六害');
      if (SAN_XING[dayunGz[1]]?.includes(dayGz[1])) dayunHits.push('相刑');
      if (dayunGz === dayGz) dayunHits.push('伏吟');
      if (dayunHits.length) baziMultiTriggers.push(`引动大运(${dayunGz}:${dayunHits.join('+')})`);
    }
    // 检查流年/流月/流日地支同字或同冲原局某柱
    const yz = yearGz[1], mz = monthGz[1], dz = dayGz[1];
    if (yz === mz && mz === dz) baziMultiTriggers.push(`年月日三支伏吟(${dz})`);
    else if (mz === dz) baziMultiTriggers.push(`月日同支叠加(${dz})`);
    else if (yz === dz) baziMultiTriggers.push(`年日同支叠加(${dz})`);

    // ---- v3：结构化信号（供个人基线/回测使用；只计数不打分） ----
    // palace = 本命宫名；role = 该层宫职（如“流日兄弟”）；pol = 象的方向（+ 禄权科/合，- 忌/冲刑害破，0 中性结构）
    const daySignals = [];
    const POL = { 禄: '+', 权: '+', 科: '+', 忌: '-' };
    for (const [star, evs] of starEvents.entries()) {
      evs.forEach(e => daySignals.push({ src: 'ziwei', layer: e.layer, kind: e.mut, pol: POL[e.mut] || '0', star, palace: e.targetPalace, role: e.scopeRole }));
    }
    for (const [pName, arr] of liXinByPalace.entries()) {
      arr.forEach(t => {
        const mut = (t.match(/自化(.)/) || [])[1] || '';
        daySignals.push({ src: 'ziwei', layer: '离心自化', kind: mut, pol: POL[mut] || '0', star: (t.match(/\((.+)\)/) || [])[1] || '', palace: pName, role: `本命${pName}` });
      });
    }
    const DSTAR_POL = { 日禄: '+', 日喜: '+', 日鸾: '+', 日羊: '-', 日陀: '-', 日马: '0' };
    (h.daily.stars || []).forEach((arr, pi) => {
      (arr || []).forEach(s => {
        if (DSTAR_POL[s.name]) daySignals.push({ src: 'ziwei', layer: '流日星', kind: s.name, pol: DSTAR_POL[s.name], star: s.name, palace: astrolabe.palaces[pi].name, role: `流日${h.daily.palaceNames[pi]}` });
      });
    });
    [['大限命宫', decadalMingNatal], ['流年命宫', yearlyMingNatal], ['流月命宫', monthlyMingNatal], ['流日命宫', dailyMingNatal]].forEach(([k, p]) => {
      if (p) daySignals.push({ src: 'ziwei', layer: k.slice(0, 2), kind: k, pol: '0', star: '', palace: p.name, role: k });
    });
    const BZ_POL = { 天干合: '+', 六合: '+', 天干冲: '-', 六冲: '-', 六害: '-', 相破: '-', 相刑: '-', 伏吟: '0' };
    const pillarIdxMap = { 年: 0, 月: 1, 日: 2, 时: 3 };
    const dayGanTg = getTenGod(dayGz[0], dm);
    const dayZhiTg = getTenGodForBranch(dayGz[1], dm);
    for (const [pl, kinds] of Object.entries(baziDayCheck.hitsByPillar)) {
      const pGz = pillars[pillarIdxMap[pl]];
      const pGanTg = pl === '日' ? '日主' : getTenGod(pGz[0], dm);
      const pZhiTg = getTenGodForBranch(pGz[1], dm);
      kinds.forEach(k => {
        const isGan = k.startsWith('天干');
        daySignals.push({
          src: 'bazi', layer: '流日', kind: k, pol: BZ_POL[k] || '0', pillar: pl,
          tenGods: isGan ? [pGanTg, dayGanTg] : [pZhiTg, dayZhiTg],
        });
      });
    }
    baziDayCheck.formations.forEach(f => daySignals.push({ src: 'bazi', layer: '流日', kind: f.includes('三合') ? '三合局' : '三刑', pol: f.includes('三合') ? '0' : '-', pillar: '多柱', tenGods: [dayZhiTg] }));
    const dyGanTg = dayunGz ? getTenGod(dayunGz[0], dm) : '';
    const dyZhiTg = dayunGz ? getTenGodForBranch(dayunGz[1], dm) : '';
    dayunHits.forEach(k => {
      const isGan = k.startsWith('天干');
      daySignals.push({
        src: 'bazi', layer: '流日大运', kind: k, pol: BZ_POL[k] || '0', pillar: '大运',
        tenGods: isGan ? [dyGanTg, dayGanTg] : [dyZhiTg, dayZhiTg],
      });
    });

    // v3 动态冲突与高能结构摘要（只计数，不打分；供 personal.mjs 区分“静态背景”与“当日引爆”）
    const dynamicEvents = [];
    for (const [star, evs] of starEvents.entries()) {
      const hasDaily = evs.some(e => e.layer === '流日');
      if (hasDaily && evs.length >= 2) {
        const muts = evs.map(e => e.mut);
        const hasJi = muts.includes('忌');
        const hasGood = muts.some(m => m === '禄' || m === '权' || m === '科');
        const kind = (hasJi && hasGood) ? 'clash' : (muts.filter(m => m === '忌').length >= 2 ? 'heavy-' : 'stack+');
        const palaces = [...new Set([evs[0].targetPalace, ...evs.map(e => e.scopeRole.replace(/^(本命|大限|流年|流月|流日)/, ''))])];
        dynamicEvents.push({ kind, star, palaces, layers: evs.map(e => e.layer) });
      }
    }
    const dayStructure = {
      baziPillarsHitCount: baziDayCheck.pillarsHit.length,
      baziDayunHitCount: dayunHits.length,
      roleOverlapCount: ziweiRoleOverlaps.length,
      dailyClashCount: dynamicEvents.filter(e => e.kind === 'clash').length,
      dailyStackPlusCount: dynamicEvents.filter(e => e.kind === 'stack+').length,
      dailyHeavyMinusCount: dynamicEvents.filter(e => e.kind === 'heavy-').length,
      dynamicEvents,
    };

    // ---- 历法切换与占卜应期 ----
    const calendarAndDivinationHits = [];
    const curBaziMonth = monthGz;
    const curZiweiMonth = `${h.monthly.heavenlyStem}${h.monthly.earthlyBranch}@${monthlyMingNatal.name}`;
    if (prevBaziMonth && prevBaziMonth !== curBaziMonth) {
      calendarAndDivinationHits.push(`节气换八字月(${prevBaziMonth} → ${curBaziMonth})`);
    }
    if (prevZiweiMonth && prevZiweiMonth !== curZiweiMonth) {
      calendarAndDivinationHits.push(`农历初一紫微换月(${prevZiweiMonth} → ${curZiweiMonth})`);
    }
    prevBaziMonth = curBaziMonth;
    prevZiweiMonth = curZiweiMonth;

    const liurenMatches = [];
    if (daliurenObj) {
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
      liurenMatches.forEach(m2 => calendarAndDivinationHits.push(`六壬:${m2}`));
    }

    const convergences = {
      ziweiStarCollisions,
      ziweiPalaceClusters,
      ziweiRoleOverlaps,
      baziMultiTriggers,
      calendarAndDivinationHits,
    };
    const densityCount =
      ziweiStarCollisions.length +
      ziweiPalaceClusters.length +
      ziweiRoleOverlaps.length +
      baziMultiTriggers.length +
      calendarAndDivinationHits.length;

    const clusterTags = [
      ...calendarAndDivinationHits,
      ...ziweiStarCollisions,
      ...ziweiRoleOverlaps,
      ...baziMultiTriggers,
      ...ziweiPalaceClusters,
    ];

    timeline.push({
      date: dateStr,
      lunar: `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`,
      jieQi: lunar.getJieQi() || '',
      bazi: `${monthGz}月 ${dayGz}日(${getTenGod(dayGz[0], dm)}/${getTenGodForBranch(dayGz[1], dm)})`,
      ziweiMonthly: curZiweiMonth,
      ziweiDaily: `${h.daily.heavenlyStem}${h.daily.earthlyBranch}@${dailyMingNatal.name}`,
      densityCount,
      clusterTags,
    });

    list.push({
      date: dateStr,
      lunar: `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`,
      jieQi: lunar.getJieQi() || '',
      baziMonthGz: monthGz,
      baziDayGz: dayGz,
      tenGodStem: getTenGod(dayGz[0], dm),
      tenGodBranch: getTenGodForBranch(dayGz[1], dm),
      baziNatalTriggers: baziDayCheck.rels,
      ziweiMonthly: curZiweiMonth,
      ziweiMonthlyMutagens: fmtMut(h.monthly),
      ziweiDaily: `${h.daily.heavenlyStem}${h.daily.earthlyBranch}@本命${dailyMingNatal.name}(${dailyMingNatal.earthlyBranch})`,
      ziweiDailyMutagens: fmtMut(h.daily),
      ziweiDailyStars: dailyStars,
      ...(daliurenObj ? { daliurenTriggers: liurenMatches } : {}),
      convergences,
      signals: daySignals,
      dayStructure,
    });
  }

  const topConvergenceDays = [...timeline]
    .sort((a2, b2) => b2.densityCount - a2.densityCount)
    .slice(0, Math.min(10, timeline.length));

  return { dailyCalendar: list, convergenceTimeline: timeline, topConvergenceDays };
}

export {
  iztro, taibu, mingyu, Solar, getTenGod, getTenGodForBranch,
  parseDateTime, timeIndex, SHICHEN_NAMES, pad2, fmtDate, fmtDateTime, fmtIso,
  toTrueSolarTime, checkTimeBoundary,
  WU_HE, GAN_CHONG, LIU_HE, LIU_CHONG, LIU_HAI, LIU_PO, SAN_HE, SAN_XING, LU_GAN, REN_GAN, TAO_HUA, YI_MA, MUTAGEN_NAMES,
  analyzeTargetAgainstNatal, buildBazi, buildZiwei, buildDaliuren, buildLiuyao, buildQimen,
  classifyCollisionCombo, buildDailyCalendarAndConvergence,
};
