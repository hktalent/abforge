# -*- coding: utf-8 -*-
"""打分、等级、成就徽章。"""
from datetime import date, timedelta


def grade(score):
    if score is None:
        return None
    if score >= 95:
        return "S"
    if score >= 90:
        return "A"
    if score >= 80:
        return "B"
    if score >= 70:
        return "C"
    if score >= 60:
        return "D"
    return "F"


def item_score(item):
    """单个动作（= 当天该动作的所有组）的得分：各组平均。"""
    sets = [s.get("score") for s in (item.get("sets") or []) if s.get("score") is not None]
    if not sets:
        return None
    return round(sum(sets) / len(sets), 1)


def session_score(items):
    scores = [it.get("score") for it in items if it.get("score") is not None]
    if not scores:
        return None
    return round(sum(scores) / len(scores), 1)


def total_reps(items):
    n = 0
    for it in items:
        for s in it.get("sets") or []:
            if it.get("kind") == "hold":
                continue
            n += int(s.get("reps") or 0)
    return n


def total_hold_sec(items):
    n = 0
    for it in items:
        if it.get("kind") != "hold":
            continue
        for s in it.get("sets") or []:
            n += int(s.get("hold_sec") or 0)
    return n


def calc_streak(session_dates, today=None):
    """连续打卡天数：今天练了从今天算，否则从昨天往前算。"""
    today = today or date.today()
    ds = set(session_dates)
    cur = today if today.isoformat() in ds else today - timedelta(days=1)
    n = 0
    while cur.isoformat() in ds:
        n += 1
        cur -= timedelta(days=1)
    return n


def longest_streak(session_dates):
    ds = sorted(set(session_dates))
    best = run = 0
    prev = None
    for s in ds:
        d = date.fromisoformat(s)
        if prev is not None and (d - prev).days == 1:
            run += 1
        else:
            run = 1
        best = max(best, run)
        prev = d
    return best


BADGES = [
    {"id": "first_session", "name": "迈出第一步", "name_en": "First Step", "desc": "完成第一次训练", "desc_en": "Complete your first workout", "icon": "🌱"},
    {"id": "streak_3", "name": "三天不断", "name_en": "Three in a Row", "desc": "连续打卡 3 天", "desc_en": "Check in 3 days in a row", "icon": "🔥"},
    {"id": "streak_7", "name": "一周坚持", "name_en": "Full Week Streak", "desc": "连续打卡 7 天", "desc_en": "Check in 7 days in a row", "icon": "🔥"},
    {"id": "streak_14", "name": "两周成势", "name_en": "Two-Week Momentum", "desc": "连续打卡 14 天", "desc_en": "Check in 14 days in a row", "icon": "⚡"},
    {"id": "streak_21", "name": "习惯养成", "name_en": "Habit Formed", "desc": "连续打卡 21 天", "desc_en": "Check in 21 days in a row", "icon": "🏆"},
    {"id": "streak_30", "name": "三十天腹肌", "name_en": "30-Day Abs", "desc": "连续打卡 30 天", "desc_en": "Check in 30 days in a row", "icon": "👑"},
    {"id": "reps_100", "name": "百次卷腹", "name_en": "Century Club", "desc": "累计完成 100 次有效动作", "desc_en": "Complete 100 scored reps in total", "icon": "💯"},
    {"id": "reps_500", "name": "五百次", "name_en": "Five Hundred", "desc": "累计完成 500 次有效动作", "desc_en": "Complete 500 scored reps in total", "icon": "🚀"},
    {"id": "plank_60", "name": "平板一分钟", "name_en": "Plank Minute", "desc": "平板支撑单组保持 60 秒以上", "desc_en": "Hold a single plank set for 60+ seconds", "icon": "🧱"},
    {"id": "score_90", "name": "规范大师", "name_en": "Form Master", "desc": "单次训练平均规范分达到 90", "desc_en": "Average form score of 90 in one workout", "icon": "🎯"},
    {"id": "week_full", "name": "全勤一周", "name_en": "Perfect Week", "desc": "完整完成一整周的计划的全部训练日", "desc_en": "Complete every training day of a full plan week", "icon": "✅"},
    {"id": "month_4", "name": "围度记录员", "name_en": "Measure Keeper", "desc": "累计记录 4 次体重/腰围", "desc_en": "Log weight or waist 4 times", "icon": "📏"},
]


def badges_for(lang="zh"):
    """按语言输出徽章列表（不带 unlocked 字段）。"""
    en = str(lang or "").lower().startswith("en")
    out = []
    for b in BADGES:
        d = dict(b)
        if en:
            d["name"] = b["name_en"]
            d["desc"] = b["desc_en"]
        out.append(d)
    return out


def evaluate_badges(stats):
    """根据汇总数据算出已解锁的徽章 id 列表。"""
    got = set()
    if stats["total_sessions"] >= 1:
        got.add("first_session")
    st = stats["streak"]
    for n in (3, 7, 14, 21, 30):
        if st >= n or stats["longest_streak"] >= n:
            got.add("streak_%d" % n)
    reps = stats["total_reps"]
    if reps >= 100:
        got.add("reps_100")
    if reps >= 500:
        got.add("reps_500")
    if stats["best_hold_sec"] >= 60:
        got.add("plank_60")
    if stats["best_score"] is not None and stats["best_score"] >= 90:
        got.add("score_90")
    if stats.get("full_weeks", 0) >= 1:
        got.add("week_full")
    if stats["measurements"] >= 4:
        got.add("month_4")
    return got