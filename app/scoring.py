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
    {"id": "first_session", "name": "迈出第一步", "desc": "完成第一次训练", "icon": "🌱"},
    {"id": "streak_3", "name": "三天不断", "desc": "连续打卡 3 天", "icon": "🔥"},
    {"id": "streak_7", "name": "一周坚持", "desc": "连续打卡 7 天", "icon": "🔥"},
    {"id": "streak_14", "name": "两周成势", "desc": "连续打卡 14 天", "icon": "⚡"},
    {"id": "streak_21", "name": "习惯养成", "desc": "连续打卡 21 天", "icon": "🏆"},
    {"id": "streak_30", "name": "三十天腹肌", "desc": "连续打卡 30 天", "icon": "👑"},
    {"id": "reps_100", "name": "百次卷腹", "desc": "累计完成 100 次有效动作", "icon": "💯"},
    {"id": "reps_500", "name": "五百次", "desc": "累计完成 500 次有效动作", "icon": "🚀"},
    {"id": "plank_60", "name": "平板一分钟", "desc": "平板支撑单组保持 60 秒以上", "icon": "🧱"},
    {"id": "score_90", "name": "规范大师", "desc": "单次训练平均规范分达到 90", "icon": "🎯"},
    {"id": "week_full", "name": "全勤一周", "desc": "完整完成一整周的计划的全部训练日", "icon": "✅"},
    {"id": "month_4", "name": "围度记录员", "desc": "累计记录 4 次体重/腰围", "icon": "📏"},
]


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