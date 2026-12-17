# -*- coding: utf-8 -*-
"""AbForge · 腹肌养成教练 — FastAPI 后端。

多用户：每个人注册 / 登录后拥有自己的计划、训练记录、围度与统计，数据按 user_id 隔离。
鉴权：`Authorization: Bearer <token>`（token 由 /api/auth/register 或 /api/auth/login 颁发）。
公开接口：/api/health、/api/meta、/api/auth/register、/api/auth/login。
"""
import os
from datetime import date, timedelta
from pathlib import Path

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import auth as authlib
from . import db, i18n, plans, scoring
from .exercises import EXERCISE_MAP, exercise_text, public_catalog

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="AbForge", version="2.0.0")


def _admin_usernames():
    """管理员用户名白名单：环境变量 ABFORGE_ADMINS=xxyxx,other（逗号分隔，大小写不敏感）。"""
    raw = os.environ.get("ABFORGE_ADMINS", "")
    return {x.strip().lower() for x in raw.split(",") if x.strip()}


@app.on_event("startup")
def _startup():
    db.init_db()
    # 环境变量里列出的用户名自动成为管理员（已注册的立即生效，之后注册的注册时生效）
    for name in _admin_usernames():
        db.set_admin(name, True)


def _today():
    return date.today()


def get_lang(x_lang: str = Header(default=""), lang: str = Query(default="")) -> str:
    """界面语言：请求头 X-Lang 优先，其次 ?lang=en；默认中文。"""
    return i18n.norm(x_lang or lang)


def _err(status, lang, zh, en):
    return HTTPException(status, i18n.tr(lang, zh, en))


def get_auth(authorization: str = Header(default=""), lang: str = Depends(get_lang)):
    """解析 Bearer token → {"user": {...}, "token": str}；无效则 401。"""
    token = ""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    user = db.get_user_by_token(token) if token else None
    if not user:
        raise _err(401, lang, "请先登录", "Please sign in first")
    return {"user": user, "token": token}


# ---------------------------------------------------------------- 账号

def _client_key(request: Request, username):
    ip = request.client.host if request.client else ""
    return "%s|%s" % (username.strip().lower(), ip)


@app.post("/api/auth/register")
def auth_register(request: Request, payload: dict = Body(...), lang: str = Depends(get_lang)):
    username = payload.get("username")
    password = payload.get("password")
    display_name = (payload.get("display_name") or "").strip()
    if not authlib.valid_username(username):
        raise _err(400, lang, "用户名需为 3~32 位字母、数字、下划线、点或连字符",
                   "Username must be 3-32 characters: letters, digits, underscore, dot or hyphen")
    if not authlib.valid_password(password):
        raise _err(400, lang, "密码长度需为 6~128 位", "Password must be 6-128 characters")
    if len(display_name) > 32:
        display_name = display_name[:32]
    is_admin = username.strip().lower() in _admin_usernames()
    try:
        user = db.create_user(username, authlib.hash_password(password), display_name, is_admin=is_admin)
    except ValueError:
        raise _err(409, lang, "用户名已被注册", "Username is already taken")
    token = db.create_token(user["id"])
    return {"token": token, "user": user}


@app.post("/api/auth/login")
def auth_login(request: Request, payload: dict = Body(...), lang: str = Depends(get_lang)):
    username = str(payload.get("username") or "")
    password = str(payload.get("password") or "")
    key = _client_key(request, username)
    if authlib.login_blocked(key):
        raise _err(429, lang, "尝试次数过多，请稍后再试", "Too many attempts, please try again later")
    row = db.get_user_by_username(username) if username.strip() else None
    if not row or not authlib.verify_password(password, row["password_hash"]):
        authlib.note_login_fail(key)
        raise _err(401, lang, "用户名或密码错误", "Invalid username or password")
    authlib.clear_login_fails(key)
    token = db.create_token(row["id"])
    return {"token": token, "user": {"id": row["id"], "username": row["username"],
                                     "display_name": row["display_name"], "is_admin": bool(row["is_admin"]),
                                     "created_at": row["created_at"]}}


@app.get("/api/auth/me")
def auth_me(auth: dict = Depends(get_auth)):
    return {"user": auth["user"], "profile": db.get_profile(auth["user"]["id"])}


@app.post("/api/auth/logout")
def auth_logout(auth: dict = Depends(get_auth)):
    db.delete_token(auth["token"])
    return {"ok": True}


@app.post("/api/auth/password")
def auth_password(payload: dict = Body(...), auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    uid = auth["user"]["id"]
    old = str(payload.get("old_password") or "")
    new = payload.get("new_password")
    if not authlib.verify_password(old, db.get_password_hash(uid) or ""):
        raise _err(400, lang, "原密码不正确", "Current password is incorrect")
    if not authlib.valid_password(new):
        raise _err(400, lang, "密码长度需为 6~128 位", "Password must be 6-128 characters")
    db.set_password_hash(uid, authlib.hash_password(new))
    db.delete_user_tokens(uid, keep=auth["token"])
    return {"ok": True}


# ---------------------------------------------------------------- 管理员

def require_admin(auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    if not auth["user"].get("is_admin"):
        raise _err(403, lang, "需要管理员权限", "Admin permission required")
    return auth


@app.get("/api/admin/users")
def admin_list_users(auth: dict = Depends(require_admin)):
    users = db.list_users_admin()
    return {"users": users, "total": len(users)}


@app.post("/api/admin/users/{uid}/password")
def admin_set_password(uid: int, payload: dict = Body(...), auth: dict = Depends(require_admin),
                       lang: str = Depends(get_lang)):
    if not db.get_user(uid):
        raise _err(404, lang, "用户不存在", "User not found")
    new = payload.get("new_password")
    if not authlib.valid_password(new):
        raise _err(400, lang, "密码长度需为 6~128 位", "Password must be 6-128 characters")
    db.set_password_hash(uid, authlib.hash_password(new))
    db.delete_user_tokens(uid)
    return {"ok": True}


@app.delete("/api/admin/users/{uid}")
def admin_delete_user(uid: int, auth: dict = Depends(require_admin), lang: str = Depends(get_lang)):
    if uid == auth["user"]["id"]:
        raise _err(400, lang, "不能删除自己的账号", "You cannot delete your own account")
    if not db.delete_user(uid):
        raise _err(404, lang, "用户不存在", "User not found")
    return {"ok": True}


# ---------------------------------------------------------------- 内部工具

def _session_for_plan(sessions):
    """把 sessions 列表转成 plans.attach_status / review 需要的轻量结构。"""
    return [{
        "date": s["date"], "plan_day": s.get("plan_day"), "completed": s.get("completed"),
        "score": s.get("score"), "items": s.get("items"),
    } for s in sessions]


def _active_payload(uid, lang="zh"):
    prog = db.get_active_program(uid)
    if not prog:
        return {"program": None}
    spec = prog["spec"]
    sessions = db.list_sessions(uid)
    today = _today().isoformat()
    days = plans.build_schedule(spec, lang)
    plans.attach_status(days, sessions, today)
    today_day = next((d for d in days if d["date"] == today), None)
    next_day = next((d for d in days if d["is_training"] and d["date"] > today), None)
    cw = plans.current_week(spec)
    loc_spec = dict(spec)
    loc_spec["reviews"] = {str(k): plans.localize_review(v, lang) for k, v in (spec.get("reviews") or {}).items()}
    loc_spec["overrides"] = {str(k): plans.localize_override(v, lang) for k, v in (spec.get("overrides") or {}).items()}
    return {
        "program": {"id": prog["id"], "created_at": prog["created_at"], **loc_spec},
        "current_week": cw,
        "today_day": today_day,
        "next_training_day": next_day,
        "reviews": list(loc_spec["reviews"].values()),
        "schedule": days,
        "today": today,
    }


def _localize_session(s, lang):
    """会话记录里的动作名按语言输出（数据库里存的是中文原名）。"""
    if i18n.norm(lang) != "en":
        return s
    out = dict(s)
    out["items"] = []
    for it in (s.get("items") or []):
        ex = EXERCISE_MAP.get(it.get("exercise_id"))
        out["items"].append(dict(it, name=ex["name_en"] if ex else it.get("name")))
    return out


# ---------------------------------------------------------------- 基础

@app.get("/api/health")
def health():
    return {"ok": True, "date": _today().isoformat()}


@app.get("/api/meta")
def meta(lang: str = Depends(get_lang)):
    data = public_catalog(lang)
    data["levels"] = plans.levels_for(lang)
    data["week_plan"] = plans.week_plan_for(lang)
    data["default_spec"] = plans.new_spec("beginner", 3)
    data["lang"] = lang
    return data


@app.get("/api/profile")
def get_profile(auth: dict = Depends(get_auth)):
    return db.get_profile(auth["user"]["id"])


@app.put("/api/profile")
def put_profile(payload: dict = Body(...), auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    uid = auth["user"]["id"]
    p = db.get_profile(uid)
    level = payload.get("level", p["level"])
    dpw = payload.get("days_per_week", p["days_per_week"])
    if level not in plans.LEVELS:
        raise _err(400, lang, "level 只能是 beginner / intermediate / advanced", "level must be beginner / intermediate / advanced")
    try:
        dpw = int(dpw)
    except (TypeError, ValueError):
        raise _err(400, lang, "days_per_week 必须是 3~5 的整数", "days_per_week must be an integer between 3 and 5")
    if dpw not in (3, 4, 5):
        raise _err(400, lang, "days_per_week 必须是 3~5 的整数", "days_per_week must be an integer between 3 and 5")
    return db.update_profile(uid, name=payload.get("name"), level=level, days_per_week=dpw,
                             height_cm=payload.get("height_cm"))


# ---------------------------------------------------------------- 计划

@app.post("/api/plan/generate")
def plan_generate(payload: dict = Body(default={}), auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    uid = auth["user"]["id"]
    p = db.get_profile(uid)
    level = payload.get("level") or p["level"]
    dpw = payload.get("days_per_week") or p["days_per_week"]
    if level not in plans.LEVELS:
        raise _err(400, lang, "level 只能是 beginner / intermediate / advanced", "level must be beginner / intermediate / advanced")
    try:
        dpw = int(dpw)
    except (TypeError, ValueError):
        dpw = 0
    if dpw not in (3, 4, 5):
        raise _err(400, lang, "days_per_week 必须是 3~5 的整数", "days_per_week must be an integer between 3 and 5")
    start = payload.get("start_date")
    if start:
        try:
            start_d = date.fromisoformat(start)
        except ValueError:
            raise _err(400, lang, "start_date 格式应为 YYYY-MM-DD", "start_date must be formatted as YYYY-MM-DD")
    else:
        start_d = _today()
    spec = plans.new_spec(level, dpw, start_d)
    db.save_program(uid, spec)
    db.update_profile(uid, level=spec["level"], days_per_week=spec["days_per_week"])
    return _active_payload(uid, lang)


@app.get("/api/plan/active")
def plan_active(auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    return _active_payload(auth["user"]["id"], lang)


@app.post("/api/plan/adapt")
def plan_adapt(auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    uid = auth["user"]["id"]
    prog = db.get_active_program(uid)
    if not prog:
        raise _err(404, lang, "还没有计划，先生成一个 8 周计划", "No plan yet - generate an 8-week plan first")
    spec = prog["spec"]
    sessions = _session_for_plan(db.list_sessions(uid))
    new = plans.review_elapsed_weeks(spec, sessions, _today())
    if new:
        db.update_program_spec(uid, prog["id"], spec)
    payload = _active_payload(uid, lang)
    payload["new_reviews"] = [plans.localize_review(r, lang) for r in new]
    return payload


# ---------------------------------------------------------------- 今日

@app.get("/api/today")
def today_view(auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    uid = auth["user"]["id"]
    payload = _active_payload(uid, lang)
    sessions = db.list_sessions(uid)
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
def post_session(payload: dict = Body(...), auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    uid = auth["user"]["id"]
    raw_items = payload.get("items")
    if not isinstance(raw_items, list) or not raw_items:
        raise _err(400, lang, "items 不能为空", "items must not be empty")
    items = []
    for raw in raw_items:
        ex_id = raw.get("exercise_id")
        if ex_id not in EXERCISE_MAP:
            raise _err(400, lang, "未知动作：%s" % ex_id, "Unknown exercise: %s" % ex_id)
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
        prog_payload = _active_payload(uid)
        day = prog_payload.get("today_day") or {}
        need = [i["exercise_id"] for i in (day.get("items") or [])]
        have = {i["exercise_id"] for i in items}
        completed = bool(need) and all(x in have for x in need)
    completed = bool(completed)

    date_str = payload.get("date") or _today().isoformat()
    try:
        date.fromisoformat(date_str)
    except ValueError:
        raise _err(400, lang, "date 格式应为 YYYY-MM-DD", "date must be formatted as YYYY-MM-DD")

    score = scoring.session_score(items)
    reps = scoring.total_reps(items)
    hold = scoring.total_hold_sec(items)
    source = payload.get("source") or "manual"
    sid = db.insert_session(uid, date_str, source, payload.get("plan_day"), completed,
                            payload.get("duration_sec") or 0, score, reps, hold, items)

    # 训练保存后顺手做一次周期复盘（只复盘已经过完的周）
    new_reviews = []
    prog = db.get_active_program(uid)
    if prog:
        spec = prog["spec"]
        new_reviews = plans.review_elapsed_weeks(spec, _session_for_plan(db.list_sessions(uid)), _today())
        if new_reviews:
            db.update_program_spec(uid, prog["id"], spec)

    stats = _stats(uid, lang)
    prev_badges = set((payload.get("known_badges") or []))
    unlocked_now = sorted([b for b in stats["unlocked_badge_ids"] if b not in prev_badges])
    return {
        "session": {"id": sid, "date": date_str, "score": score, "grade": scoring.grade(score),
                    "reps": reps, "hold_sec": hold, "completed": completed,
                    "items": _localize_session({"items": items}, lang)["items"]},
        "streak": stats["streak"],
        "new_badges": [b for b in stats["badges"] if b["id"] in unlocked_now],
        "new_reviews": [plans.localize_review(r, lang) for r in new_reviews],
    }


@app.get("/api/sessions")
def get_sessions(limit: int = Query(default=30, ge=1, le=200), auth: dict = Depends(get_auth),
                 lang: str = Depends(get_lang)):
    return {"sessions": [_localize_session(s, lang) for s in db.list_sessions(auth["user"]["id"], limit=limit)]}


# ---------------------------------------------------------------- 统计

def _stats(uid, lang="zh"):
    sessions = db.list_sessions(uid)
    completed = [s for s in sessions if s["completed"]]
    completed_dates = [s["date"] for s in completed]
    today = _today()
    total_reps = sum(s["reps"] for s in sessions)
    scores = [s["score"] for s in sessions if s["score"] is not None]
    best_hold = 0
    ex_agg = {}
    for s in sessions:
        for it in s["items"]:
            ex_def = EXERCISE_MAP.get(it["exercise_id"])
            ex_name = exercise_text(ex_def, lang)["name"] if ex_def else (it.get("name") or it["exercise_id"])
            a = ex_agg.setdefault(it["exercise_id"], {
                "exercise_id": it["exercise_id"], "name": ex_name,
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
    prog = db.get_active_program(uid)
    if prog:
        spec = prog["spec"]
        days = plans.build_schedule(spec)
        for w in range(1, spec["weeks"] + 1):
            need = [d["date"] for d in days if d["week"] == w and d["is_training"]]
            if need and all(dt in set(completed_dates) for dt in need):
                full_weeks += 1

    recent_scores = [s["score"] for s in sorted(completed, key=lambda x: x["date"])[-7:] if s["score"] is not None]
    measurements = db.list_measurements(uid)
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
    stats["badges"] = [dict(b, unlocked=(b["id"] in unlocked)) for b in scoring.badges_for(lang)]
    stats["unlocked_badge_ids"] = sorted(unlocked)
    return stats


@app.get("/api/stats")
def get_stats(auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    return _stats(auth["user"]["id"], lang)


# ---------------------------------------------------------------- 围度/体重

@app.get("/api/measurements")
def get_measurements(auth: dict = Depends(get_auth)):
    return {"measurements": db.list_measurements(auth["user"]["id"])}


@app.post("/api/measurements")
def post_measurement(payload: dict = Body(...), auth: dict = Depends(get_auth), lang: str = Depends(get_lang)):
    d = payload.get("date") or _today().isoformat()
    try:
        date.fromisoformat(d)
    except ValueError:
        raise _err(400, lang, "date 格式应为 YYYY-MM-DD", "date must be formatted as YYYY-MM-DD")
    w = payload.get("weight_kg")
    wa = payload.get("waist_cm")
    try:
        w = float(w) if w not in (None, "") else None
        wa = float(wa) if wa not in (None, "") else None
    except (TypeError, ValueError):
        raise _err(400, lang, "weight_kg / waist_cm 必须是数字", "weight_kg / waist_cm must be numbers")
    if w is None and wa is None:
        raise _err(400, lang, "体重和腰围至少填一项", "Enter at least weight or waist")
    return db.upsert_measurement(auth["user"]["id"], d, w, wa, payload.get("note"))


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