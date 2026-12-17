# -*- coding: utf-8 -*-
"""账号相关的纯函数：密码哈希 / 校验、用户名规则、登录失败限流。"""
import base64
import hashlib
import hmac
import os
import re
import threading
import time

_ITER = 200_000
USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")
PW_MIN, PW_MAX = 6, 128


def hash_password(password):
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, _ITER)
    return "pbkdf2_sha256$%d$%s$%s" % (
        _ITER, base64.b64encode(salt).decode("ascii"), base64.b64encode(dk).decode("ascii"))


def verify_password(password, stored):
    try:
        algo, iters, salt_b64, dk_b64 = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, int(iters))
        return hmac.compare_digest(dk, base64.b64decode(dk_b64))
    except Exception:
        return False


def valid_username(u):
    return isinstance(u, str) and bool(USERNAME_RE.match(u.strip()))


def valid_password(p):
    return isinstance(p, str) and PW_MIN <= len(p) <= PW_MAX


# ---------------------------------------------------------------- 登录失败限流（内存级，按用户名）
_MAX_FAILS = 12
_WINDOW_SEC = 600
_fails = {}
_fail_lock = threading.Lock()


def login_blocked(username, now=None):
    now = time.time() if now is None else now
    key = (username or "").strip().lower()
    with _fail_lock:
        arr = [t for t in _fails.get(key, []) if now - t < _WINDOW_SEC]
        _fails[key] = arr
        return len(arr) >= _MAX_FAILS


def note_login_fail(username, now=None):
    now = time.time() if now is None else now
    key = (username or "").strip().lower()
    with _fail_lock:
        arr = [t for t in _fails.get(key, []) if now - t < _WINDOW_SEC]
        arr.append(now)
        _fails[key] = arr


def clear_login_fails(username):
    with _fail_lock:
        _fails.pop((username or "").strip().lower(), None)