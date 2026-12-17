# -*- coding: utf-8 -*-
"""SQLite 存储（单用户本地应用，无账号体系）。"""
import json
import os
import sqlite3
import threading
from contextlib import contextmanager

DB_PATH = os.environ.get("ABFORGE_DB", "/data/abforge.db")
_LOCK = threading.RLock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL DEFAULT '训练者',
    level TEXT NOT NULL DEFAULT 'beginner',
    days_per_week INTEGER NOT NULL DEFAULT 3,
    height_cm REAL,
    updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS programs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    spec_json TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    source TEXT NOT NULL DEFAULT 'manual',
    plan_day TEXT,
    completed INTEGER NOT NULL DEFAULT 0,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    score REAL,
    reps INTEGER NOT NULL DEFAULT 0,
    hold_sec INTEGER NOT NULL DEFAULT 0,
    items_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_sessions_date ON sessions(date);
CREATE TABLE IF NOT EXISTS measurements (
    date TEXT PRIMARY KEY,
    weight_kg REAL,
    waist_cm REAL,
    note TEXT
);
"""


def init_db(path=None):
    global DB_PATH
    if path:
        DB_PATH = path
    d = os.path.dirname(DB_PATH)
    if d and not os.path.isdir(d):
        os.makedirs(d, exist_ok=True)
    with conn() as c:
        c.executescript(SCHEMA)
        c.execute("INSERT OR IGNORE INTO profile (id) VALUES (1)")


@contextmanager
def conn():
    with _LOCK:
        c = sqlite3.connect(DB_PATH, timeout=15)
        c.row_factory = sqlite3.Row
        try:
            yield c
            c.commit()
        except Exception:
            c.rollback()
            raise
        finally:
            c.close()


# ---------------------------------------------------------------- profile

def get_profile():
    with conn() as c:
        r = c.execute("SELECT * FROM profile WHERE id = 1").fetchone()
        return dict(r) if r else None


def update_profile(**kw):
    allowed = {"name", "level", "days_per_week", "height_cm"}
    sets, vals = [], []
    for k, v in kw.items():
        if k in allowed and v is not None:
            sets.append("%s = ?" % k)
            vals.append(v)
    if sets:
        with conn() as c:
            c.execute("UPDATE profile SET %s, updated_at = datetime('now','localtime') WHERE id = 1" % ", ".join(sets), vals)
    return get_profile()


# ---------------------------------------------------------------- programs

def save_program(spec, activate=True):
    with conn() as c:
        if activate:
            c.execute("UPDATE programs SET active = 0")
        cur = c.execute("INSERT INTO programs (spec_json, active) VALUES (?, ?)",
                        (json.dumps(spec, ensure_ascii=False), 1 if activate else 0))
        return cur.lastrowid


def get_active_program():
    with conn() as c:
        r = c.execute("SELECT * FROM programs WHERE active = 1 ORDER BY id DESC LIMIT 1").fetchone()
        if not r:
            return None
        return {"id": r["id"], "created_at": r["created_at"], "spec": json.loads(r["spec_json"])}


def update_program_spec(pid, spec):
    with conn() as c:
        c.execute("UPDATE programs SET spec_json = ? WHERE id = ?",
                  (json.dumps(spec, ensure_ascii=False), pid))


# ---------------------------------------------------------------- sessions

def insert_session(date_str, source, plan_day, completed, duration_sec, score, reps, hold_sec, items):
    with conn() as c:
        cur = c.execute(
            "INSERT INTO sessions (date, source, plan_day, completed, duration_sec, score, reps, hold_sec, items_json) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (date_str, source, plan_day, 1 if completed else 0, int(duration_sec or 0), score,
             int(reps or 0), int(hold_sec or 0), json.dumps(items, ensure_ascii=False)))
        return cur.lastrowid


def list_sessions(limit=None, date_from=None):
    q = "SELECT * FROM sessions ORDER BY date DESC, id DESC"
    args = []
    if date_from:
        q = "SELECT * FROM sessions WHERE date >= ? ORDER BY date DESC, id DESC"
        args.append(date_from)
    if limit:
        q += " LIMIT ?"
        args.append(int(limit))
    with conn() as c:
        rows = c.execute(q, args).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["completed"] = bool(d["completed"])
        d["items"] = json.loads(d.pop("items_json") or "[]")
        out.append(d)
    return out


# ---------------------------------------------------------------- measurements

def upsert_measurement(date_str, weight_kg, waist_cm, note=None):
    with conn() as c:
        row = c.execute("SELECT * FROM measurements WHERE date = ?", (date_str,)).fetchone()
        w = weight_kg if weight_kg is not None else (row["weight_kg"] if row else None)
        wa = waist_cm if waist_cm is not None else (row["waist_cm"] if row else None)
        c.execute(
            "INSERT INTO measurements (date, weight_kg, waist_cm, note) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(date) DO UPDATE SET weight_kg = excluded.weight_kg, waist_cm = excluded.waist_cm, "
            "note = COALESCE(excluded.note, measurements.note)",
            (date_str, w, wa, note))
    return {"date": date_str, "weight_kg": w, "waist_cm": wa, "note": note}


def list_measurements(limit=None):
    q = "SELECT * FROM measurements ORDER BY date ASC"
    args = []
    if limit:
        q = "SELECT * FROM (SELECT * FROM measurements ORDER BY date DESC LIMIT ?) ORDER BY date ASC"
        args.append(int(limit))
    with conn() as c:
        return [dict(r) for r in c.execute(q, args).fetchall()]