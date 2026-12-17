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


def test_meta_has_exercises(client):
    r = client.get("/api/meta")
    assert r.status_code == 200
    ids = {e["id"] for e in r.json()["exercises"]}
    assert {"crunch", "situp", "leg_raise", "mountain_climber", "plank"} <= ids


def test_plan_generate_and_today(client):
    r = client.post("/api/plan/generate", json={"level": "intermediate", "days_per_week": 4})
    assert r.status_code == 200
    data = r.json()
    assert data["program"]["level"] == "intermediate"
    assert len(data["schedule"]) >= 8 * 7 - 6
    assert data["current_week"] == 1

    t = client.get("/api/today").json()
    assert t["streak"] == 0
    assert t["today_day"] is not None


def test_bad_plan_input(client):
    assert client.post("/api/plan/generate", json={"level": "pro", "days_per_week": 3}).status_code in (200, 400)
    r = client.put("/api/profile", json={"days_per_week": 9})
    assert r.status_code == 400
    r = client.put("/api/profile", json={"level": "god"})
    assert r.status_code == 400


def test_session_flow_and_stats(client):
    client.post("/api/plan/generate", json={"level": "beginner", "days_per_week": 3})
    t = client.get("/api/today").json()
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
    r = client.post("/api/sessions", json=payload)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["session"]["completed"] is True
    assert d["session"]["score"] is not None and d["session"]["grade"] in "SABCD"
    assert d["streak"] == 1
    assert any(b["id"] == "first_session" for b in d["new_badges"])

    stats = client.get("/api/stats").json()
    assert stats["total_sessions"] == 1
    assert stats["streak"] == 1
    assert len(stats["heatmap"]) == 84
    assert stats["heatmap"][-1]["completed"] is True
    assert stats["per_exercise"]
    unlocked = {b["id"] for b in stats["badges"] if b["unlocked"]}
    assert "first_session" in unlocked


def test_session_validation(client):
    client.post("/api/plan/generate", json={"level": "beginner", "days_per_week": 3})
    assert client.post("/api/sessions", json={"items": []}).status_code == 400
    assert client.post("/api/sessions", json={"items": [{"exercise_id": "nope", "sets": []}]}).status_code == 400


def test_measurements(client):
    r = client.post("/api/measurements", json={"weight_kg": 72.5, "waist_cm": 84})
    assert r.status_code == 200
    r = client.post("/api/measurements", json={"waist_cm": 82.5})
    assert r.status_code == 200
    ms = client.get("/api/measurements").json()["measurements"]
    assert len(ms) == 1 and ms[0]["weight_kg"] == 72.5 and ms[0]["waist_cm"] == 82.5
    assert client.post("/api/measurements", json={}).status_code == 400
    assert client.post("/api/measurements", json={"weight_kg": "abc"}).status_code == 400


def test_adapt_without_program(client):
    assert client.post("/api/plan/adapt").status_code == 404


def test_index_served(client):
    r = client.get("/")
    assert r.status_code == 200 and "AbForge" in r.text

def test_english_responses(client):
    h = {"X-Lang": "en"}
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
    t_en = client.get("/api/today", headers=h).json()
    t_zh = client.get("/api/today").json()
    assert t_en["today_day"]["title"] == t_zh["today_day"]["title"] or t_en["today_day"]["title"] != t_zh["today_day"]["title"]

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
    sess_zh = client.get("/api/sessions").json()["sessions"]
    assert sess_en[0]["items"][0]["name"] == "Crunch" and sess_zh[0]["items"][0]["name"] == "卷腹"
    st = client.get("/api/stats", headers=h).json()
    assert st["per_exercise"][0]["name"] == "Crunch"
    assert [b["name"] for b in st["badges"]][0] == "First Step"
    assert client.get("/api/stats").json()["per_exercise"][0]["name"] == "卷腹"

    # 错误信息也是英文
    e = client.post("/api/sessions", json={"items": []}, headers=h)
    assert e.status_code == 400 and e.json()["detail"] == "items must not be empty"
    assert client.post("/api/sessions", json={"items": []}).json()["detail"] == "items 不能为空"
