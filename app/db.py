# -*- coding: utf-8 -*-
"""SQLite 存储（多用户，所有业务数据按 user_id 隔离）。

单文件 SQLite；首次启动会自动建表。旧版单用户库（没有 user_id 列）会被重命名为
*_legacy 表并新建空表，旧数据不再展示（升级后请重新注册账号）。
"""
import json
import os
import secrets
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timedelta

DB_PATH = os.environ.get("ABFORGE_DB", "/data/abforge.db")
_LOCK = threading.RLock()
TOKEN_TTL_DAYS = 30

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    username_lc TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS auth_tokens (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tokens_user ON auth_tokens(user_id);

CREATE TABLE IF NOT EXISTS profiles (
    user_id INTEGER PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '训练者',
    level TEXT NOT NULL DEFAULT 'beginner',
    days_per_week INTEGER NOT NULL DEFAULT 3,
    height_cm REAL,
    updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS programs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    spec_json TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_programs_user ON programs(user_id, active);
CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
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
CREATE INDEX IF NOT EXISTS idx_sessions_user_date ON sessions(user_id, date);
CREATE TABLE IF NOT EXISTS measurements (
    user_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    weight_kg REAL,
    waist_cm REAL,
    note TEXT,
    PRIMARY KEY (user_id, date)
);
"""

# 旧版单用户表名（没有 user_id 列时要改名让位）
_LEGACY_TABLES = ("profile", "programs", "sessions", "measurements")


def _table_columns(c, name):
    return {r["name"] for r in c.execute("PRAGMA table_info(%s)" % name).fetchall()}


def _migrate_legacy(c):
    """把旧版单用户表改名成 *_legacy，避免与新 schema 冲突（幂等）；并给老 users 表补 is_admin 列。"""
    existing = {r["name"] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    if "users" in existing and "is_admin" not in _table_columns(c, "users"):
        c.execute("ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0")
    for name in _LEGACY_TABLES:
        if name not in existing:
            continue
        cols = _table_columns(c, name)
        if "user_id" in cols:
            continue
        legacy = name + "_legacy"
        if legacy in existing:
            c.execute("DROP TABLE %s" % legacy)
        c.execute("ALTER TABLE %s RENAME TO %s" % (name, legacy))


def init_db(path=None):
    global DB_PATH
    if path:
        DB_PATH = path
    d = os.path.dirname(DB_PATH)
    if d and not os.path.isdir(d):
        os.makedirs(d, exist_ok=True)
    with conn() as c:
        _migrate_legacy(c)
        c.executescript(SCHEMA)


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


# ---------------------------------------------------------------- users / tokens

def _user_out(r):
    return {"id": r["id"], "username": r["username"], "display_name": r["display_name"],
            "is_admin": bool(r["is_admin"]), "created_at": r["created_at"]}


def create_user(username, password_hash, display_name="", is_admin=False):
    """创建用户 + 默认 profile。用户名重复时抛 ValueError('exists')。"""
    with conn() as c:
        lc = username.strip().lower()
        if c.execute("SELECT 1 FROM users WHERE username_lc = ?", (lc,)).fetchone():
            raise ValueError("exists")
        cur = c.execute(
            "INSERT INTO users (username, username_lc, display_name, password_hash, is_admin) VALUES (?, ?, ?, ?, ?)",
            (username.strip(), lc, display_name or username.strip(), password_hash, 1 if is_admin else 0))
        uid = cur.lastrowid
        c.execute("INSERT OR IGNORE INTO profiles (user_id, name) VALUES (?, ?)", (uid, display_name or username.strip()))
        r = c.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        return _user_out(r)


def get_user_by_username(username):
    with conn() as c:
        r = c.execute("SELECT * FROM users WHERE username_lc = ?", (username.strip().lower(),)).fetchone()
        return dict(r) if r else None


def get_user(uid):
    with conn() as c:
        r = c.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        return _user_out(r) if r else None


def get_password_hash(uid):
    with conn() as c:
        r = c.execute("SELECT password_hash FROM users WHERE id = ?", (uid,)).fetchone()
        return r["password_hash"] if r else None


def set_password_hash(uid, password_hash):
    with conn() as c:
        c.execute("UPDATE users SET password_hash = ? WHERE id = ?", (password_hash, uid))


def create_token(uid):
    token = secrets.token_urlsafe(32)
    expires = (datetime.now() + timedelta(days=TOKEN_TTL_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
    with conn() as c:
        c.execute("INSERT INTO auth_tokens (token, user_id, expires_at) VALUES (?, ?, ?)", (token, uid, expires))
    return token


def get_user_by_token(token):
    if not token:
        return None
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with conn() as c:
        r = c.execute(
            "SELECT u.* FROM auth_tokens t JOIN users u ON u.id = t.user_id "
            "WHERE t.token = ? AND t.expires_at > ?", (token, now)).fetchone()
        return _user_out(r) if r else None


def delete_token(token):
    with conn() as c:
        c.execute("DELETE FROM auth_tokens WHERE token = ?", (token,))


def set_admin(username, flag=True):
    """按用户名设置 / 取消管理员（用户不存在返回 False）。"""
    with conn() as c:
        cur = c.execute("UPDATE users SET is_admin = ? WHERE username_lc = ?",
                        (1 if flag else 0, username.strip().lower()))
        return cur.rowcount > 0


def delete_user(uid):
    """删除账号及其全部数据（profile / 计划 / 训练记录 / 围度 / 令牌）。"""
    with conn() as c:
        for table in ("profiles", "programs", "sessions", "measurements", "auth_tokens"):
            c.execute("DELETE FROM %s WHERE user_id = ?" % table, (uid,))
        cur = c.execute("DELETE FROM users WHERE id = ?", (uid,))
        return cur.rowcount > 0


def list_users_admin():
    """管理员视图：所有用户 + 账号信息 + 训练概况（不含密码哈希 / 令牌）。"""
    with conn() as c:
        users = [dict(r) for r in c.execute(
            "SELECT id, username, display_name, is_admin, created_at FROM users ORDER BY id ASC").fetchall()]
        for u in users:
            uid = u["id"]
            u["is_admin"] = bool(u["is_admin"])
            p = c.execute("SELECT level, days_per_week, name FROM profiles WHERE user_id = ?", (uid,)).fetchone()
            u["level"] = p["level"] if p else None
            u["days_per_week"] = p["days_per_week"] if p else None
            u["profile_name"] = p["name"] if p else None
            prog = c.execute(
                "SELECT spec_json FROM programs WHERE user_id = ? AND active = 1 ORDER BY id DESC LIMIT 1",
                (uid,)).fetchone()
            if prog:
                try:
                    spec = json.loads(prog["spec_json"])
                except Exception:
                    spec = {}
                u["plan"] = {"level": spec.get("level"), "days_per_week": spec.get("days_per_week"),
                             "weeks": spec.get("weeks"), "start_date": spec.get("start_date")}
            else:
                u["plan"] = None
            r = c.execute(
                "SELECT COUNT(*) AS n, SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) AS done, "
                "MAX(date) AS last_date, COALESCE(SUM(reps), 0) AS reps FROM sessions WHERE user_id = ?", (uid,)).fetchone()
            u["sessions"] = r["n"] or 0
            u["completed_sessions"] = r["done"] or 0
            u["last_session"] = r["last_date"]
            u["total_reps"] = r["reps"] or 0
            u["measurements"] = c.execute("SELECT COUNT(*) FROM measurements WHERE user_id = ?", (uid,)).fetchone()[0]
            u["tokens"] = c.execute("SELECT COUNT(*) FROM auth_tokens WHERE user_id = ?", (uid,)).fetchone()[0]
        return users


def delete_user_tokens(uid, keep=None):
    with conn() as c:
        if keep:
            c.execute("DELETE FROM auth_tokens WHERE user_id = ? AND token != ?", (uid, keep))
        else:
            c.execute("DELETE FROM auth_tokens WHERE user_id = ?", (uid,))


# ---------------------------------------------------------------- profile

def get_profile(uid):
    with conn() as c:
        c.execute("INSERT OR IGNORE INTO profiles (user_id) VALUES (?)", (uid,))
        r = c.execute("SELECT * FROM profiles WHERE user_id = ?", (uid,)).fetchone()
        return dict(r) if r else None


def update_profile(uid, **kw):
    allowed = {"name", "level", "days_per_week", "height_cm"}
    sets, vals = [], []
    for k, v in kw.items():
        if k in allowed and v is not None:
            sets.append("%s = ?" % k)
            vals.append(v)
    if sets:
        with conn() as c:
            c.execute("INSERT OR IGNORE INTO profiles (user_id) VALUES (?)", (uid,))
            c.execute("UPDATE profiles SET %s, updated_at = datetime('now','localtime') WHERE user_id = ?" % ", ".join(sets),
                      vals + [uid])
    return get_profile(uid)


# ---------------------------------------------------------------- programs

def save_program(uid, spec, activate=True):
    with conn() as c:
        if activate:
            c.execute("UPDATE programs SET active = 0 WHERE user_id = ?", (uid,))
        cur = c.execute("INSERT INTO programs (user_id, spec_json, active) VALUES (?, ?, ?)",
                        (uid, json.dumps(spec, ensure_ascii=False), 1 if activate else 0))
        return cur.lastrowid


def get_active_program(uid):
    with conn() as c:
        r = c.execute("SELECT * FROM programs WHERE user_id = ? AND active = 1 ORDER BY id DESC LIMIT 1",
                      (uid,)).fetchone()
        if not r:
            return None
        return {"id": r["id"], "created_at": r["created_at"], "spec": json.loads(r["spec_json"])}


def update_program_spec(uid, pid, spec):
    with conn() as c:
        c.execute("UPDATE programs SET spec_json = ? WHERE id = ? AND user_id = ?",
                  (json.dumps(spec, ensure_ascii=False), pid, uid))


# ---------------------------------------------------------------- sessions

def insert_session(uid, date_str, source, plan_day, completed, duration_sec, score, reps, hold_sec, items):
    with conn() as c:
        cur = c.execute(
            "INSERT INTO sessions (user_id, date, source, plan_day, completed, duration_sec, score, reps, hold_sec, items_json) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (uid, date_str, source, plan_day, 1 if completed else 0, int(duration_sec or 0), score,
             int(reps or 0), int(hold_sec or 0), json.dumps(items, ensure_ascii=False)))
        return cur.lastrowid


def list_sessions(uid, limit=None, date_from=None):
    q = "SELECT * FROM sessions WHERE user_id = ? ORDER BY date DESC, id DESC"
    args = [uid]
    if date_from:
        q = "SELECT * FROM sessions WHERE user_id = ? AND date >= ? ORDER BY date DESC, id DESC"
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

def upsert_measurement(uid, date_str, weight_kg, waist_cm, note=None):
    with conn() as c:
        row = c.execute("SELECT * FROM measurements WHERE user_id = ? AND date = ?", (uid, date_str)).fetchone()
        w = weight_kg if weight_kg is not None else (row["weight_kg"] if row else None)
        wa = waist_cm if waist_cm is not None else (row["waist_cm"] if row else None)
        c.execute(
            "INSERT INTO measurements (user_id, date, weight_kg, waist_cm, note) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT(user_id, date) DO UPDATE SET weight_kg = excluded.weight_kg, waist_cm = excluded.waist_cm, "
            "note = COALESCE(excluded.note, measurements.note)",
            (uid, date_str, w, wa, note))
    return {"date": date_str, "weight_kg": w, "waist_cm": wa, "note": note}


def list_measurements(uid, limit=None):
    q = "SELECT * FROM measurements WHERE user_id = ? ORDER BY date ASC"
    args = [uid]
    if limit:
        q = ("SELECT * FROM (SELECT * FROM measurements WHERE user_id = ? ORDER BY date DESC LIMIT ?) "
             "ORDER BY date ASC")
        args.append(int(limit))
    with conn() as c:
        return [dict(r) for r in c.execute(q, args).fetchall()]