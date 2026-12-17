# -*- coding: utf-8 -*-
import os
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


@pytest.fixture()
def client(tmp_path):
    from app import db, main
    db.init_db(str(tmp_path / "test.db"))
    return TestClient(main.app)


@pytest.fixture()
def auth(client):
    """注册一个测试账号，返回带 Authorization 的请求头。"""
    r = client.post("/api/auth/register", json={"username": "tester", "password": "secret123"})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


# ---------------------------------------------------------------- 账号

def test_register_login_me_logout(client):
    r = client.post("/api/auth/register", json={"username": "Alice_01", "password": "secret123", "display_name": "Alice"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["user"]["username"] == "Alice_01" and d["user"]["display_name"] == "Alice"
    token = d["token"]
    h = {"Authorization": "Bearer " + token}

    me = client.get("/api/auth/me", headers=h)
    assert me.status_code == 200 and me.json()["user"]["username"] == "Alice_01"
    assert me.json()["profile"]["name"] == "Alice"

    # 重复用户名（大小写不敏感）→ 409
    assert client.post("/api/auth/register", json={"username": "alice_01", "password": "secret123"}).status_code == 409
    # 非法用户名 / 短密码
    assert client.post("/api/auth/register", json={"username": "a!", "password": "secret123"}).status_code == 400
    assert client.post("/api/auth/register", json={"username": "bob", "password": "123"}).status_code == 400

    # 登录（用户名大小写不敏感）
    r2 = client.post("/api/auth/login", json={"username": "alice_01", "password": "secret123"})
    assert r2.status_code == 200 and r2.json()["user"]["username"] == "Alice_01"
    # 错密码
    bad = client.post("/api/auth/login", json={"username": "alice_01", "password": "wrong-pass"})
    assert bad.status_code == 401

    # 登出后 token 失效
    assert client.post("/api/auth/logout", headers=h).status_code == 200
    assert client.get("/api/auth/me", headers=h).status_code == 401


def test_password_change_revokes_other_tokens(client):
    t1 = client.post("/api/auth/register", json={"username": "carol", "password": "secret123"}).json()["token"]
    t2 = client.post("/api/auth/login", json={"username": "carol", "password": "secret123"}).json()["token"]
    h1 = {"Authorization": "Bearer " + t1}
    h2 = {"Authorization": "Bearer " + t2}
    assert client.post("/api/auth/password", json={"old_password": "nope", "new_password": "newpass1"}, headers=h1).status_code == 400
    assert client.post("/api/auth/password", json={"old_password": "secret123", "new_password": "123"}, headers=h1).status_code == 400
    assert client.post("/api/auth/password", json={"old_password": "secret123", "new_password": "newpass1"}, headers=h1).status_code == 200
    # 当前 token 保留，其它 token 失效；旧密码不能登录，新密码可以
    assert client.get("/api/auth/me", headers=h1).status_code == 200
    assert client.get("/api/auth/me", headers=h2).status_code == 401
    assert client.post("/api/auth/login", json={"username": "carol", "password": "secret123"}).status_code == 401
    assert client.post("/api/auth/login", json={"username": "carol", "password": "newpass1"}).status_code == 200


def test_api_requires_login(client):
    for method, path, body in [
        ("get", "/api/today", None), ("get", "/api/profile", None), ("put", "/api/profile", {"level": "beginner"}),
        ("post", "/api/plan/generate", {}), ("get", "/api/plan/active", None), ("post", "/api/plan/adapt", None),
        ("get", "/api/sessions", None), ("post", "/api/sessions", {"items": [{"exercise_id": "crunch", "sets": []}]}),
        ("get", "/api/stats", None), ("get", "/api/measurements", None), ("post", "/api/measurements", {"weight_kg": 70}),
        ("get", "/api/auth/me", None),
    ]:
        if method in ("post", "put"):
            r = getattr(client, method)(path, json=body)
        else:
            r = client.get(path)
        assert r.status_code == 401, (method, path, r.status_code)
        assert "登录" in r.json()["detail"]
    # 公开接口无需登录
    assert client.get("/api/meta").status_code == 200
    assert client.get("/api/health").status_code == 200
    # 无效 token 也算未登录
    assert client.get("/api/today", headers={"Authorization": "Bearer nope"}).status_code == 401
    # 英文错误信息
    r = client.get("/api/today", headers={"X-Lang": "en"})
    assert r.status_code == 401 and r.json()["detail"] == "Please sign in first"


def test_users_are_isolated(client, auth):
    h_bob = {"Authorization": "Bearer " + client.post("/api/auth/register", json={"username": "bob", "password": "secret123"}).json()["token"]}

    # alice 建计划 + 打卡 + 围度
    client.post("/api/plan/generate", json={"level": "intermediate", "days_per_week": 5}, headers=auth)
    day = client.get("/api/today", headers=auth).json()["today_day"]
    if day["is_training"]:
        payload = {"items": [{"exercise_id": "crunch", "sets": [{"reps": 20, "score": 90}]}],
                   "plan_day": day["key"], "source": "camera", "completed": True}
    else:
        payload = {"items": [{"exercise_id": "crunch", "sets": [{"reps": 20, "score": 90}]}],
                   "source": "follow", "completed": True}
    assert client.post("/api/sessions", json=payload, headers=auth).status_code == 200
    assert client.post("/api/measurements", json={"weight_kg": 70, "waist_cm": 80}, headers=auth).status_code == 200
    client.put("/api/profile", json={"name": "Alice", "level": "advanced", "days_per_week": 5}, headers=auth)

    # bob 什么都看不到
    assert client.get("/api/plan/active", headers=h_bob).json() == {"program": None}
    assert client.get("/api/sessions", headers=h_bob).json()["sessions"] == []
    st = client.get("/api/stats", headers=h_bob).json()
    assert st["total_sessions"] == 0 and st["streak"] == 0 and st["measurements"] == 0
    assert client.get("/api/measurements", headers=h_bob).json()["measurements"] == []
    assert client.get("/api/profile", headers=h_bob).json()["name"] == "bob"

    # alice 的数据还在
    assert client.get("/api/plan/active", headers=auth).json()["program"]["level"] == "intermediate"
    assert len(client.get("/api/sessions", headers=auth).json()["sessions"]) == 1
    assert client.get("/api/stats", headers=auth).json()["total_sessions"] == 1
    assert client.get("/api/profile", headers=auth).json()["name"] == "Alice"


def test_login_throttle(client):
    from app import auth as authlib
    client.post("/api/auth/register", json={"username": "dave", "password": "secret123"})
    for _ in range(authlib._MAX_FAILS):
        r = client.post("/api/auth/login", json={"username": "dave", "password": "bad-pass"})
        assert r.status_code == 401
    r = client.post("/api/auth/login", json={"username": "dave", "password": "secret123"})
    assert r.status_code == 429
    assert "尝试次数过多" in r.json()["detail"]


def test_legacy_single_user_db_is_migrated(tmp_path):
    import sqlite3
    from app import db
    path = str(tmp_path / "legacy.db")
    c = sqlite3.connect(path)
    c.executescript("""
    CREATE TABLE profile (id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT, level TEXT, days_per_week INTEGER, height_cm REAL, updated_at TEXT);
    INSERT INTO profile (id, name) VALUES (1, 'old');
    CREATE TABLE programs (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, spec_json TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, created_at TEXT, source TEXT, plan_day TEXT, completed INTEGER, duration_sec INTEGER, score REAL, reps INTEGER, hold_sec INTEGER, items_json TEXT);
    CREATE TABLE measurements (date TEXT PRIMARY KEY, weight_kg REAL, waist_cm REAL, note TEXT);
    """)
    c.commit()
    c.close()
    db.init_db(path)
    # 新表可用，旧表改名为 *_legacy
    with db.conn() as conn:
        names = {r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    assert {"users", "auth_tokens", "profiles", "programs", "sessions", "measurements"} <= names
    assert "profile_legacy" in names
    u = db.create_user("fresh", "x", "")
    assert db.get_profile(u["id"])["name"] == "fresh"
    db.init_db(path)  # 幂等
    assert db.get_user_by_username("fresh")["id"] == u["id"]


# ---------------------------------------------------------------- 业务

def test_meta_has_exercises(client):
    r = client.get("/api/meta")
    assert r.status_code == 200
    ids = {e["id"] for e in r.json()["exercises"]}
    assert {"crunch", "situp", "leg_raise", "mountain_climber", "plank"} <= ids


def test_plan_generate_and_today(client, auth):
    r = client.post("/api/plan/generate", json={"level": "intermediate", "days_per_week": 4}, headers=auth)
    assert r.status_code == 200
    data = r.json()
    assert data["program"]["level"] == "intermediate"
    assert len(data["schedule"]) >= 8 * 7 - 6
    assert data["current_week"] == 1

    t = client.get("/api/today", headers=auth).json()
    assert t["streak"] == 0
    assert t["today_day"] is not None


def test_bad_plan_input(client, auth):
    r = client.post("/api/plan/generate", json={"level": "pro", "days_per_week": 3}, headers=auth)
    assert r.status_code == 400
    r = client.put("/api/profile", json={"days_per_week": 9}, headers=auth)
    assert r.status_code == 400
    r = client.put("/api/profile", json={"level": "god"}, headers=auth)
    assert r.status_code == 400


def test_session_flow_and_stats(client, auth):
    client.post("/api/plan/generate", json={"level": "beginner", "days_per_week": 3}, headers=auth)
    t = client.get("/api/today", headers=auth).json()
    day = t["today_day"]
    if day["is_training"]:
        items = []
        for it in day["items"]:
            if it["kind"] == "hold":
                sets = [{"hold_sec": 25, "score": 86, "cues": []}] * it["sets"]
            else:
                sets = [{"reps": it["target"], "score": 90, "cues": ["幅度不够"]}] * it["sets"]
            items.append({"exercise_id": it["exercise_id"], "target": it["target"], "sets": sets})
        payload = {"items": items, "plan_day": day["key"], "source": "camera", "duration_sec": 600}
    else:
        payload = {"items": [{"exercise_id": "crunch", "sets": [{"reps": 20, "score": 88}]}],
                   "source": "follow", "duration_sec": 300, "completed": True}
    r = client.post("/api/sessions", json=payload, headers=auth)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["session"]["completed"] is True
    assert d["session"]["score"] is not None and d["session"]["grade"] in "SABCD"
    assert d["streak"] == 1
    assert any(b["id"] == "first_session" for b in d["new_badges"])

    stats = client.get("/api/stats", headers=auth).json()
    assert stats["total_sessions"] == 1
    assert stats["streak"] == 1
    assert len(stats["heatmap"]) == 84
    assert stats["heatmap"][-1]["completed"] is True
    assert stats["per_exercise"]
    unlocked = {b["id"] for b in stats["badges"] if b["unlocked"]}
    assert "first_session" in unlocked


def test_session_validation(client, auth):
    client.post("/api/plan/generate", json={"level": "beginner", "days_per_week": 3}, headers=auth)
    assert client.post("/api/sessions", json={"items": []}, headers=auth).status_code == 400
    assert client.post("/api/sessions", json={"items": [{"exercise_id": "nope", "sets": []}]}, headers=auth).status_code == 400


def test_measurements(client, auth):
    r = client.post("/api/measurements", json={"weight_kg": 72.5, "waist_cm": 84}, headers=auth)
    assert r.status_code == 200
    r = client.post("/api/measurements", json={"waist_cm": 82.5}, headers=auth)
    assert r.status_code == 200
    ms = client.get("/api/measurements", headers=auth).json()["measurements"]
    assert len(ms) == 1 and ms[0]["weight_kg"] == 72.5 and ms[0]["waist_cm"] == 82.5
    assert client.post("/api/measurements", json={}, headers=auth).status_code == 400
    assert client.post("/api/measurements", json={"weight_kg": "abc"}, headers=auth).status_code == 400


def test_adapt_without_program(client, auth):
    assert client.post("/api/plan/adapt", headers=auth).status_code == 404


def test_index_served(client):
    r = client.get("/")
    assert r.status_code == 200 and "AbForge" in r.text


def test_english_responses(client, auth):
    h = dict(auth, **{"X-Lang": "en"})
    meta = client.get("/api/meta", headers=h).json()
    assert meta["lang"] == "en"
    assert meta["exercises"][0]["name"] == "Crunch"
    assert "Side-on camera" in meta["side_tip"]
    assert meta["levels"]["beginner"]["name"] == "Beginner"
    assert meta["week_plan"][0]["phase"] == "Base adaptation"
    # 查询参数 ?lang=en 与中文默认
    assert client.get("/api/meta?lang=en").json()["exercises"][0]["name"] == "Crunch"
    assert client.get("/api/meta").json()["exercises"][0]["name"] == "卷腹"

    # 生成计划：EN 请求头 → 日程 / 今日 / 恢复日都是英文
    r = client.post("/api/plan/generate", json={"level": "beginner", "days_per_week": 3}, headers=h)
    assert r.status_code == 200
    data = r.json()
    titles = " ".join(d["title"] for d in data["schedule"])
    assert "训练日" not in titles and "Rest day" in titles and "Training day" in titles
    items = [it for d in data["schedule"] for it in d["items"]]
    assert {"Crunch", "Plank"} <= {it["name"] for it in items}
    assert not any("\u4e00" <= ch <= "\u9fff" for it in items for ch in it["name"])

    # 保存打卡（EN）→ 徽章 / 动作名英文；历史与统计也按语言输出
    payload = {"items": [{"exercise_id": "crunch", "sets": [{"reps": 15, "score": 88}]}],
               "source": "camera", "completed": True, "duration_sec": 120}
    r = client.post("/api/sessions", json=payload, headers=h)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["session"]["items"][0]["name"] == "Crunch"
    assert any(b["name"] == "First Step" for b in d["new_badges"])
    assert all(b["desc"].isascii() for b in d["new_badges"])
    sess_en = client.get("/api/sessions", headers=h).json()["sessions"]
    sess_zh = client.get("/api/sessions", headers=auth).json()["sessions"]
    assert sess_en[0]["items"][0]["name"] == "Crunch" and sess_zh[0]["items"][0]["name"] == "卷腹"
    st = client.get("/api/stats", headers=h).json()
    assert st["per_exercise"][0]["name"] == "Crunch"
    assert [b["name"] for b in st["badges"]][0] == "First Step"
    assert client.get("/api/stats", headers=auth).json()["per_exercise"][0]["name"] == "卷腹"

    # 错误信息也是英文
    e = client.post("/api/sessions", json={"items": []}, headers=h)
    assert e.status_code == 400 and e.json()["detail"] == "items must not be empty"
    assert client.post("/api/sessions", json={"items": []}, headers=auth).json()["detail"] == "items 不能为空"
    # 账号接口英文错误
    e = client.post("/api/auth/register", json={"username": "x", "password": "secret123"}, headers={"X-Lang": "en"})
    assert e.status_code == 400 and e.json()["detail"].startswith("Username must be")