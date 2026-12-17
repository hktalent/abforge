# AbForge · 腹肌养成教练

> 一个可以自己部署的「腹肌养成」全流程应用：8 周周期计划、视频/火柴人陪练、摄像头实时动作矫正与打分、打卡数据与徽章。
> 纯本地运行，摄像头画面只在浏览器里做姿态识别，不上传服务器。

[English](./README.md) · [MIT License](./LICENSE)

![今日页](./docs/screenshots/01-today.png)

## 它能做什么

| 模块 | 说明 |
| --- | --- |
| 📅 8 周周期计划 | 4 个阶段（基础适应 → 容量积累 → 强度强化 → 巩固峰值 → 减量测试），3 档难度（新手 / 进阶 / 高阶），每周 3 / 4 / 5 练；每周自动**周期复盘**：完成率低就回退减量，均分低就降量打磨，全勤且高分则加量 |
| 🗓 今日 | 今天练什么 / 休息日安排、下一次训练预告、打卡进度、记体重腰围、每日小贴士 |
| 🧑‍🏫 视频陪练 | 按计划或自由组合开练：动画示范（火柴人按标准节奏做动作）+ 节拍音 + 语音口令 + 组间休息倒计时 + 结算保存；也可以填自己的跟练视频链接 |
| 📷 摄像头矫正 | 浏览器本地 MediaPipe Pose 识别 33 个关键点，实时画骨架、数次数 / 计时，按关节角度判定动作规范，**每一下都打分（满分 100）**，走形当场提示并语音纠正 |
| 📊 数据 | 连续打卡、热力图、规范分趋势、周容量、动作能力榜、体重/腰围曲线、12 枚徽章、历史记录 |
| 🌐 中英双语 | 右上角 `EN / 中` 一键切换：界面、动作库、打分提示、语音口令、计划、周期复盘、徽章全部双语；首访按浏览器语言自动选择并记住偏好 |
| 🗄 单机 SQLite | 零配置，数据存在 Docker volume `abforge-data` |

| 计划页 | 陪练 | 摄像头矫正 | 数据 |
| --- | --- | --- | --- |
| ![](./docs/screenshots/02-plan.png) | ![](./docs/screenshots/03-coach.png) | ![](./docs/screenshots/05-camera.png) | ![](./docs/screenshots/04-data.png) |

## 快速开始（Docker）

```bash
cd abforge
# 1) 首次使用：下载浏览器端姿态识别资源（MediaPipe tasks-vision + 姿态模型，约 45MB）
#    产物在 static/vendor/mediapipe/，已在 .gitignore 中排除
bash scripts/fetch-assets.sh

# 2) 构建并启动
docker compose up -d --build

# 3) 打开
open http://127.0.0.1:8788
```

- 端口只绑定 `127.0.0.1:8788`，不对外暴露；数据库在 named volume `abforge-data` 的 `/data/abforge.db`。
- 重置数据：`docker compose down -v && docker compose up -d`。
- 摄像头功能需要浏览器允许访问摄像头。`localhost` / `127.0.0.1` 属于安全上下文，可直接使用；如果从别的机器用局域网 IP 访问，需要 HTTPS 或改用 Chrome 的 `chrome://flags/#unsafely-treat-insecure-origin-as-secure`。
- 首次加载摄像头会拉取约 15MB 的 WASM 与模型，之后走浏览器缓存。老电脑可在页面里切到「轻量版」模型。

不用 Docker 也可以直接跑：

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
bash scripts/fetch-assets.sh
ABFORGE_DB=./data/abforge.db uvicorn app.main:app --port 8788
```

## 怎么用

1. **计划** → 选难度、每周天数、开始日期 → 生成 8 周计划。
2. **今日** → 看今天是不是训练日；训练日可直接进入「陪练」或「摄像头跟练」。
3. **陪练**（没有摄像头 / 不想开摄像头）：跟着动画节奏做，语音会报「卷腹，第 1 组，15 次，开始」，做完自动进入组间休息。
4. **摄像头**（要打分和纠正）：
   - 选动作 → 摆好机位 → 「开启摄像头并准备」→ 全身入镜后点「我准备好了」。
   - 侧面机位，手机横放或竖放在地面附近，人与镜头相距 2~3 米，头到脚完整入镜。
   - 画面左上显示当前动作 / 组数和次数（平板为秒数），右上显示规范分，左下为当前关节角，右下为姿态提示；骨架颜色随规范分变化（绿 ≥85 / 黄 ≥70 / 红 <70）。
   - 一组做完自动进入休息，全部完成或点「结束并结算」后出报告：综合得分、等级、每组次数/时长/得分、下次重点改正的扣分项，可一键保存到今日打卡。
   - 陪练不会打分；打分只来自摄像头模式（基于关节角度）。

## 双语（中 / EN）

- 右上角 `EN` / `中` 按钮即时切换，不需要刷新；首次访问按浏览器语言自动选择（`zh-*` → 中文，其余 → English），选择保存在 `localStorage`。
- 切换语言后，`/api/meta`、`/api/today`、`/api/plan/active`、`/api/sessions`、`/api/stats` 会随请求头 `X-Lang: en|zh`（或查询参数 `?lang=en`）返回对应语言的文案：动作名称、动作要点与常见错误、摄像头扣分提示、计划标题与备注、周期复盘结论、徽章名称与说明、错误信息。
- 数据库里始终保存中文原文与结构化复盘字段（`code / week / done / scheduled / avg`），英文复盘文案在接口出口按字段重新生成，历史记录切换语言后依然正确。
- 陪练语音会跟随界面语言切换（`zh-CN` / `en-US`）。
- 已知限制：训练时写入记录的「扣分提示」沿用当次训练的语言原文（历史记录里的提示不会回溯翻译）。

英文界面预览：

| Today | Stats |
| --- | --- |
| ![](./docs/screenshots/06-en-today.png) | ![](./docs/screenshots/07-en-data.png) |

## 打分规则

每个动作每次（平板为每组）满分 100，按下面的规则逐项扣分，最低 0 分：

| 扣分项 | 适用动作 | 判定 | 分值 |
| --- | --- | --- | --- |
| 幅度不足 `rom` | 卷腹、仰卧起坐、仰卧抬腿、登山跑 | 动作顶点没有达到目标关节角（超出容差后按度线性扣分） | 卷腹 -2.6/°（上限 45）；仰卧起坐 -2.2/°（上限 40）；仰卧抬腿 -2.0/°（上限 45）；登山跑 -2.2/°（上限 40） |
| 节奏过快 `tempo` | 同上 | 一次动作用时低于最小时长 | 卷腹 <1.4s -15；仰卧起坐 <1.8s -15；仰卧抬腿 <1.6s -15；登山跑 <0.3s（单侧）-12 |
| 借力抬髋 `hipLift` | 卷腹 | 动作过程中髋部相对起始位置抬离地面超过躯干长度 12% | -18 |
| 屈膝代偿 `auxAngleAtPeak` | 仰卧抬腿 | 抬到顶点时膝角仍 <140°（腿没伸直） | -12 |
| 塌腰 / 撅臀 `plankLine` | 登山跑、平板支撑 | 肩-髋-踝连线偏离 180° 超过容差 | 登山跑容差 14°、-1.4/°（上限 20）；平板支撑容差 9°、-1.8/°（单帧最低 20 分） |
| 屈膝 `aux` | 平板支撑 | 膝角 <150°（腿没伸直） | 单帧 -12 |
| 左右不均 `imbalance` | 登山跑 | 总数 ≥4 后，左右两侧次数差超过 35% | -10 |

- **单次得分** = 100 − 各项扣分；**组得分** = 该组各次得分的平均；平板支撑没有「次」，按保持时间对每帧得分做时间加权平均；**动作得分** = 各组平均；**综合得分** = 各动作平均。
- 等级：S ≥ 95，A ≥ 90，B ≥ 80，C ≥ 70，D ≥ 60，其余 F。
- 阈值都是**经验值**（基于二维关节角度，会受机位高度、拍摄角度影响），写在 `app/exercises.py` 每个动作的 `analyzer` 里，改完重启即可生效；先用自己的机位录几组录像对照着校准。
- 动作定义：卷腹/仰卧起坐/仰卧抬腿取「肩-髋-膝」夹角（卷腹：≤62° 视为到位、≥85° 视为放下；仰卧起坐：≤70° / ≥118°；仰卧抬腿：≤105° / ≥160°）；登山跑取两侧「髋-膝-踝」夹角（≤98° 视为提膝到位、≥142° 视为放下）；平板支撑取「肩-髋-踝」夹角，越接近 180° 越好。

## 周期计划与复盘

- 8 周 = 基础适应（第 1–2 周）+ 容量积累（第 3–4 周）+ 强度强化（第 5–6 周，慢下放 3-1-1 节奏）+ 巩固峰值（第 7 周）+ 减量测试（第 8 周，含平板支撑测试）。
- 每周 3 / 4 / 5 天可选，训练日自动跳过起始日之前的日期。
- 一周结束后自动**周期复盘**（也可在计划页手动点「周期复盘」）：
  - 完成率 < 50% → 回退到巩固阶段，总量倍率 ×0.85；
  - 平均规范分 < 72 → 降量打磨，倍率 ×0.85；
  - 全勤且均分 ≥ 85 → 超额加量，倍率 ×1.15；
  - 其余情况正常推进；均分 < 75 的动作会被记为弱项，下一阶段优先加练并单独提醒。

## 动作库

| 动作 | 类型 | 目标肌群 |
| --- | --- | --- |
| 卷腹 | 次数 | 腹直肌上部 |
| 仰卧起坐 | 次数 | 腹直肌、髂腰肌 |
| 仰卧抬腿 | 次数 | 下腹 |
| 登山跑 | 次数（左右交替） | 腹横肌、心肺 |
| 平板支撑 | 保持（秒） | 整体核心耐力 |

每个动作都带中文要点、常见错误和机位说明，定义在 `app/exercises.py`。

## 项目结构

```
abforge/
├── app/                    # FastAPI 后端（无 ORM，stdlib sqlite3）
│   ├── main.py             # 接口与静态资源
│   ├── exercises.py        # 动作库 + 摄像头判定阈值
│   ├── plans.py            # 8 周周期计划生成、日程展开、周期复盘
│   ├── scoring.py          # 等级、得分汇总、连续打卡、徽章
│   ├── i18n.py             # 语言归一化与中英二选一工具（zh 默认 / en）
│   └── db.py               # SQLite 存取
├── static/                 # 原生 ES Module 前端（无构建步骤）
│   ├── index.html
│   ├── css/app.css
│   ├── js/i18n.js          # 双语字典与 t()（中文原文作 key）
│   ├── js/analyzers.js     # 计数 / 交替 / 保持三种分析器 + 打分（浏览器与 Node 共用）
│   ├── js/figure.js        # 火柴人示范动画
│   ├── js/voice.js         # 语音口令（speechSynthesis）+ 节拍音（WebAudio）
│   ├── js/util.js          # 图表、格式化工具
│   └── js/views/           # today / plan / coach / camera / data
├── tests/
│   ├── test_core.py        # 计划、复盘、打分单元测试（pytest）
│   ├── test_api.py         # 接口测试（fastapi TestClient）
│   ├── analyzers.test.mjs  # 分析器打分测试（node:test，合成关键点轨迹）
│   └── i18n.test.mjs       # 双语字典完整性与 t() 行为测试
├── scripts/fetch-assets.sh # 下载 MediaPipe tasks-vision 与姿态模型
├── Dockerfile / docker-compose.yml
└── docs/screenshots/
```

## 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/meta` | 动作库、难度、打分说明等前端元数据（按 `X-Lang` / `?lang=` 本地化） |
| GET / PUT | `/api/profile` | 昵称、体重、腰围、目标 |
| POST | `/api/plan/generate` | 生成 8 周计划（会替换当前计划） |
| GET | `/api/plan/active` | 当前计划 + 全部日程 + 周期复盘记录 |
| POST | `/api/plan/adapt` | 手动提前触发周期复盘 |
| GET | `/api/today` | 今日视图（今日安排、下一次训练、打卡状态） |
| POST / GET | `/api/sessions` | 保存打卡（自动重算得分并触发已过周的复盘）/ 历史列表 |
| GET | `/api/stats` | 统计、趋势、热力图、动作榜、徽章 |
| GET / POST | `/api/measurements` | 体重 / 腰围记录 |

请求体与响应示例可直接打开 `/docs`（FastAPI Swagger）。

## 开发与测试

```bash
# 后端 + 接口测试（容器内跑，无需在宿主机装依赖）
docker run --rm --entrypoint "" abforge:latest sh -c "python -m pytest -q tests"
# 分析器打分测试 + 界面双语字典完整性测试（宿主机有 Node 18+ 即可）
node --test tests/analyzers.test.mjs tests/i18n.test.mjs
```

- `tests/i18n.test.mjs` 会扫描所有前端源码里的 `t('…')` 调用和 `index.html` 的 `data-i18n` 属性，校验每个中文 key 都有英文翻译、占位符 `{0}` 序号一一对应，并验证 `t()` 的取值逻辑。

改完 `static/` 想立刻在运行中的容器里看效果（仅调试用，正式发布请重新 `docker compose up -d --build`）：

```bash
docker cp static abforge:/app/
```

## 已知限制

- **不是医疗器械**，打分只是基于二维关节角度的经验估计，不构成训练或医疗建议；有腰背伤病史请先咨询医生。
- 摄像头判定基于 MediaPipe Pose 的**二维**关键点，侧面机位最准；正对镜头、俯拍、逆光、衣服宽松都会明显影响准确率。
- 平板支撑只看侧面直线度，不判断手臂是否垂直于地面；登山跑不区分同手同脚。
- 语音口令依赖浏览器的 `speechSynthesis`，不同系统音色不同；静音/无语音环境下滑杆提示与提示横幅仍然有效。
- 单用户、无鉴权、无账号体系；不建议直接暴露到公网。

## 参考与致谢

实现时参考了这些开源项目与资料，本项目的代码为独立编写：

- [wger](https://github.com/wger-project/wger) — 开源健身计划与训练日志
- [IronM](https://github.com/infinitasx/IronM) — 带周期计划与动作纠正的健身应用
- [Good-GYM](https://github.com/mg-chao/Good-GYM) — 多模态健身指导
- [fitness-trainer-pose-estimation](https://github.com/Kykz/project-fitness-trainer-pose-estimation)、[pose-trainer](https://github.com/CAI23sbP/pose-trainer)、[SpotMyRep](https://github.com/Amir-Fayyaz/SpotMyRep) — MediaPipe 姿态计数与动作纠正
- [Ultralytics AIGym](https://docs.ultralytics.com/guides/workouts-monitoring/) — 基于关键点的动作计数
- [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) — 浏览器端姿态关键点

## License

[MIT](./LICENSE)