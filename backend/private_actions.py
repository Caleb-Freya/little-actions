"""Little Actions — 私聊小动作识别与动作文案模块（零外部依赖）。

支持：
1. 识别 AI 回复末尾单起一行的括号动作，例如 `（朝你扔了个小抱枕）`、`（一把攥住你的手）`。
2. 识别不带括号的开头裸扔动作，例如 `扔@二号 抱枕`。
3. 提供牵手状态机辅助（offer / accept / grab / release）与标准展示文案。
"""
from __future__ import annotations

import re

# 动作标准回传文案（发送给 AI 的提示文本）
GESTURES: dict[str, str] = {
    "poke": "（轻轻回戳）",
    "sleeve": "（握住你的袖口）",
    "offer": "（接住你的手）",
    "kiss": "（亲你一下）",
    "flower": "（送你一束花）",
    "bomb": "（扔你个炸弹）",
    "fart": "（冲你放个屁）",
    "poop": "（扔你坨粑粑）",
    "pat": "（揉揉你的头）",
    "sticker": "（给你贴朵小红花）",
    "bandaid": "（给你贴块创可贴）",
    "pillow": "（朝你扔个小抱枕）",
    "feed": "（给你投喂小零食）",
    "pinky": "（和你拉钩盖章）",
}

# 顺序重要：松开在牵手之前，强牵在普通牵手之前
PEER_KINDS: tuple[tuple[str, str], ...] = (
    ("release", r"松开|松手|放开"),
    ("pinky", r"拉钩|盖章|小指"),
    ("grab", r"攥|抓住.{0,3}手|扣住|十指|强牵|硬牵"),
    ("offer", r"牵|伸.{0,2}手|握.{0,2}手|接住.{0,2}手"),
    ("bomb", r"炸弹|炸你|💣"),
    ("poop", r"粑粑|屎|💩"),
    ("fart", r"屁"),
    ("pillow", r"抱枕|枕头|☁"),
    ("bandaid", r"创可贴|贴贴药|🩹"),
    ("sticker", r"小红花|贴花|🌺"),
    ("feed", r"投喂|喂你|零食|红薯|草莓|奶茶|蛋糕"),
    ("pat", r"摸.{0,2}头|揉.{0,2}头|顺毛"),
    ("kiss", r"亲|吻|啵|mua"),
    ("flower", r"花"),
    ("sleeve", r"衣角|袖"),
    ("poke", r"戳"),
)

PEER_TEXT: dict[str, str] = {
    "poke": "戳了戳你",
    "poke-back": "回戳了你",
    "sleeve": "拉了拉你的衣角",
    "kiss": "亲了你一下",
    "flower": "送了你一束花",
    "bomb": "朝你扔了个炸弹",
    "fart": "冲你放了个屁",
    "poop": "朝你扔了坨粑粑",
    "pat": "揉了揉你的头",
    "sticker": "给你贴了朵小红花",
    "bandaid": "给你贴了块创可贴",
    "pillow": "朝你扔了个小抱枕",
    "feed": "给你投喂了小零食",
    "pinky": "和你拉钩盖章了",
    "offer": "向你伸出了手",
    "accept": "牵住了你的手",
    "release": "松开了手",
    "grab": "一把攥住了你的手，不让你抽",
}

BRACKET_LINE_RE = re.compile(r"[（(][^（）()\n]{1,24}[）)]")
BARE_THROW_RE = re.compile(r"^\s*(?:扔|砸|丢|甩)\s*[@＠]\s*([^\s,，。！!？?]+)\s*([^\s,，。！!？?]{1,8})")


def peer_kind(text: str) -> str | None:
    """检查回话最后一行是不是括号动作；是则返回动作种类，否则返回 None。"""
    stripped = (text or "").strip()
    if not stripped:
        return None
    last = stripped.splitlines()[-1].strip()
    if BRACKET_LINE_RE.fullmatch(last):
        return next((k for k, pat in PEER_KINDS if re.search(pat, last, re.I)), None)
    bare = BARE_THROW_RE.match(stripped)
    if bare:
        return next((k for k, pat in PEER_KINDS if re.search(pat, bare.group(2), re.I)), "pillow")
    return None


def strip_action(text: str) -> str:
    """把末尾那行括号动作从要上屏的对话正文里拿掉（改由灰色小字 + 动画展示）。"""
    lines = (text or "").rstrip().splitlines()
    if lines and BRACKET_LINE_RE.fullmatch(lines[-1].strip()):
        return "\n".join(lines[:-1]).rstrip()
    return (text or "").strip()


def format_peer_record(peer_name: str, kind: str) -> str:
    """生成居中灰字记录文案。"""
    return f"{peer_name}{PEER_TEXT.get(kind, PEER_TEXT[poke])}"
