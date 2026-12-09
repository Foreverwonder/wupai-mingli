/**
 * taiji.mjs · 古典“原局太极病药聚焦引擎”与四派独立拆解器（v4）
 *
 * 设计哲学（直击 AI 读万字 JSON 被噪音淹没的痛点）：
 *   人类高手看盘从不数“今天堆了多少个标签”，而是 3 秒锁死 3 个太极点：
 *     1. 子平《穷通宝鉴》调候病药：月令寒暖燥湿 → 原局最急需的“药”与最怕的“病”；
 *     2. 盲派体用做功太极：按目标领域锁定核心载体（如原局无官杀则自动锁大运官杀+月令提纲），
 *        只看该载体被“合住/制化/冲穿/开库/伏吟”的干净因果链；
 *     3. 钦天四化开关：只看极罕多层叠化、来因宫触发、离心自化引爆与同星交战（±）；
 *     4. 三合紫微开关：只看目标宫及其三方四正（本宫/对宫/三合）的禄权科忌与日禄马羊陀鸾喜。
 *
 * 既可单独输出半页纸《原局太极简报》供 AI 聚焦，也可供 benchmark.mjs 做四派独立淘汰赛。
 */
import {
  getTenGod, getTenGodForBranch,
  WU_HE, GAN_CHONG, LIU_HE, LIU_CHONG, LIU_HAI, SAN_XING, LU_GAN, REN_GAN, MUTAGEN_NAMES,
} from './core.mjs';

const STEM_ELEM = { 甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土', 己: '土', 庚: '金', 辛: '金', 壬: '水', 癸: '水' };
const BRANCH_ELEM = { 亥: '水', 子: '水', 寅: '木', 卯: '木', 巳: '火', 午: '火', 申: '金', 酉: '金', 辰: '土', 戌: '土', 丑: '土', 未: '土' };

// 1. 子平《穷通宝鉴》四季调候急药与忌病表
function diagnoseTiaohou(baziObj) {
  const dm = baziObj.dayMaster.gan;
  const dmElem = STEM_ELEM[dm];
  const mz = baziObj.pillars[1][1];
  const allStems = baziObj.pillars.map(p => p[0]);
  const allBranches = baziObj.pillars.map(p => p[1]);
  const allElems = [...allStems.map(s => STEM_ELEM[s]), ...allBranches.map(z => BRANCH_ELEM[z])];

  let season = '春';
  if (['巳', '午', '未'].includes(mz)) season = '夏';
  else if (['申', '酉', '戌'].includes(mz)) season = '秋';
  else if (['亥', '子', '丑'].includes(mz)) season = '冬';

  // 经典调候总纲：冬寒急需火暖（次土制水）、夏燥急需水润（次湿土金）、春木渐暖看水火平衡、秋金肃杀看火炼水淘
  let climate = '';
  let medicineElems = [];
  let poisonElems = [];
  if (season === '冬') {
    climate = '冬月寒湿（急需暖局调候）';
    medicineElems = dmElem === '水' ? ['火', '土'] : ['火', '土'];
    poisonElems = ['水', '金'];
  } else if (season === '夏') {
    climate = '夏月炎燥（急需润局调候）';
    medicineElems = dmElem === '火' ? ['水', '金'] : ['水', '金'];
    poisonElems = ['火', '木'];
  } else if (season === '春') {
    climate = '春月木旺（初春微寒喜火、仲暮春喜金火舒配）';
    medicineElems = mz === '寅' ? ['火', '水'] : (dmElem === '木' ? ['火', '金'] : ['火', '水']);
    poisonElems = dmElem === '土' ? ['木'] : [];
  } else {
    climate = '秋月金旺（喜火炼金或水洗金）';
    medicineElems = dmElem === '木' ? ['水', '火'] : (dmElem === '金' ? ['火', '水'] : ['火', '水']);
    poisonElems = dmElem === '木' ? ['金'] : [];
  }

  const primaryMed = medicineElems[0];
  const medCount = allElems.filter(e => e === primaryMed).length;
  const lacksPrimaryMedicine = medCount === 0;
  return {
    season, monthBranch: mz, dayMaster: dm, dayMasterElement: dmElem,
    climate, medicineElems, poisonElems, primaryMedicine: primaryMed,
    natalMedicineCount: medCount, lacksPrimaryMedicine,
    summary: `${dm}${dmElem}生${mz}月（${climate}），第一调候药=${medicineElems.join('/')}（原局见${medCount}个${lacksPrimaryMedicine ? '·极缺急待岁运补足' : ''}），忌病=${poisonElems.join('/') || '无极端寒燥'}`,
  };
}

// 2. 盲派体用与四领域太极载体锁定
function lockMangpaiTaiji(baziObj, gender) {
  const dm = baziObj.dayMaster.gan;
  const pillars = baziObj.pillars; // [年, 月, 日, 时]
  const labels = ['年', '月', '日', '时'];
  const dy = baziObj.currentDayun?.ganZhi || '';

  const findByTenGods = (tgSet) => {
    const hits = [];
    pillars.forEach((gz, i) => {
      const gTg = i === 2 ? '日主' : getTenGod(gz[0], dm);
      const zTg = getTenGodForBranch(gz[1], dm);
      if (tgSet.has(gTg)) hits.push({ pos: `${labels[i]}干`, char: gz[0], tenGod: gTg });
      if (tgSet.has(zTg)) hits.push({ pos: `${labels[i]}支`, char: gz[1], tenGod: zTg });
    });
    return hits;
  };

  const natalGuanSha = findByTenGods(new Set(['正官', '七杀']));
  const dayunGuanSha = [];
  if (dy) {
    const dg = getTenGod(dy[0], dm), dz = getTenGodForBranch(dy[1], dm);
    if (['正官', '七杀'].includes(dg)) dayunGuanSha.push({ pos: '大运干', char: dy[0], tenGod: dg });
    if (['正官', '七杀'].includes(dz)) dayunGuanSha.push({ pos: '大运支', char: dy[1], tenGod: dz });
  }
  const careerNoNatalGuan = natalGuanSha.length === 0;
  const careerCarriers = careerNoNatalGuan
    ? [...dayunGuanSha, { pos: '月支(事业提纲)', char: pillars[1][1], tenGod: getTenGodForBranch(pillars[1][1], dm) }]
    : [...natalGuanSha, ...dayunGuanSha];

  const wealthCarriers = findByTenGods(new Set(['正财', '偏财']));
  const muKu = pillars.map((gz, i) => ['辰', '戌', '丑', '未'].includes(gz[1]) ? { pos: `${labels[i]}支`, char: gz[1], tenGod: getTenGodForBranch(gz[1], dm) } : null).filter(Boolean);
  const spouseStars = findByTenGods(gender === 'female' ? new Set(['正官', '七杀']) : new Set(['正财', '偏财']));

  return {
    dayMasterLu: LU_GAN[dm],
    dayMasterRen: REN_GAN[dm],
    dayBranchSpousePalace: pillars[2][1],
    currentDayun: dy || null,
    careerNoNatalGuan,
    careerCarriers,
    wealthCarriers,
    muKu,
    spouseStars,
    summary: careerNoNatalGuan
      ? `原局无官杀，事业全看大运(${dy || '无'})与月令提纲(${pillars[1]})；财库=${muKu.map(x => x.pos + x.char).join('/') || '无'}；日主禄=${LU_GAN[dm]}、刃=${REN_GAN[dm]}`
      : `原局官杀=${natalGuanSha.map(x => x.pos + x.char + '(' + x.tenGod + ')').join('/')}，大运=${dy || '无'}；财库=${muKu.map(x => x.pos + x.char).join('/') || '无'}；日主禄=${LU_GAN[dm]}、刃=${REN_GAN[dm]}`,
  };
}

// 3. 四派独立单日评估（专供 benchmark.mjs 淘汰赛与 AI 聚焦简报；每派只给纯客观命中事件列表与命中数）
const DOMAIN_PALACES = {
  事业: ['官禄', '命宫', '迁移'],
  财务: ['财帛', '田宅'],
  感情: ['夫妻', '子女', '兄弟'],
  健康: ['疾厄', '命宫', '父母'],
};

/**
 * 给定一天（来自 dailyCalendar[i]），分别计算四派对该领域+方向的客观触发：
 * domain ∈ '事业' | '财务' | '感情' | '健康'
 * valence ∈ '+' | '-'
 */
export function evaluateFourSchoolsOnDay(day, baziObj, ziweiObj, astrolabe, taiji, domain, valence) {
  const dm = baziObj.dayMaster.gan;
  const th = taiji.tiaohou;
  const mp = taiji.mangpai;
  const dGz = day.baziDayGz;
  const dg = dGz[0], dz = dGz[1];
  const mGz = day.baziMonthGz;
  const dy = baziObj.currentDayun?.ganZhi || '';
  const dgElem = STEM_ELEM[dg], dzElem = BRANCH_ELEM[dz];
  const dgTg = getTenGod(dg, dm), dzTg = getTenGodForBranch(dz, dm);

  // ---- School 1: 子平调候病药 ----
  const s1Hits = [];
  const medHit = (th.medicineElems.includes(dgElem) ? 1 : 0) + (th.medicineElems.includes(dzElem) ? 1 : 0);
  const poiHit = (th.poisonElems.includes(dgElem) ? 1 : 0) + (th.poisonElems.includes(dzElem) ? 1 : 0);
  if (valence === '+') {
    if (medHit > 0) s1Hits.push(`流日补调候药(${dGz}·${medHit}字)`);
    if (th.lacksPrimaryMedicine && (dgElem === th.primaryMedicine || dzElem === th.primaryMedicine)) s1Hits.push(`急缺第一调候药${th.primaryMedicine}到位`);
  } else {
    if (poiHit > 0) s1Hits.push(`流日加重调候忌病(${dGz}·${poiHit}字)`);
    if (LIU_CHONG[baziObj.pillars[2][1]] === dz) s1Hits.push(`流日冲日支(${dz}${baziObj.pillars[2][1]}冲)`);
    if (LIU_CHONG[mp.dayMasterLu] === dz) s1Hits.push(`流日冲日主禄神(${dz}${mp.dayMasterLu}冲)`);
  }
  const zipingScore = s1Hits.length;

  // ---- School 2: 盲派做功太极（严格按目标领域的太极载体，不看无关宫柱） ----
  const s2Hits = [];
  if (domain === '事业') {
    const hasHeDayMaster = WU_HE[dm] === dg && ['正财', '偏财'].includes(dgTg);
    const hitsCarrierHe = mp.careerCarriers.some(c => (c.pos.endsWith('支') && LIU_HE[c.char] === dz) || (c.pos.endsWith('干') && WU_HE[c.char] === dg));
    const hitsCarrierChong = mp.careerCarriers.some(c => (c.pos.endsWith('支') && (LIU_CHONG[c.char] === dz || LIU_HAI[c.char] === dz)) || (c.pos.endsWith('干') && GAN_CHONG[c.char] === dg));
    const hitsMonthChong = LIU_CHONG[baziObj.pillars[1][1]] === dz || GAN_CHONG[baziObj.pillars[1][0]] === dg;
    const fuyinDy = dy && dGz === dy;
    const shishenHeSha = ['食神', '伤官'].includes(dzTg) && dy && ['七杀', '正官'].includes(getTenGodForBranch(dy[1], dm)) && LIU_HE[dy[1]] === dz;
    const gongShen = GAN_CHONG[dm] === dg && ['七杀', '正官'].includes(dgTg);
    if (valence === '+') {
      if (hasHeDayMaster) s2Hits.push(`财合日主(${dg}${dm}合)`);
      if (shishenHeSha) s2Hits.push(`食伤合大运官杀(${dz}${dy[1]}合)`);
      if (hitsCarrierHe) s2Hits.push(`流日合住事业载体`);
      if (['正官', '七杀', '正财'].includes(dgTg) || ['正官', '七杀'].includes(dzTg)) s2Hits.push(`官杀/正财透坐(${dGz})`);
      if (fuyinDy) s2Hits.push(`伏吟大运(${dy})`);
    } else {
      if (hitsCarrierChong) s2Hits.push(`流日冲穿事业载体`);
      if (hitsMonthChong) s2Hits.push(`流日冲月令提纲(${baziObj.pillars[1]})`);
      if (gongShen) s2Hits.push(`官杀正面冲克日主(${dg}${dm}冲)`);
      if (['伤官'].includes(dgTg) || ['伤官'].includes(dzTg)) s2Hits.push(`伤官透动(易变动/离职)`);
      if (fuyinDy) s2Hits.push(`伏吟大运(${dy})`);
    }
  } else if (domain === '感情') {
    const spz = mp.dayBranchSpousePalace;
    if (valence === '+') {
      if (LIU_HE[spz] === dz) s2Hits.push(`六合夫妻宫(${dz}${spz}合)`);
      if (WU_HE[dm] === dg) s2Hits.push(`天干五合日主(${dg}${dm}合)`);
      if (mp.spouseStars.some(c => c.char === dg || c.char === dz || LIU_HE[c.char] === dz)) s2Hits.push(`引动配偶星`);
    } else {
      if (LIU_CHONG[spz] === dz) s2Hits.push(`六冲夫妻宫(${dz}${spz}冲)`);
      if (LIU_HAI[spz] === dz || SAN_XING[spz]?.includes(dz)) s2Hits.push(`刑穿夫妻宫(${dz}${spz})`);
      if (day.baziNatalTriggers.length >= 3) s2Hits.push(`多柱并发震荡(${day.baziNatalTriggers.length}触)`);
    }
  } else if (domain === '健康') {
    const lu = mp.dayMasterLu, ren = mp.dayMasterRen;
    if (LIU_CHONG[lu] === dz) s2Hits.push(`冲日主禄神(${dz}${lu}冲)`);
    if (LIU_CHONG[ren] === dz || dz === ren) s2Hits.push(`动羊刃(${dz}/${ren})`);
    if (LIU_CHONG[baziObj.pillars[2][1]] === dz) s2Hits.push(`冲日支身体宫(${dz}${baziObj.pillars[2][1]}冲)`);
    if (GAN_CHONG[dm] === dg) s2Hits.push(`天干直冲日主(${dg}${dm}冲)`);
    if (day.convergences.baziMultiTriggers.some(s => s.includes('三刑'))) s2Hits.push(`凑齐三刑`);
  } else {
    // 财务
    const openKu = mp.muKu.some(k => LIU_CHONG[k.char] === dz);
    if (openKu) s2Hits.push(`冲开财库`);
    if (WU_HE[dm] === dg && ['正财', '偏财'].includes(dgTg)) s2Hits.push(`财合日主`);
  }
  const mangpaiScore = s2Hits.length;

  // ---- School 3: 钦天四化飞星自化（极罕叠化 / 来因 / 自化引爆 / 交战） ----
  const s3Hits = [];
  const targetPals = new Set(DOMAIN_PALACES[domain] || ['命宫']);
  const liXinSet = new Set(ziweiObj.palaces.filter(p => p.liXinSelfMutagens.length).map(p => p.name));
  const dailyEvents = day.dayStructure?.dynamicEvents || [];
  for (const ev of dailyEvents) {
    const inDom = ev.palaces.some(p => targetPals.has(p));
    if (!inDom) continue;
    if (valence === '+' && ev.kind === 'stack+' && ev.layers.length >= 3) {
      s3Hits.push(`钦天${ev.layers.length}层吉叠(${ev.star})`);
    } else if (valence === '-' && (ev.kind === 'clash' || ev.kind === 'heavy-')) {
      s3Hits.push(`钦天${ev.kind === 'clash' ? '吉凶交战' : '重忌叠压'}(${ev.star})`);
    }
    if (ev.palaces.some(p => liXinSet.has(p))) s3Hits.push(`引爆离心自化(${ev.star})`);
  }
  if (day.convergences.ziweiRoleOverlaps.some(s => s.includes('来因'))) s3Hits.push(`踏入来因宫`);
  const qintianScore = s3Hits.length;

  // ---- School 4: 三合紫微（目标宫及三方四正之流日四化 + 日禄马羊陀鸾喜） ----
  const s4Hits = [];
  const sanheIdx = new Set();
  astrolabe.palaces.forEach((p, idx) => {
    if (targetPals.has(p.name)) {
      sanheIdx.add(idx);
      sanheIdx.add((idx + 6) % 12); // 对宫
      sanheIdx.add((idx + 4) % 12); // 三合
      sanheIdx.add((idx + 8) % 12); // 三合
    }
  });
  const sanheNames = new Set([...sanheIdx].map(i => astrolabe.palaces[i].name));
  for (const s of (day.signals || [])) {
    if (s.src !== 'ziwei' || !['流日', '流日星'].includes(s.layer)) continue;
    const rolePal = String(s.role || '').replace(/^流日/, '');
    const hitsDirect = targetPals.has(s.palace) || targetPals.has(rolePal);
    const hitsSanhe = sanheNames.has(s.palace);
    if (valence === '+' && s.pol === '+' && hitsDirect) s4Hits.push(`三合吉星入宫(${s.kind}@${s.palace}/${rolePal})`);
    else if (valence === '-' && s.pol === '-' && hitsDirect) s4Hits.push(`三合煞忌入宫(${s.kind}@${s.palace}/${rolePal})`);
    else if (s.kind === '日马' && hitsDirect) s4Hits.push(`日马动宫(${s.palace}/${rolePal})`);
    else if (valence === '-' && s.kind === '忌' && hitsSanhe && !hitsDirect) s4Hits.push(`三方四正照忌(${s.star}@${s.palace})`);
  }
  const sanheScore = s4Hits.length;

  return {
    ziping: { count: zipingScore, hits: s1Hits },
    mangpai: { count: mangpaiScore, hits: s2Hits },
    qintian: { count: qintianScore, hits: s3Hits },
    sanhe: { count: sanheScore, hits: s4Hits },
    total: zipingScore + mangpaiScore + qintianScore + sanheScore,
  };
}

/** 生成半页纸《原局太极简报》+ 聚焦日期扫描（供 wupai.mjs 直接嵌入 JSON 顶层） */
export function buildTaijiBrief(baziObj, ziweiObj, astrolabe, dailyCalendar, gender) {
  const tiaohou = diagnoseTiaohou(baziObj);
  const mangpai = lockMangpaiTaiji(baziObj, gender);
  const laiYin = ziweiObj.laiYinPalace;
  const selfMutPalaces = ziweiObj.palaces
    .filter(p => p.liXinSelfMutagens.length)
    .map(p => `${p.name}(${p.ganZhi}): ${p.liXinSelfMutagens.join('、')}`);

  const taiji = { tiaohou, mangpai };

  // 为 4 个核心方向自动挑出“最干净的太极因果命中日”（每个方向只挑 Top 3，避免噪音淹没）
  const focusTopics = [
    { key: '事业顺推/入职', domain: '事业', valence: '+' },
    { key: '事业变动/离职冲击', domain: '事业', valence: '-' },
    { key: '感情顺缘', domain: '感情', valence: '+' },
    { key: '感情波动/冲突', domain: '感情', valence: '-' },
    { key: '健康/意外警示', domain: '健康', valence: '-' },
  ];

  const taijiFocusDays = {};
  for (const ft of focusTopics) {
    const scored = dailyCalendar.map(d => {
      const ev = evaluateFourSchoolsOnDay(d, baziObj, ziweiObj, astrolabe, taiji, ft.domain, ft.valence);
      const reasons = [...new Set([...ev.ziping.hits, ...ev.mangpai.hits, ...ev.qintian.hits, ...ev.sanhe.hits])];
      // 统计有几个独立流派同时命中（跨派共振数 0~4）
      const schoolsHit = [ev.ziping.count, ev.mangpai.count, ev.qintian.count, ev.sanhe.count].filter(c => c > 0).length;
      return { date: d.date, bazi: `${d.baziMonthGz}/${d.baziDayGz}`, schoolsHit, totalHits: ev.total, reasons };
    }).filter(x => x.schoolsHit >= 2)
      .sort((a, b) => b.schoolsHit - a.schoolsHit || b.totalHits - a.totalHits)
      .slice(0, 3);
    if (scored.length) taijiFocusDays[ft.key] = scored;
  }

  return {
    note: 'v4 原局太极聚焦简报：先锁病药与太极载体，再看极少数精准因果日，避免被全月标签噪音淹没。',
    zipingTiaohou: tiaohou,
    mangpaiTaiji: mangpai,
    qintianSwitches: { laiYinPalace: laiYin, liXinSelfMutagenPalaces: selfMutPalaces },
    taijiFocusDays,
  };
}
