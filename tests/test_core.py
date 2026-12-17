# -*- coding: utf-8 -*-
import os
import sys
from datetime import date, timedelta

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import plans  # noqa: E402

MONDAY = date(2026, 1, 5)


def test_schedule_shape_and_progression():
    spec = plans.new_spec("beginner", 3, MONDAY)
    days = plans.build_schedule(spec)
    assert days[0]["date"] == "2026-01-05"
    assert len(days) == 8 * 7
    for w in range(1, 9):
        wd = [d for d in days if d["week"] == w and d["is_training"]]
        assert len(wd) == 3, "每周 3 个训练日"
        assert all(d["items"] for d in wd)
        assert all(len(d["items"]) == 3 for d in wd)

    def target(week, ex):
        for d in days:
            if d["week"] == week and d["is_training"]:
                for it in d["items"]:
                    if it["exercise_id"] == ex:
                        return it
        return None

    assert target(4, "crunch")["target"] > target(1, "crunch")["target"]
    assert target(4, "crunch")["sets"] == target(1, "crunch")["sets"] + 1
    assert target(6, "crunch")["target"] > target(3, "crunch")["target"]
    # 第 8 周减量 + 平板测试
    assert target(8, "crunch")["target"] < target(7, "crunch")["target"]
    assert "测试" in (target(8, "plank")["note"] or "")
    # 每个训练日动作不重复
    for d in days:
        if d["is_training"]:
            ids = [i["exercise_id"] for i in d["items"]]
            assert len(ids) == len(set(ids))


@pytest.mark.parametrize("dpw", [3, 4, 5])
def test_days_per_week(dpw):
    spec = plans.new_spec("intermediate", dpw, MONDAY)
    days = plans.build_schedule(spec)
    wk1 = [d for d in days if d["week"] == 1 and d["is_training"]]
    assert len(wk1) == dpw
    assert all(d["weekday"] in plans.TRAINING_WEEKDAYS[dpw] for d in wk1)


def test_start_midweek_skips_past_days():
    spec = plans.new_spec("beginner", 3, date(2026, 1, 8))  # 周四
    days = plans.build_schedule(spec)
    assert days[0]["date"] == "2026-01-08"
    assert all(d["date"] >= "2026-01-08" for d in days)


def test_override_scales_targets():
    spec = plans.new_spec("beginner", 3, MONDAY)
    base = {(d["week"], i["exercise_id"]): i["target"]
            for d in plans.build_schedule(spec) if d["week"] == 3
            for i in d["items"]}
    spec["overrides"]["3"] = {"mult": 0.85, "set_delta": 0, "action": "回退巩固", "reason": "test"}
    scaled = {(d["week"], i["exercise_id"]): i["target"]
              for d in plans.build_schedule(spec) if d["week"] == 3
              for i in d["items"]}
    assert scaled[(3, "crunch")] < base[(3, "crunch")]


def _complete_week(spec, week, score, skip=0):
    days = [d for d in plans.build_schedule(spec) if d["week"] == week and d["is_training"]]
    out = []
    for i, d in enumerate(days):
        if i < skip:
            continue
        out.append({"date": d["date"], "completed": True, "score": score,
                    "items": [{"exercise_id": it["exercise_id"], "score": score} for it in d["items"]]})
    return out


def test_review_full_week_high_score_gets_volume_up():
    spec = plans.new_spec("beginner", 3, MONDAY)
    sessions = _complete_week(spec, 1, 92)
    today = MONDAY + timedelta(days=14)  # 第 3 周周一
    new = plans.review_elapsed_weeks(spec, sessions, today)
    assert [r["week"] for r in new] == [1, 2]
    r1 = spec["reviews"]["1"]
    assert r1["completion"] == 1.0 and r1["avg_score"] == 92.0
    assert spec["overrides"]["2"]["mult"] == 1.15
    assert r1["decision"]["action"] == "超额完成，加量"


def test_review_low_score_or_low_completion_steps_back():
    spec = plans.new_spec("beginner", 3, MONDAY)
    sessions = _complete_week(spec, 1, 65)          # 全勤但动作分低
    today = MONDAY + timedelta(days=7)
    plans.review_elapsed_weeks(spec, sessions, today)
    assert spec["reviews"]["1"]["decision"]["action"] == "降量打磨动作"
    assert spec["overrides"]["2"]["mult"] == 0.85

    spec2 = plans.new_spec("beginner", 3, MONDAY)
    sessions2 = _complete_week(spec2, 1, 95, skip=2)  # 只完成 1/3
    plans.review_elapsed_weeks(spec2, sessions2, today)
    assert spec2["reviews"]["1"]["decision"]["action"] == "回退巩固"
    assert spec2["overrides"]["2"]["mult"] == 0.85
    # 再复盘不会重复产生记录
    again = plans.review_elapsed_weeks(spec2, sessions2, today)
    assert again == []


def test_review_marks_weak_exercise():
    spec = plans.new_spec("beginner", 3, MONDAY)
    days = [d for d in plans.build_schedule(spec) if d["week"] == 1 and d["is_training"]]
    sessions = []
    for d in days:
        sessions.append({"date": d["date"], "completed": True, "score": 80,
                         "items": [{"exercise_id": it["exercise_id"],
                                    "score": 60 if it["exercise_id"] == "plank" else 88} for it in d["items"]]})
    plans.review_elapsed_weeks(spec, sessions, MONDAY + timedelta(days=7))
    weak = spec["reviews"]["1"]["weak"]
    assert [w["exercise_id"] for w in weak] == ["plank"]


def test_attach_status():
    spec = plans.new_spec("beginner", 3, MONDAY)
    days = plans.build_schedule(spec)
    sessions = [{"date": "2026-01-05", "completed": True, "score": 88}]
    plans.attach_status(days, sessions, "2026-01-07")
    st = {d["date"]: d["status"] for d in days[:5]}
    assert st["2026-01-05"] == "done"
    assert st["2026-01-07"] == "today"
    assert st["2026-01-06"] == "rest"  # 周二恢复日（过去）
    assert st["2026-01-08"] == "rest"  # 周四恢复日
    assert st["2026-01-09"] == "upcoming"  # 周五训练日


def test_grades():
    from app import scoring
    assert [scoring.grade(x) for x in (96, 91, 81, 71, 61, 10)] == ["S", "A", "B", "C", "D", "F"]
    assert scoring.calc_streak(["2026-01-05", "2026-01-06"], date(2026, 1, 6)) == 2
    assert scoring.calc_streak(["2026-01-05", "2026-01-06"], date(2026, 1, 7)) == 2
    assert scoring.longest_streak(["2026-01-01", "2026-01-02", "2026-01-05"]) == 2

def test_en_localization_of_schedule_and_review():
    from app import i18n
    assert i18n.norm("en-US") == "en" and i18n.norm("zh-CN") == "zh" and i18n.norm(None) == "zh"
    assert i18n.tr("en", "中文", "English") == "English" and i18n.tr("zh", "中文", "English") == "中文"

    spec = plans.new_spec("beginner", 3, MONDAY)
    days_en = plans.build_schedule(spec, "en")
    days_zh = plans.build_schedule(spec)
    assert days_en[0]["title"] == "Core front chain · Training day"
    assert days_en[0]["is_training"] and days_en[0]["items"][0]["name"] == "Crunch"
    assert days_zh[0]["items"][0]["name"] == "卷腹"
    assert days_en[0]["phase"] == "Base adaptation" and days_zh[0]["phase"] == "基础适应"
    rest_en = next(d for d in days_en if not d["is_training"])
    assert rest_en["title"] == "Rest day" and "stretch" in rest_en["note"]

    # 复盘结论按语言重建
    sessions = _complete_week(spec, 1, 65)
    plans.review_elapsed_weeks(spec, sessions, MONDAY + timedelta(days=7))
    rec = spec["reviews"]["1"]
    en = plans.localize_review(rec, "en")
    assert en["decision"]["action"] == "Trim volume, polish form"
    assert "average form score 65.0" in en["decision"]["reason"]
    assert rec["decision"]["action"] == "降量打磨动作"      # 原记录仍是中文
    assert plans.localize_review(rec, "zh") is rec
    # 英文 schedule 里的 override 文案也是英文
    days_en2 = plans.build_schedule(spec, "en")
    wk2 = next(d for d in days_en2 if d["week"] == 2 and d["is_training"])
    assert wk2["override"]["action"] == "Trim volume, polish form"
    assert "cut 15%" in wk2["note"]

    # 弱项动作名按语言输出
    spec2 = plans.new_spec("beginner", 3, MONDAY)
    d1 = [d for d in plans.build_schedule(spec2) if d["week"] == 1 and d["is_training"]]
    sess = [{"date": d["date"], "completed": True, "score": 80,
             "items": [{"exercise_id": it["exercise_id"], "score": 60 if it["exercise_id"] == "plank" else 88} for it in d["items"]]} for d in d1]
    plans.review_elapsed_weeks(spec2, sess, MONDAY + timedelta(days=7))
    en2 = plans.localize_review(spec2["reviews"]["1"], "en")
    assert en2["weak"][0]["name"] == "Plank"
    assert "weak points: Plank" in en2["decision"]["reason"]


def test_catalog_and_badges_bilingual():
    from app import scoring
    from app.exercises import public_catalog
    en = public_catalog("en"); zh = public_catalog("zh")
    assert en["exercises"][0]["name"] == "Crunch" and zh["exercises"][0]["name"] == "卷腹"
    assert en["exercises"][0]["cues"] == [c for c in en["exercises"][0]["cues"] if c.isascii()]
    # analyzer 提示语也本地化，且阈值数值不变
    w_en = en["exercises"][0]["analyzer"]["rules"][0]["warn"]
    w_zh = zh["exercises"][0]["analyzer"]["rules"][0]["warn"]
    assert w_en != w_zh and w_en.isascii() and not w_zh.isascii()
    assert en["exercises"][0]["analyzer"]["rom"]["penalty"] == zh["exercises"][0]["analyzer"]["rom"]["penalty"]
    assert en["exercises"][0]["analyzer"]["up"] == zh["exercises"][0]["analyzer"]["up"]
    # 平板与登山跑的关键词
    for item in en["exercises"]:
        for k in ("name", "muscles", "camera", "summary"):
            assert item[k].isascii(), (item["id"], k, item[k])
        assert all(c.isascii() for c in item["cues"] + item["mistakes"])
    b_en = scoring.badges_for("en"); b_zh = scoring.badges_for("zh")
    assert len(b_en) == len(b_zh) == 12
    assert b_en[0]["name"] == "First Step" and b_zh[0]["name"] == "迈出第一步"
    assert all(b["desc"].isascii() for b in b_en)
