# -*- coding: utf-8 -*-
"""腹肌动作库：动作说明、摄像头判定参数、陪练火柴人示范姿势。

摄像头参数是给前端 analyzers.js 用的经验阈值（基于二维关节角度），
不是生物力学标准，需要用自己的机位和录像微调。
"""

# 关键点缩写：side 由前端根据可见度在 left / right 中自动选择
#   shoulder 肩、hip 髋、knee 膝、ankle 踝、elbow 肘、wrist 腕
# 角度定义：angle(a, b, c) 为以 b 为顶点的夹角（度）

SIDE_TIP = "侧面机位，手机横放或竖放在地面附近，人与镜头相距 2~3 米，头到脚完整入镜。"

EXERCISES = [
    {
        "id": "crunch",
        "name": "卷腹",
        "name_en": "Crunch",
        "kind": "reps",
        "equipment": "瑜伽垫",
        "muscles": "腹直肌上部",
        "camera": "位于身体侧面，屈膝仰卧，双臂交叉放胸前或轻触耳侧",
        "summary": "用腹肌把肩胛骨卷离地面，下背始终贴地，到顶点停 1 秒再慢放。",
        "cues": [
            "下背压实地面，骨盆后倾，不要用屁股发力把身体顶起来",
            "下巴与胸保持一拳距离，脖子放松，不抱头硬拽",
            "卷起时呼气、下放时吸气，下放 2~3 秒控制住",
        ],
        "mistakes": ["甩头、脖子前伸发力", "用髋部借力把臀部抬离地面", "靠惯性快速起落"],
        "analyzer": {
            "type": "rep",
            "angle": ["shoulder", "hip", "knee"],
            "smooth": 5,
            "up": {"lte": 62},
            "down": {"gte": 85},
            "startState": "down",
            "rom": {"good": 56, "tolerance": 5, "penalty": 2.6, "maxPenalty": 45,
                    "warn": "卷起幅度不够，肩胛骨再离开地面一点"},
            "rules": [
                {"type": "tempo", "minSec": 1.4, "penalty": 15, "warn": "节奏太快，靠惯性了，慢一点"},
                {"type": "hipLift", "maxRiseRatio": 0.12, "penalty": 18,
                 "warn": "屁股抬起来了，下背贴住地面，用腹肌卷"},
            ],
        },
        "demo": {
            "period": 2.4,
            "a": {"head": [0.13, 0.73], "shoulder": [0.23, 0.74], "elbow": [0.19, 0.66], "wrist": [0.12, 0.66],
                  "hip": [0.56, 0.80], "knee": [0.78, 0.56], "ankle": [0.94, 0.80], "toe": [0.99, 0.80]},
            "b": {"head": [0.20, 0.56], "shoulder": [0.29, 0.58], "elbow": [0.26, 0.50], "wrist": [0.19, 0.52],
                  "hip": [0.56, 0.80], "knee": [0.80, 0.56], "ankle": [0.95, 0.80], "toe": [1.0, 0.80]},
        },
    },
    {
        "id": "situp",
        "name": "仰卧起坐",
        "name_en": "Sit-up",
        "kind": "reps",
        "equipment": "瑜伽垫",
        "muscles": "腹直肌、髂腰肌",
        "camera": "位于身体侧面，屈膝仰卧，双脚踩地",
        "summary": "从仰卧到坐起再到慢放躺下，比卷腹行程更长，髋屈肌参与更多。",
        "cues": [
            "起身时先卷腹再坐起，不要直着背猛地弹起",
            "下放时逐节把脊柱放回地面",
            "双手交叉胸前或轻放耳侧，不抱头",
        ],
        "mistakes": ["用手抱住后脑勺硬拽脖子", "下放时直接砸回地面", "靠惯性弹起"],
        "analyzer": {
            "type": "rep",
            "angle": ["shoulder", "hip", "knee"],
            "smooth": 5,
            "up": {"lte": 70},
            "down": {"gte": 118},
            "startState": "down",
            "rom": {"good": 62, "tolerance": 6, "penalty": 2.2, "maxPenalty": 40,
                    "warn": "起身不够高或下放不到位，行程做完整"},
            "rules": [
                {"type": "tempo", "minSec": 1.8, "penalty": 15, "warn": "太快了，下放控制 2 秒"},
            ],
        },
        "demo": {
            "period": 2.8,
            "a": {"head": [0.12, 0.75], "shoulder": [0.22, 0.76], "elbow": [0.28, 0.68], "wrist": [0.34, 0.66],
                  "hip": [0.56, 0.80], "knee": [0.78, 0.56], "ankle": [0.94, 0.80], "toe": [0.99, 0.80]},
            "b": {"head": [0.47, 0.36], "shoulder": [0.50, 0.46], "elbow": [0.53, 0.55], "wrist": [0.56, 0.54],
                  "hip": [0.56, 0.80], "knee": [0.78, 0.56], "ankle": [0.94, 0.80], "toe": [0.99, 0.80]},
        },
    },
    {
        "id": "leg_raise",
        "name": "仰卧抬腿",
        "name_en": "Lying Leg Raise",
        "kind": "reps",
        "equipment": "瑜伽垫",
        "muscles": "腹直肌下部、髂腰肌",
        "camera": "位于身体侧面，仰卧，双手放身体两侧或臀下",
        "summary": "双腿伸直从贴地抬到垂直，再慢放到接近地面，下背全程不离开地面。",
        "cues": [
            "下背贴地，腰不要拱出空隙（手放臀下可以帮一点忙）",
            "膝盖尽量伸直，抬到与地面垂直就是顶部",
            "下放越慢越有效，放到腰快拱起的位置就停",
        ],
        "mistakes": ["膝盖弯太多变成收腿", "下放时腰拱起离地", "甩腿借力"],
        "analyzer": {
            "type": "rep",
            "angle": ["shoulder", "hip", "knee"],
            "smooth": 5,
            "up": {"lte": 105},
            "down": {"gte": 160},
            "startState": "down",
            "rom": {"good": 98, "tolerance": 6, "penalty": 2.0, "maxPenalty": 45,
                    "warn": "腿放得不够低或抬得不够高，行程做满"},
            "rules": [
                {"type": "tempo", "minSec": 1.6, "penalty": 15, "warn": "慢一点，下放控制在 2 秒以上"},
                {"type": "auxAngleAtPeak", "joints": ["hip", "knee", "ankle"], "gte": 140, "penalty": 12,
                 "warn": "膝盖弯太多了，腿伸直一点"},
            ],
        },
        "demo": {
            "period": 2.6,
            "a": {"head": [0.12, 0.78], "shoulder": [0.22, 0.78], "elbow": [0.20, 0.86], "wrist": [0.22, 0.92],
                  "hip": [0.54, 0.82], "knee": [0.78, 0.83], "ankle": [0.96, 0.83], "toe": [1.0, 0.78]},
            "b": {"head": [0.12, 0.78], "shoulder": [0.22, 0.78], "elbow": [0.20, 0.86], "wrist": [0.22, 0.92],
                  "hip": [0.54, 0.82], "knee": [0.56, 0.60], "ankle": [0.58, 0.38], "toe": [0.64, 0.36]},
        },
    },
    {
        "id": "mountain_climber",
        "name": "登山跑",
        "name_en": "Mountain Climber",
        "kind": "reps",
        "equipment": "瑜伽垫",
        "muscles": "腹直肌、腹斜肌、心肺",
        "camera": "位于身体侧面，直臂或前臂支撑在垫上",
        "summary": "俯撑姿势下交替提膝，躯干保持平板不塌不撅，每侧 1 次为 1 个计数。",
        "cues": [
            "手在肩正下方，臀部不要左右乱晃",
            "提膝时肚子收紧，像把膝盖拉向胸口",
            "肩-髋-踝尽量保持一条直线",
        ],
        "mistakes": ["臀部越抬越高", "塌腰", "只顾快不提膝"],
        "analyzer": {
            "type": "rep_alt",
            "angleBySide": ["shoulder", "hip", "knee"],
            "plankAngle": ["shoulder", "hip", "ankle"],
            "smooth": 3,
            "up": {"lte": 98},
            "down": {"gte": 142},
            "startState": "down",
            "rom": {"good": 90, "tolerance": 6, "penalty": 2.2, "maxPenalty": 40,
                    "warn": "膝盖提得不够高，往胸口方向带"},
            "rules": [
                {"type": "tempo", "minSec": 0.3, "penalty": 12, "warn": "慢一点，不要弹腿"},
                {"type": "plankLine", "toleranceDeg": 14, "penaltyPerDeg": 1.4, "maxPenalty": 20,
                 "warnSag": "塌腰了，肚子收紧把髋抬起来", "warnPike": "屁股撅太高了，放平"},
            ],
            "imbalance": {"maxRatio": 0.35, "penalty": 10, "warn": "左右次数差太多，注意两侧均匀"},
        },
        "demo": {
            "period": 1.1,
            "a": {"head": [0.10, 0.54], "shoulder": [0.20, 0.60], "elbow": [0.18, 0.74], "wrist": [0.26, 0.74],
                  "hip": [0.56, 0.67], "knee": [0.78, 0.75], "ankle": [0.95, 0.80], "toe": [0.99, 0.82]},
            "b": {"head": [0.10, 0.54], "shoulder": [0.20, 0.60], "elbow": [0.18, 0.74], "wrist": [0.26, 0.74],
                  "hip": [0.56, 0.67], "knee": [0.47, 0.70], "ankle": [0.58, 0.82], "toe": [0.65, 0.84]},
        },
    },
    {
        "id": "plank",
        "name": "平板支撑",
        "name_en": "Plank",
        "kind": "hold",
        "equipment": "瑜伽垫",
        "muscles": "腹直肌、腹横肌、肩腹核心耐力",
        "camera": "位于身体侧面，前臂支撑，肘在肩正下方",
        "summary": "肘撑平板，肩-髋-踝一条直线，收紧腹部和臀部，保持目标秒数。",
        "cues": [
            "肘在肩正下方，前臂贴地",
            "收紧腹部和臀部，骨盆后倾一点点",
            "正常呼吸，不要憋气，脖子放松",
        ],
        "mistakes": ["塌腰（腰酸就是信号）", "屁股撅起来", "憋气、耸肩"],
        "analyzer": {
            "type": "hold",
            "angle": ["shoulder", "hip", "ankle"],
            "smooth": 5,
            "toleranceDeg": 9,
            "penaltyPerDeg": 1.8,
            "minScore": 20,
            "warnSag": "塌腰了，收紧腹部把髋抬起来",
            "warnPike": "屁股撅太高了，身体放平",
            "aux": [
                {"joints": ["hip", "knee", "ankle"], "lte": 150, "penalty": 12, "warn": "膝盖弯了，腿伸直"}
            ],
        },
        "demo": {
            "period": 4.0,
            "a": {"head": [0.10, 0.55], "shoulder": [0.20, 0.60], "elbow": [0.17, 0.74], "wrist": [0.27, 0.74],
                  "hip": [0.56, 0.665], "knee": [0.78, 0.755], "ankle": [0.95, 0.80], "toe": [0.99, 0.82]},
            "b": {"head": [0.10, 0.55], "shoulder": [0.20, 0.60], "elbow": [0.17, 0.74], "wrist": [0.27, 0.74],
                  "hip": [0.56, 0.685], "knee": [0.78, 0.765], "ankle": [0.95, 0.80], "toe": [0.99, 0.82]},
        },
    },
]

EXERCISE_MAP = {e["id"]: e for e in EXERCISES}


def public_catalog():
    """给前端的动作目录（去掉内部字段也行，这里原样返回方便调试）。"""
    out = []
    for e in EXERCISES:
        out.append({
            "id": e["id"], "name": e["name"], "name_en": e["name_en"], "kind": e["kind"],
            "equipment": e["equipment"], "muscles": e["muscles"], "camera": e["camera"],
            "summary": e["summary"], "cues": e["cues"], "mistakes": e["mistakes"],
            "analyzer": e["analyzer"], "demo": e["demo"], "side_tip": SIDE_TIP,
        })
    return {"exercises": out, "side_tip": SIDE_TIP}