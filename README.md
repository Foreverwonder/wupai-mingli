# WuPai MingLi — 五派古典宗师实时合参 Skill（v2）

> **八字（子平三典 + 盲派做功拓扑） × 紫微斗数（三合 + 钦天四化自化飞星） × 大六壬（《指南》《毕法赋》七位立体盘） × 六爻（《增删卜易》五维卦象 + 《周易》爻辞） × 奇门遁甲（《应期论》焦点宫）**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## v2 核心升级亮点

在 v1 跑通“零打分五派全量排盘 + 古典防误判核对”的基础上，v2 围绕**“全维度汇聚雷达 + 保留大模型灵性推演 + 立体占卜全息视图”**做了五项系统级升级：

1. **全域无偏见“汇聚清单”雷达（`topConvergenceDays` & `convergenceTimeline`）**：
   - 不预先设定吉凶偏好，将**所有高密度能量聚集事件**统一自动聚合成清晰时间线与 Top 节点清单：
     - **纯吉叠照**（同星/同宫 `双禄/禄权科` 叠加）；
     - **高落差交战**（`禄忌/权忌/科忌交战`——识别先捧后摔、反转与得失并见）；
     - **重压/一柱多触/三合凑局/流月流日叠大限或来因宫**；
     - **单宫多象聚**（`ziweiPalaceClusters`）与**跨历象数命中**。
2. **八字盲派动态做功拓扑（`bazi.mangpaiTopology`）**：
   - 自动标注四柱的**宾位(外)/主位(我)**、**体党/用党**归属，直出原局地支之间的刑冲合穿做功链（`gongChains`）、禄刃桃花驿马及辰戌丑未四库坐标。
3. **大六壬七位立体视图（`daliuren_instant.sevenPositions`）**：
   - 补全并平铺**干上（我） / 支上（对方/事体） / 初传 / 中传 / 末传 / 本命地盘上神 / 行年地盘上神**七大核心坐标，逐位挂齐天将、遁干、十二长生、建除、空亡与天地盘双侧神煞（`shenShaByBranch`）。
4. **六爻五维衍生卦与异常爻焦点（`liuyao_instant`）**：
   - 除本卦/变卦外，新增 **`nuclearHexagram`（互卦）**、**`oppositeHexagram`（错卦）**、**`reversedHexagram`（综卦）**、**`guaShen`（卦身）**、**`sanHeAnalysis`**、**`chongHeTransition`** 与 `focusYaos`，让 AI 一眼读透事件表面、内在暗流、反面代价与对方视角。
5. **抽象神韵引导 + 可选“五派分身会审”工作流（`SKILL.md`）**：
   - 刻意**不写死**“古代符号 → 固定现代生活词汇”的机械词典，保护大模型结合现实语境的灵性联想；同时内置 **5 派独立专家分身 + 总裁判合成** 以及 **历史月份“望闻问切”盲测校准** 流程。

---

## 快速开始

```bash
npm install   # 安装 mingyu-core / iztro / taibu-core / lunar-javascript

# 1) 即时问事五派合参 + 未来 21 天逐日流日飞星与全维度汇聚扫描
node scripts/wupai.mjs \
  --birth "1990-06-15 10:30" \
  --gender male \
  --ask "2026-12-09 13:00" \
  --question "近期何时有进账与异性缘" \
  --days 21 \
  --out scratch/chart.json

# 2) 指定月份神韵回溯（严格按节气+农历初一切分全月，输出 topConvergenceDays 榜单）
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
├── SKILL.md                        # 核心 Agent Skill：六项核对清单、五派分身会审流程、交付模板
├── README.md                       # 项目说明、v2 升级特性与使用指南
├── package.json                    # 开源排盘引擎依赖（iztro / taibu-core / mingyu-core / lunar-javascript）
├── scripts/
│   └── wupai.mjs                   # 五派无损排盘 + 全维度汇聚聚合 CLI（instant_divination / month_retrospective）
└── references/
    ├── classical-canon.md          # 五派古籍抽象理法参考库（盲派拓扑/钦天四化/六壬七位/六爻互错综/奇门应期）
    └── anti-pitfalls.md            # 七大实证防误判与防机械化守则
```

---

## 如何喂给其他 AI 使用？

把本仓库作为 Skill（或直接把 `SKILL.md` + `references/*.md` 放入任意 Coding Agent / 对话项目的系统指令中）：
1. Agent 收到用户提问后，先按 `SKILL.md` 第 0 步运行 `scripts/wupai.mjs` 生成全量 JSON；
2. 优先读取 `topConvergenceDays`、`convergenceTimeline`、`bazi.mangpaiTopology`、`daliuren_instant.sevenPositions`、`liuyao`（含互错综卦与爻辞）、`qimen.focusPalaces`；
3. 先做**纯抽象的“易经神韵画像”**（可先通过一个过往关键月“望闻问切”盲测校准），再给出跨派交叉印证理由、高密共振窗口日与《周易》爻辞原文。
   - 复杂场景可开启 `SKILL.md` 第 2 步的 **五派独立分身会审模式**，由 5 个独立子 Agent 各自推演本派结论，再交由主控裁判合并分歧与共振。

---

## 配套关系与免责声明

- 前代四派项目：[sihe-paipan](https://github.com/Foreverwonder/sihe-paipan)（四流派基础排盘）｜[mingli-jiepan](https://github.com/Foreverwonder/mingli-jiepan)（四流派批盘规范）
- **免责声明**：本项目仅用于传统文化典籍研究与 AI Agent 复杂推理工程示范，所有命理分析均属民俗文化参考，不构成医疗、投资、法律或重大人生决策依据。
