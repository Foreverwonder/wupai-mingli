# WuPai MingLi — 五派古典宗师实时合参 Skill（v3 · 去噪盲测校准版）

> **八字（子平三典 + 盲派拓扑/大运引动） × 紫微斗数（三合 + 钦天四化自化飞星） × 大六壬（七位立体盘） × 六爻（五维卦象 + 《周易》爻辞） × 奇门遁甲（焦点宫）**
>
> **+ 陌生人基线去噪（分离公共天气与个人命运） × 时辰边界定盘 × 三盘诱饵盲测 × 历史统计回测 × 事前哈希封存账本**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## 为什么升级到 v3？（对照实验发现的四个致命盲区）

在 v2 跑通五派全量排盘与汇聚清单后，我们对随机 40 张陌生人命盘做了一次严格对照实验，直接发现了此前所有 AI 排盘项目都忽略的四个底层盲区，并在 v3 彻底重塑：

1. **盲区一：“公共日历天气”伪装成“个人命运”**
   - 实验发现：流日/流月四化、农历初一换月、年日同支叠加对全人类完全一样。在 40 张随机陌生人命盘里，某高密日期居然在 **27/40 个陌生人** 盘里同时冲进前五！
   - **v3 解法（`scripts/personal.mjs`）**：同窗口自动生成 30 张确定性随机参照命盘，计算每个日期与各领域（`+`顺推 / `-`受压 / `±`高落差交战反转）相对参照人群的 **z 值偏离**，硬性分离 **`publicTags`（公共天气）** 与 **`personalTags` / `topPersonalDays`（个人专属共振）**。
2. **盲区二：底层排盘存在两处静默 Bug + 真太阳时各派不同步**
   - 排查发现：`taibu-core` 将交友宫命名为“交友”而 `iztro` 命名为“仆役”，导致 v2 静默丢失该宫全部飞星；23:00–23:59 晚子时出生者在两套库里子时口径不同；且此前 `--longitude` 只传给了紫微、没传给八字/终身卦盘。
   - **v3 解法（`scripts/core.mjs`）**：统一使用同一张 `iztro` 命盘直接计算十二宫宫干飞化（修复两处 Bug 且提速 4 倍）；内置**经度时差 + 天文均时差（Equation of Time）**同步校正五派真太阳时，并自动输出 `meta.timeBoundaryCheck` 时辰边界预警。
3. **盲区三：没有“校时定盘”和“反巴纳姆盲测”，AI 容易陷入事后诸葛亮**
   - **v3 解法（`scripts/calibrate.mjs`）**：
     - `--mode hour-check`：一键对比相邻两时辰的最大差异（时柱/做功链/来因宫/月度个人峰值日），用 2–3 个高区分度问题锁准真实时辰；
     - `--mode blind-pack`：把【真盘 + 2 张同龄同性别诱饵盘】剥离出生日期后打乱为 `chart_A/B/C`，把答案单独隔离到 `answer_key.json`——AI 不偷看答案盲解三张盘交由当事人盲选，彻底消灭巴纳姆废话。
4. **盲区四：没有统计检验与事前封存，永远不知道“到底有没有变准”**
   - **v3 解法（`scripts/backtest.mjs` + `scripts/ledger.mjs`）**：
     - `backtest.mjs`：把本地 `private/events.json` 中的真实历史事件拿去和 60 张陌生人命盘做留一法对照，给出客观 `pValue`（拒绝拿 1 个巧合吹成“提升 1000 倍”）；
     - `ledger.mjs`：事前对未来预测做 SHA-256 哈希封存（`seal` / `verify`），到期后用 **Brier Skill Score**（`score`）检验是否真正跑赢基准率。

---

## 快速开始

```bash
npm install   # 安装 mingyu-core / iztro / taibu-core / lunar-javascript

# 1) 即时问事五派合参 + 30 张陌生人基线去噪（默认开启 --refs 30，也可传 --refs 0 关闭）
node scripts/wupai.mjs \
  --birth "1990-06-15 10:30" \
  --gender male \
  --longitude 116.4 \
  --ask "2026-12-09 13:00" \
  --question "近期何时有进账与异性缘" \
  --days 21 \
  --out private/chart.json

# 2) 指定月份神韵回溯（扣除公共天气，输出 topPersonalDays 与分领域 +/-/± 峰值）
node scripts/wupai.mjs \
  --birth "1990-06-15 10:30" \
  --gender male \
  --longitude 116.4 \
  --month 2026-06 \
  --out private/month_202606.json

# 3) 时辰贴近换时辰边界 → 双时辰定盘对比
node scripts/calibrate.mjs \
  --mode hour-check \
  --birth "1990-06-15 07:20" \
  --gender male \
  --month 2026-06 \
  --out private/hour_check.json

# 4) 生成三盘诱饵盲测包（AI 严禁在用户盲选前读取 answer_key.json）
node scripts/calibrate.mjs \
  --mode blind-pack \
  --birth "1990-06-15 10:30" \
  --gender male \
  --month 2026-06 \
  --decoys 2 \
  --out-dir private/blind_202606

# 5) 历史真实事件统计回测（检验本人命盘是否显著跑赢 60 张陌生人命盘）
node scripts/backtest.mjs --events private/events.json --refs 60 --out private/backtest.json

# 6) 未来预测事前封存 & 事后 Brier Skill Score 计分
node scripts/ledger.mjs seal   --file private/pred-2027-01.json
node scripts/ledger.mjs verify --file private/pred-2027-01.json
node scripts/ledger.mjs score  --file private/pred-2027-01.json --events private/events.json
```

---

## 仓库结构

```text
wupai-mingli/
├── SKILL.md                        # 核心 Agent Skill（v3：去噪七步核对、反巴纳姆、五派会审与盲测闭环）
├── README.md                       # 项目说明与全套工具链命令
├── package.json                    # 开源排盘引擎依赖（iztro / taibu-core / mingyu-core / lunar-javascript）
├── scripts/
│   ├── core.mjs                    # 五派排盘核心库（真太阳时均时差、时辰边界检查、八字大运引动、无损飞星修复）
│   ├── personal.mjs                # 个人信号 vs 公共天气分离器（参照人群 z 值 + 领域 + / - / ± 交战分解）
│   ├── wupai.mjs                   # 五派排盘主 CLI（instant_divination / month_retrospective）
│   ├── calibrate.mjs               # 定盘校时（hour-check）与三盘诱饵盲测包生成器（blind-pack）
│   ├── backtest.mjs                # 历史事件留一法统计学回测（对抗陌生人零假设分布）
│   └── ledger.mjs                  # 事前 SHA-256 封存与事后 Brier Skill Score 盲测账本
└── references/
    ├── classical-canon.md          # 五派古籍抽象理法参考库（零死板现代词典，保留大模型灵性）
    └── anti-pitfalls.md            # 九大实证防误判与反巴纳姆守则
```

---

## 如何喂给其他 AI 使用？

把本仓库作为 Skill（或将 `SKILL.md` + `references/*.md` 放入任意 Coding Agent / 对话系统指令中）：
1. Agent 先跑 `wupai.mjs` 并检查 `meta.timeBoundaryCheck`（贴近换时辰界线时先用 `calibrate.mjs --mode hour-check` 定盘）；
2. 优先读取 `topPersonalDays`、`topPersonalDaysByDomain` 与每日 `personal.personalTags`，彻底剥离公共天气噪声；
3. 遵循“**抽象定神韵、零固定现代词典、过反巴纳姆三刀**”输出五派硬证据与《周易》爻辞；
4. 用 `calibrate.mjs --mode blind-pack`（三盘盲挑）、`backtest.mjs`（10+ 历史事件统计回测）与 `ledger.mjs`（事前封存预测）持续验证和迭代。

---

## 配套关系与免责声明

- 前代四派项目：[sihe-paipan](https://github.com/Foreverwonder/sihe-paipan)（四流派基础排盘）｜[mingli-jiepan](https://github.com/Foreverwonder/mingli-jiepan)（四流派批盘规范）
- 隐私保护：`private/` 与 `scratch/` 已加入 `.gitignore`，个人出生信息与事件日志仅留本地，绝不进公开仓库。
- **免责声明**：本项目用于传统文化典籍研究、统计对照组方法论及 AI Agent 复杂推理工程示范，所有命理分析均属民俗文化参考，不构成医疗、投资、法律或重大人生决策依据。
