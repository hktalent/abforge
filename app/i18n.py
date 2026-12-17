# -*- coding: utf-8 -*-
"""极简双语支持：zh（默认）/ en。

约定：接口通过请求头 `X-Lang` 或查询参数 `?lang=en` 选择语言；
数据库里始终保存中文原文（动作名、复盘理由等），在接口出口处按语言本地化。
"""


def norm(lang):
    """把任意输入归一化成 'zh' 或 'en'。"""
    return "en" if str(lang or "").strip().lower().startswith("en") else "zh"


def tr(lang, zh, en):
    """按语言二选一返回。"""
    return en if norm(lang) == "en" else zh