# -*- coding: utf-8 -*-
"""AbForge · 腹肌养成教练 — FastAPI 后端。

全部接口只面向本机单用户使用，不提供账号与鉴权；请通过 127.0.0.1 访问。
"""
import os
from datetime import date, timedelta
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import db, plans, scoring
from .exercises import EXERCISE_MAP, public_catalog

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="AbForge", version="1.0.0")


@app.on_event("startup")
def _startup():
    db.init_db()


def _today():
    return date.today()


def _session_for_plan(sessions):
    """把 sessions 列表转成 plans.attach_status / review 需要的轻量结构。"""
    return [{
        "date": s["date"], "plan_day": s.get("plan_day"), "completed": s.get("completed"),
        "score": s.get("score"), "items": s.get("items"),
    } for s in sessions]


def _active_payload():
    prog = db.get_active_program()
    if not prog:
        return {"program": None}
    spec = prog["spec"]
    sessions = db.list_sessions()
    today = _today().isoformat()
    days = plans.build_schedule(spec)
    plans.attach_status(days, sessions, today)
    today_day = next((d for d in days if d["date"] == today), None)
    next_day = next((d for d in days if d["is_training"] and d["date"] > today), None)
    cw = plans.current_week(spec)
    return {
        "program": {"id": prog["id"], "created_at": prog["created_at"], **spec},
        "current_week": cw,
        "today_day": today_day,
        "next_training_day": next_day,
        "reviews": list(spec.get("reviews", {}).values()),
        "schedule": days,
        "today": today,
    }


# ---------------------------------------------------------------- 基础

@app.get("/api/health")
def health():
    return {"ok": True, "date": _today().isoformat()}


@app.get("/api/meta")
def meta():
    data = public_catalog()
    data["levels"] = plans.LEVELS
    data["week_plan"] = plans.WEEK_PLAN
    data["default_spec"] = plans.new_spec("beginner", 3)
    return data


@app.get("/api/profile")
def get_profile():
    return db.get_profile()


@app.put("/api/profile")
def put_profile(payload: dict = Body(...)):
    p = db.get_profile()
    level = payload.get("level", p["level"])
    dpw = payload.get("days_per_week", p["days_per_week"])
    if level not in plans.LEVELS:
        raise HTTPException(400, "level 只能是 beginner / intermediate / advanced")
    try:
        dpw = int(dpw)
    except (TypeError, ValueError):
        raise HTTPException(400, "days_per_week 必须是 3~5 的整数")
    if dpw not in (3, 4, 5):
        raise HTTPException(400, "days_per_week 必须是 3~5 的整数")
    return db.update_profile(name=payload.get("name"), level=level, days_per_week=dpw,
                             height_cm=payload.get("height_cm"))


# ---------------------------------------------------------------- 计划

@app.post("/api/plan/generate")
def plan_generate(payload: dict = Body(default={})):
    p = db.get_profile()
    level = payload.get("level") or p["level"]
    dpw = payload.get("days_per_week") or p["days_per_week"]
    start = payload.get("start_date")
    if start:
        try:
            start_d = date.fromisoformat(start)
        except ValueError:
            raise HTTPException(400, "start_date 格式应为 YYYY-MM-DD")
    else:
        start_d = _today()
    spec = plans.new_spec(level, dpw, start_d)
    db.save_program(spec)
    db.update_profile(level=spec["level"], days_per_week=spec["days_per_week"])
    return _active_payload()


@app.get("/api/plan/active")
def plan_active():
    return _active_payload()


@app.post("/api/plan/adapt")
def plan_adapt():
    prog = db.get_active_program()
    if not prog:
        raise HTTPException(404, "还没有计划，先生成一个 8 周计划")
    spec = prog["spec"]
    sessions = _session_for_plan(db.list_sessions())
    new = plans.review_elapsed_weeks(spec, sessions, _today())
    if new:
        db.update_program_spec(prog["id"], spec)
    payload = _active_payload()
    payload["new_reviews"] = new
    return payload


# ---------------------------------------------------------------- 今日

@app.get("/api/today")
def today_view():
    payload = _active_payload()
    sessions = db.list_sessions()
    completed_dates = [s["date"] for s in sessions if s["completed"]]
    today = _today().isoformat()
    today_sessions = [s for s in sessions if s["date"] == today]
    tday = payload.get("today_day") or {}
    if tday.get("is_training"):
        done_today = any(s["completed"] and s.get("plan_day") == tday.get("key") for s in today_sessions)
    else:
        done_today = any(s["completed"] for s in today_sessions)
    return {
        "today": today,
        "streak": scoring.calc_streak(completed_dates, _today()),
        "done_today": done_today,
        "today_sessions": today_sessions,
        "current_week": payload.get("current_week"),
        "today_day": payload.get("today_day"),
        "next_training_day": payload.get("next_training_day"),
        "program": payload.get("program"),
        "reviews": payload.get("reviews", []),
        "last_score": next((s["score"] for s in today_sessions if s.get("score") is not None), None),
    }


# ---------------------------------------------------------------- 训练记录

@app.post("/api/sessions")
def post_session(payload: dict = Body(...)):
    raw_items = payload.get("items")
    if not isinstance(raw_items, list) or not raw_items:
        raise HTTPException(400, "items 不能为空")
    items = []
    for raw in raw_items:
        ex_id = raw.get("exercise_id")
        if ex_id not in EXERCISE_MAP:
            raise HTTPException(400, "未知动作：%s" % ex_id)
        ex = EXERCISE_MAP[ex_id]
        sets = []
        for s in (raw.get("sets") or []):
            rec = {
                "reps": int(s.get("reps") or 0),
                "hold_sec": int(round(float(s.get("hold_sec") or 0))),
                "score": round(float(s["score"]), 1) if s.get("score") is not None else None,
                "cues": list(s.get("cues") or [])[:8],
            }
            sets.append(rec)
        item = {
            "exercise_id": ex_id, "name": ex["name"], "kind": ex["kind"],
            "target": raw.get("target"), "sets": sets,
        }
        item["score"] = scoring.item_score(item)
        items.append(item)

    # 完成度：默认看今天计划日的动作是否都练到了
    completed = payload.get("completed")
    if completed is None:
        prog_payload = _active_payload()
        day = prog_payload.get("today_day") or {}
        need = [i["exercise_id"] for i in (day.get("items") or [])]
        have = {i["exercise_id"] for i in items}
        completed = bool(need) and all(x in have for x in need)
    completed = bool(completed)

    date_str = payload.get("date") or _today().isoformat()
    try:
        date.fromisoformat(date_str)
    except ValueError:
        raise HTTPException(400, "date 格式应为 YYYY-MM-DD")

    score = scoring.session_score(items)
    reps = scoring.total_reps(items)
    hold = scoring.total_hold_sec(items)
    source = payload.get("source") or "manual"
    sid = db.insert_session(date_str, source, payload.get("plan_day"), completed,
                            payload.get("duration_sec") or 0, score, reps, hold, items)

    # 训练保存后顺手做一次周期复盘（只复盘已经过完的周）
    new_reviews = []
    prog = db.get_active_program()
    if prog:
        spec = prog["spec"]
        new_reviews = plans.review_elapsed_weeks(spec, _session_for_plan(db.list_sessions()), _today())
        if new_reviews:
            db.update_program_spec(prog["id"], spec)

    stats = _stats()
    prev_badges = set((payload.get("known_badges") or []))
    unlocked_now = sorted([b for b in stats["unlocked_badge_ids"] if b not in prev_badges])
    return {
        "session": {"id": sid, "date": date_str, "score": score, "grade": scoring.grade(score),
                    "reps": reps, "hold_sec": hold, "completed": completed, "items": items},
        "streak": stats["streak"],
        "new_badges": [b for b in stats["badges"] if b["id"] in unlocked_now],
        "new_reviews": new_reviews,
    }


@app.get("/api/sessions")
def get_sessions(limit: int = Query(default=30, ge=1, le=200)):
    return {"sessions": db.list_sessions(limit=limit)}


# ---------------------------------------------------------------- 统计

def _stats():
    sessions = db.list_sessions()
    completed = [s for s in sessions if s["completed"]]
    completed_dates = [s["date"] for s in completed]
    today = _today()
    total_reps = sum(s["reps"] for s in sessions)
    scores = [s["score"] for s in sessions if s["score"] is not None]
    best_hold = 0
    ex_agg = {}
    for s in sessions:
        for it in s["items"]:
            a = ex_agg.setdefault(it["exercise_id"], {
                "exercise_id": it["exercise_id"], "name": it.get("name") or EXERCISE_MAP.get(it["exercise_id"], {}).get("name", it["exercise_id"]),
                "kind": it.get("kind"), "sessions": 0, "total_reps": 0, "best_hold_sec": 0, "scores": []})
            a["sessions"] += 1
            for st in it.get("sets") or []:
                a["total_reps"] += int(st.get("reps") or 0)
                a["best_hold_sec"] = max(a["best_hold_sec"], int(st.get("hold_sec") or 0))
                best_hold = max(best_hold, int(st.get("hold_sec") or 0))
                if st.get("score") is not None:
                    a["scores"].append(st["score"])
    per_exercise = []
    for a in ex_agg.values():
        sc = a.pop("scores")
        a["avg_score"] = round(sum(sc) / len(sc), 1) if sc else None
        a["best_score"] = max(sc) if sc else None
        per_exercise.append(a)
    per_exercise.sort(key=lambda x: x["sessions"], reverse=True)

    # 热力图：最近 84 天
    by_date = {}
    for s in sessions:
        cur = by_date.get(s["date"])
        if cur is None or (s["completed"] and not cur.get("completed")):
            by_date[s["date"]] = s
    heatmap = []
    for i in range(83, -1, -1):
        d = (today - timedelta(days=i)).isoformat()
        s = by_date.get(d)
        lvl = 0
        if s:
            if s["completed"]:
                sc = s.get("score")
                lvl = 4 if (sc is not None and sc >= 90) else 3 if (sc is not None and sc >= 80) else 2
            else:
                lvl = 1
        heatmap.append({"date": d, "level": lvl, "score": s.get("score") if s else None,
                        "completed": bool(s and s["completed"])})

    trend = [{"date": s["date"], "score": s["score"], "id": s["id"]}
             for s in sorted([s for s in completed if s["score"] is not None], key=lambda x: (x["date"], x["id"]))][-24:]

    # 周汇总：最近 8 周（周一为一周开始）
    weekly = []
    this_monday = today - timedelta(days=today.weekday())
    for i in range(7, -1, -1):
        ws = this_monday - timedelta(days=7 * i)
        we = ws + timedelta(days=6)
        ss = [s for s in sessions if ws.isoformat() <= s["date"] <= we.isoformat()]
        cs = [s for s in ss if s["completed"]]
        scs = [s["score"] for s in cs if s["score"] is not None]
        weekly.append({"week_start": ws.isoformat(), "sessions": len(cs),
                       "reps": sum(s["reps"] for s in cs),
                       "avg_score": round(sum(scs) / len(scs), 1) if scs else None})

    # 本周期的整周全勤次数
    full_weeks = 0
    prog = db.get_active_program()
    if prog:
        spec = prog["spec"]
        days = plans.build_schedule(spec)
        for w in range(1, spec["weeks"] + 1):
            need = [d["date"] for d in days if d["week"] == w and d["is_training"]]
            if need and all(dt in set(completed_dates) for dt in need):
                full_weeks += 1

    recent_scores = [s["score"] for s in sorted(completed, key=lambda x: x["date"])[-7:] if s["score"] is not None]
    measurements = db.list_measurements()
    stats = {
        "streak": scoring.calc_streak(completed_dates, today),
        "longest_streak": scoring.longest_streak(completed_dates),
        "total_sessions": len(completed),
        "total_reps": total_reps,
        "best_score": max(scores) if scores else None,
        "avg_score": round(sum(scores) / len(scores), 1) if scores else None,
        "avg_score_recent": round(sum(recent_scores) / len(recent_scores), 1) if recent_scores else None,
        "best_hold_sec": best_hold,
        "full_weeks": full_weeks,
        "measurements": len(measurements),
    }
    unlocked = scoring.evaluate_badges(stats)
    stats["heatmap"] = heatmap
    stats["score_trend"] = trend
    stats["weekly"] = weekly
    stats["per_exercise"] = per_exercise
    stats["measurement_series"] = measurements
    stats["badges"] = [dict(b, unlocked=(b["id"] in unlocked)) for b in scoring.BADGES]
    stats["unlocked_badge_ids"] = sorted(unlocked)
    return stats


@app.get("/api/stats")
def get_stats():
    return _stats()


# ---------------------------------------------------------------- 围度/体重

@app.get("/api/measurements")
def get_measurements():
    return {"measurements": db.list_measurements()}


@app.post("/api/measurements")
def post_measurement(payload: dict = Body(...)):
    d = payload.get("date") or _today().isoformat()
    try:
        date.fromisoformat(d)
    except ValueError:
        raise HTTPException(400, "date 格式应为 YYYY-MM-DD")
    w = payload.get("weight_kg")
    wa = payload.get("waist_cm")
    try:
        w = float(w) if w not in (None, "") else None
        wa = float(wa) if wa not in (None, "") else None
    except (TypeError, ValueError):
        raise HTTPException(400, "weight_kg / waist_cm 必须是数字")
    if w is None and wa is None:
        raise HTTPException(400, "体重和腰围至少填一项")
    return db.upsert_measurement(d, w, wa, payload.get("note"))


# ---------------------------------------------------------------- 静态页面

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
def index():
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.exception_handler(404)
def _404(request, exc):
    if request.url.path.startswith("/api/"):
        return JSONResponse({"detail": "not found"}, status_code=404)
    return FileResponse(str(STATIC_DIR / "index.html"))