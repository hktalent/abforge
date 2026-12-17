# -*- coding: utf-8 -*-
"""周期化腹肌计划：8 周四阶段 + 每周复盘自适应调整。"""
from datetime import date, timedelta

from .exercises import EXERCISE_MAP

LEVELS = {
    "beginner": {"name": "新手", "desc": "几乎没有规律训练，先从动作质量开始"},
    "intermediate": {"name": "进阶", "desc": "能标准完成卷腹和平板支撑 45 秒"},
    "advanced": {"name": "强化", "desc": "训练半年以上，想加量加难度"},
}

# 各等级每个动作的基础量（reps：次数 / plank：秒）
BASE = {
    "beginner": {"crunch": 12, "situp": 10, "leg_raise": 8, "mountain_climber": 16, "plank": 20},
    "intermediate": {"crunch": 18, "situp": 14, "leg_raise": 12, "mountain_climber": 24, "plank": 40},
    "advanced": {"crunch": 24, "situp": 18, "leg_raise": 16, "mountain_climber": 32, "plank": 60},
}
BASE_SETS = {"beginner": 2, "intermediate": 3, "advanced": 3}
BASE_REST = {"beginner": 50, "intermediate": 45, "advanced": 40}

# 8 周周期：mult 为总量倍率，set_delta 为组数增量
WEEK_PLAN = [
    {"week": 1, "phase": "基础适应", "mult": 1.00, "set_delta": 0, "tempo": None,
     "note": "本周只追求动作标准：宁少勿乱，每一下都能被摄像头打 80 分以上"},
    {"week": 2, "phase": "基础适应", "mult": 1.10, "set_delta": 0, "tempo": None,
     "note": "在标准的前提下每周加一点点量"},
    {"week": 3, "phase": "容量积累", "mult": 1.20, "set_delta": 0, "tempo": None,
     "note": "组间休息不缩短，宁可少休息 5 秒也要把动作做满"},
    {"week": 4, "phase": "容量积累", "mult": 1.30, "set_delta": 1, "tempo": None,
     "note": "加一组，感受腹部持续发力的灼烧感"},
    {"week": 5, "phase": "强度强化", "mult": 1.25, "set_delta": 0, "tempo": "3-1-1",
     "note": "放慢下放：下放 3 秒、顶部停 1 秒、起 1 秒，同次数更累"},
    {"week": 6, "phase": "强度强化", "mult": 1.40, "set_delta": 0, "tempo": "3-1-1",
     "note": "继续慢下放，注意不要借力"},
    {"week": 7, "phase": "巩固峰值", "mult": 1.45, "set_delta": 1, "tempo": None,
     "note": "本周期最难的一周，顶住"},
    {"week": 8, "phase": "减量测试", "mult": 0.70, "set_delta": -1, "tempo": None, "test": True,
     "note": "减量恢复 + 测试：平板支撑测一次最长时间，复盘 8 周变化"},
]

TEMPLATES = {
    "A": {"name": "核心前链", "items": ["crunch", "leg_raise", "plank"]},
    "B": {"name": "腹斜肌 + 耐力", "items": ["mountain_climber", "situp", "plank"]},
    "C": {"name": "下腹 + 心肺", "items": ["leg_raise", "crunch", "mountain_climber"]},
}
TEMPLATE_ORDER = ["A", "B", "C"]

# 每周的训练日（0=周一 ... 6=周日）
TRAINING_WEEKDAYS = {3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5]}

DEFAULT_WEEKS = 8


def _round_reps(x):
    return max(4, int(round(x)))


def _round_secs(x):
    return max(10, int(round(x / 5.0)) * 5)


def monday_of(d):
    return d - timedelta(days=d.weekday())


def new_spec(level, days_per_week, start_date=None, weeks=DEFAULT_WEEKS):
    if level not in LEVELS:
        level = "beginner"
    days_per_week = int(days_per_week)
    if days_per_week not in TRAINING_WEEKDAYS:
        days_per_week = 3
    if start_date is None:
        start_date = date.today()
    if isinstance(start_date, str):
        start_date = date.fromisoformat(start_date)
    return {
        "level": level,
        "days_per_week": days_per_week,
        "weeks": int(weeks),
        "start_date": start_date.isoformat(),
        "overrides": {},   # week(str) -> {"mult":0.85|1.15, "set_delta":int, "action":..., "reason":...}
        "reviews": {},     # week(str) -> review record
    }


def _effective_params(spec, week):
    wk = WEEK_PLAN[week - 1]
    ov = spec.get("overrides", {}).get(str(week), {})
    mult = wk["mult"] * float(ov.get("mult", 1.0))
    set_delta = wk.get("set_delta", 0) + int(ov.get("set_delta", 0))
    return wk, ov, mult, set_delta


def build_schedule(spec):
    """展开整个周期的每一天（训练日带动作清单）。"""
    level = spec["level"]
    weeks = spec["weeks"]
    start = date.fromisoformat(spec["start_date"])
    monday = monday_of(start)
    train_days = TRAINING_WEEKDAYS[spec["days_per_week"]]
    days = []
    session_counter = 0
    for w in range(1, weeks + 1):
        wk, ov, mult, set_delta = _effective_params(spec, w)
        for wd in range(7):
            d = monday + timedelta(days=(w - 1) * 7 + wd)
            if d < start:
                continue
            entry = {
                "key": "w%dd%d" % (w, wd),
                "date": d.isoformat(),
                "weekday": wd,
                "week": w,
                "phase": wk["phase"],
                "is_training": wd in train_days,
                "override": ov or None,
                "week_note": wk.get("note") if wd == train_days[0] else None,
            }
            if wd in train_days:
                tpl = TEMPLATES[TEMPLATE_ORDER[session_counter % len(TEMPLATE_ORDER)]]
                session_counter += 1
                items = []
                for ex_id in tpl["items"]:
                    ex = EXERCISE_MAP[ex_id]
                    base = BASE[level][ex_id]
                    sets = max(1, BASE_SETS[level] + set_delta)
                    note = None
                    if ex["kind"] == "hold":
                        target = _round_secs(base * mult)
                        unit = "sec"
                        if wk.get("test"):
                            target = max(target, _round_secs(base * 1.8))
                            note = "周期测试：记录最长时间"
                    else:
                        target = _round_reps(base * mult)
                        unit = "reps"
                        if ex_id == "mountain_climber":
                            target = max(4, target - target % 2)  # 左右各半
                            note = "左右交替，每侧 %d 次" % (target // 2)
                        if wk.get("tempo"):
                            note = ("慢下放 %s" % wk["tempo"]) + (("，" + note) if note else "")
                    items.append({
                        "exercise_id": ex_id,
                        "name": ex["name"],
                        "kind": ex["kind"],
                        "sets": sets,
                        "target": target,
                        "unit": unit,
                        "rest_sec": BASE_REST[level] + (15 if ex["kind"] == "hold" else 0),
                        "note": note,
                    })
                entry.update({
                    "is_training": True,
                    "focus": tpl["name"],
                    "title": "%s 训练日" % tpl["name"],
                    "items": items,
                    "est_minutes": _estimate_minutes(items),
                    "note": "；".join(x for x in [wk.get("note") if ov == {} else None, ov.get("reason")] if x) or None,
                })
            else:
                entry.update({
                    "is_training": False,
                    "title": "恢复日",
                    "items": [],
                    "note": "散步 20~30 分钟 + 全身拉伸；不用练腹，让肌肉长出来",
                })
            days.append(entry)
    return days


def _estimate_minutes(items):
    total = 0.0
    for it in items:
        if it["unit"] == "sec":
            per_set = it["target"] + 15  # 准备时间
        else:
            per_set = it["target"] * 3.0
        total += it["sets"] * (per_set + it["rest_sec"])
    return round(total / 60.0)


def week_dates(spec, week):
    """某周全部训练日的日期列表。"""
    return [d["date"] for d in build_schedule(spec) if d["week"] == week and d["is_training"]]


def attach_status(days, sessions, today):
    """给展开后的日程标注完成状态。

    sessions: [{date, plan_day, completed, score}]
    """
    by_date = {}
    for s in sessions:
        key = s.get("date")
        prev = by_date.get(key)
        if prev is None or (s.get("completed") and not prev.get("completed")):
            by_date[key] = s
    for d in days:
        s = by_date.get(d["date"])
        if s and s.get("completed"):
            d["status"] = "done"
            d["score"] = s.get("score")
        elif s:
            d["status"] = "partial"
            d["score"] = s.get("score")
        elif d["date"] == today and d["is_training"]:
            d["status"] = "today"
        elif d["date"] < today and d["is_training"]:
            d["status"] = "missed"
        elif d["date"] == today:
            d["status"] = "rest_today"
        else:
            d["status"] = "upcoming" if d["is_training"] else "rest"
    return days


def current_week(spec, today=None):
    today = today or date.today()
    start = date.fromisoformat(spec["start_date"])
    if today < monday_of(start):
        return 1
    diff = (monday_of(today) - monday_of(start)).days // 7
    return max(1, min(spec["weeks"], diff + 1))


# ---------------------------------------------------------------- 周期复盘 / 自适应

def review_elapsed_weeks(spec, sessions, today=None):
    """复盘所有已经过完、但还没复盘过的周。

    返回新增的复盘记录列表（同时写入 spec["reviews"] / spec["overrides"]）。
    """
    today = today or date.today()
    days = build_schedule(spec)
    reviews_new = []
    reviews = spec.setdefault("reviews", {})
    overrides = spec.setdefault("overrides", {})
    for w in range(1, spec["weeks"] + 1):
        if str(w) in reviews:
            continue
        scheduled = [d for d in days if d["week"] == w and d["is_training"]]
        if not scheduled:
            continue
        if max(d["date"] for d in scheduled) >= today.isoformat():
            continue  # 本周还没过完
        dates = {d["date"] for d in scheduled}
        done = [s for s in sessions if s.get("date") in dates and s.get("completed")]
        done_dates = {s["date"] for s in done}
        completion = len(done_dates) / float(len(scheduled))
        scores = [s["score"] for s in done if s.get("score") is not None]
        avg_score = round(sum(scores) / len(scores), 1) if scores else None

        # 各动作平均分（找弱项）
        weak = []
        ex_scores = {}
        for s in done:
            for it in (s.get("items") or []):
                if it.get("score") is None:
                    continue
                ex_scores.setdefault(it["exercise_id"], []).append(it["score"])
        for ex_id, arr in ex_scores.items():
            m = sum(arr) / len(arr)
            if m < 75:
                weak.append({"exercise_id": ex_id, "name": EXERCISE_MAP[ex_id]["name"], "avg_score": round(m, 1)})

        nxt = w + 1
        rec = {
            "week": w, "completion": round(completion, 2), "avg_score": avg_score,
            "scheduled": len(scheduled), "completed": len(done_dates),
            "weak": weak, "next_week": nxt if nxt <= spec["weeks"] else None,
        }
        if nxt <= spec["weeks"]:
            if completion < 0.5:
                ov = {"mult": 0.85, "set_delta": 0, "action": "回退巩固",
                      "reason": "第 %d 周只完成 %d/%d 次训练，下周量降 15%%，先把节奏找回来" % (w, len(done_dates), len(scheduled))}
            elif avg_score is not None and avg_score < 72:
                ov = {"mult": 0.85, "set_delta": 0, "action": "降量打磨动作",
                      "reason": "第 %d 周平均规范分 %.1f 偏低，下周量降 15%%，优先把动作做标准" % (w, avg_score)}
            elif completion >= 1.0 and (avg_score is None or avg_score >= 85):
                ov = {"mult": 1.15, "set_delta": 0, "action": "超额完成，加量",
                      "reason": "第 %d 周全勤%s，下周量加 15%%" % (w, ("且平均分 %.1f" % avg_score) if avg_score is not None else "")}
            else:
                ov = {"mult": 1.0, "set_delta": 0, "action": "正常推进",
                      "reason": "第 %d 周完成度 %d/%d%s，按计划进入下一周" % (
                          w, len(done_dates), len(scheduled),
                          ("，平均分 %.1f" % avg_score) if avg_score is not None else "")}
            if weak:
                ov["reason"] += "；弱项：%s，下次放慢并对照动作要点" % "、".join(x["name"] for x in weak)
            ov["reviewed_at"] = today.isoformat()
            overrides[str(nxt)] = ov
            rec["decision"] = ov
        else:
            rec["decision"] = {"action": "周期完成", "reason": "8 周周期已结束，可以重新生成计划或测一次平板支撑最长时间"}
        reviews[str(w)] = rec
        reviews_new.append(rec)
    return reviews_new