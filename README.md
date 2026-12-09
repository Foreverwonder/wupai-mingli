# WuPai MingLi — 五派古典宗师实时合参 Skill

> **八字（子平三典 + 盲派做功） × 紫微斗数（三合 + 钦天四化自化飞星） × 大六壬（《指南》《毕法赋》） × 六爻（《增删卜易》） × 奇门遁甲（《应期论》）**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## 为什么做这个项目？（从 `sihe-paipan` / `mingli-jiepan` 到 `wupai-mingli` 的核心进化）

此前的四派体系（`sihe-paipan` + `mingli-jiepan`）解决了“同时排出四盘并交叉验证”的基础问题，但在实战与盲测回测中暴露出四个根本卡点：
1. **缺少“三式之首”大六壬**：古法真正专精“具体人事真伪与精确日时应期”的是大六壬（《大六壬指南》《毕法赋》），此前只排四盘未接大六壬。
2. **紫微缺少钦天四化（来因宫 + 离心/向心自化 + 流日飞星）**：只看三合静态亮度与单层流年四化，看不出“为什么某天从极爽骤跌到极痛（科忌/权忌交战）”和“宫职重译”。
3. **八字缺少盲派宾主做功与寒暖“神韵画像”**：容易滑向自创加减分规则，忽视《滴天髓》《穷通宝鉴》《盲派命理》的气机体感推演。
4. **一般大模型能力参差不齐，容易偷懒或和稀泥**：没有强制性的古典检查清单（如按农历初一/节气硬切分界线、必引《周易》爻辞、无象不硬凑），换一个弱一点的 AI 就容易退化成套话。

**`wupai-mingli` 的设计原则**：
- **脚本零打分、零硬编码吉凶规则**：`scripts/wupai.mjs` 只做纯天文/历法/象数事实的无损输出（接通 `taibu-core` 的 `calculateDaliuren` 与 `calculateZiweiFlyingStar`）。
- **让任何 AI 都能照着执行宗师级推理**：`SKILL.md` + `references/classical-canon.md` + `references/anti-pitfalls.md` 把古典推理拆成不可跳过的核对步骤。

---

## 快速开始

```bash
npm install   # 安装 mingyu-core / iztro / taibu-core / lunar-javascript

# 1) 即时问事五派合参 + 未来 21 天逐日流日飞星扫描（如测近期进账/桃花/旧人是否回头）
node scripts/wupai.mjs \
  --birth "1990-06-15 10:30" \
  --gender male \
  --ask "2026-12-09 13:00" \
  --question "近期何时有进账与异性缘" \
  --days 21 \
  --out scratch/chart.json

# 2) 指定月份神韵回溯（严格按节气+农历初一切分全月每一天，不虚构即时卦）
node scripts/wupai.mjs \
  --birth "1990-06-15 10:30" \
  --gender male \
  --month 2026-06 \
  --out scratch/month_202606.json

# 3) 启用真太阳时校正（传入出生地经度，如北京 116.4、广州 113.3）
node scripts/wupai.mjs --birth "1990-06-15 10:30" --gender male --longitude 116.4 --out scratch/chart.json
```

---

## 仓库结构

```text
wupai-mingli/
├── SKILL.md                        # 核心 Agent Skill：五派流程、防偷懒核对单、输出模板
├── README.md                       # 项目说明与使用指南
├── package.json                    # 开源排盘引擎依赖（iztro / taibu-core / mingyu-core / lunar-javascript）
├── scripts/
│   └── wupai.mjs                   # 五派无损排盘 CLI（支持 instant_divination 与 month_retrospective 双模式）
└── references/
    ├── classical-canon.md          # 五派古籍宝典速查库（盲派+三典/钦天四化/大六壬毕法/增删卜易/奇门应期）
    └── anti-pitfalls.md            # 六大实战防误判校准铁律（防整月和稀泥/防宫位误译/防画饼）
```

---

## 如何喂给其他 AI 使用？

把本仓库作为 Skill（或直接把 `SKILL.md` + `references/*.md` 放入任意 Coding Agent / 对话项目的系统指令中）：
1. Agent 收到用户提问后，先按 `SKILL.md` 第 0 步判断是**回溯某个月（`--month`）**还是**即时问事（`--ask`）**，运行 `scripts/wupai.mjs` 生成全量 JSON；
2. Agent 用 `read_file` 读完 JSON 后，逐条完成第 1 步的 **五项强制核对清单**（双历切换日、盲派宾主、钦天来因与自化/宫职重译、大六壬三传神煞、六爻《周易》爻辞、奇门宫位）；
3. 先勾勒出如老中医把脉般的 **“易经神韵画像”**，再结合五派交叉共振输出具体理由、爻辞印证与高共振窗口日。

---

## 配套关系与免责声明

- 前代四派项目：[sihe-paipan](https://github.com/Foreverwonder/sihe-paipan)（四流派基础排盘）｜[mingli-jiepan](https://github.com/Foreverwonder/mingli-jiepan)（四流派批盘规范）
- **免责声明**：本项目仅用于传统文化典籍研究与 AI Agent 复杂推理工程示范，所有命理分析均属民俗文化参考，不构成医疗、投资、法律或重大人生决策依据。
