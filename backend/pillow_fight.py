"""Little Actions — 群聊枕头大赛规则引擎（零外部依赖）。

核心规则：
1. 房主（默认一号）发「枕头大赛」开局，叫醒所有 AI 成员报到（挑衅/报到 ≤12 字）。
2. 动作广播为独立 gesture 事件，不打断正常群聊轮次。
3. 游戏内 AI 收到动作后节流合并叫醒，支持括号动作（如 `（扔@二号 抱枕）`）和无括号裸扔（`扔@二号 抱枕`）。
4. 每个 AI 每局最多扔 5 下；AI 互扔链最多 2 层（房主新扔重置链深度）。
5. 房主发「散场」或 10 分钟无人扔动作 → 自动结束并输出一行战报。
"""
from __future__ import annotations

import re
import threading
import time
import uuid
from typing import Callable

from private_actions import PEER_KINDS

DEFAULT_HOST = "user1"
DEFAULT_PLAYERS = ("bot2", "bot3", "bot4")
DEFAULT_DISPLAY_NAME = {
    "user1": "一号",
    "bot2": "二号",
    "bot3": "三号",
    "bot4": "四号",
}
DEFAULT_ALIASES = {
    "user1": ("一号", "1号", "user1"),
    "bot2": ("二号", "2号", "bot2"),
    "bot3": ("三号", "3号", "bot3"),
    "bot4": ("四号", "4号", "bot4"),
}

GESTURE_TEMPLATES = {
    "pillow": "{src}朝{dst}扔了个小抱枕",
    "poke": "{src}戳了戳{dst}",
    "sleeve": "{src}拉了拉{dst}的衣角",
    "kiss": "{src}亲了{dst}一下",
    "flower": "{src}送了{dst}一束花",
    "bomb": "{src}朝{dst}扔了个炸弹",
    "fart": "{src}冲{dst}放了个屁",
    "poop": "{src}朝{dst}扔了一坨粑粑",
    "pat": "{src}揉了揉{dst}的头",
    "sticker": "{src}给{dst}贴了朵小红花",
    "bandaid": "{src}给{dst}贴了块创可贴",
    "feed": "{src}给{dst}投喂了小零食",
    "pinky": "{src}和{dst}拉钩盖章了",
}

SHORT_TO_YOU = {
    "pillow": "朝你扔了个小抱枕",
    "poke": "戳了戳你",
    "sleeve": "拉了拉你衣角",
    "kiss": "亲了你一下",
    "flower": "送了你一束花",
    "bomb": "朝你扔了个炸弹",
    "fart": "冲你放了个屁",
    "poop": "朝你扔了一坨粑粑",
    "pat": "揉了揉你的头",
    "sticker": "给你贴了朵小红花",
    "bandaid": "给你贴了块创可贴",
    "feed": "给你投喂了小零食",
    "pinky": "和你拉钩盖章了",
}

KIND_PATTERNS = tuple((k, pat) for k, pat in PEER_KINDS if k in GESTURE_TEMPLATES)

START_CMD_RE = re.compile(r"^(?:[@＠]\S+\s*)*(?:开始?)?枕头大[赛战](?:开始|开局|走起)?(?:[！!。.~～？?\s].*)?$")
END_CMD_RE = re.compile(r"^(?:[@＠]\S+\s*)*(?:散场|不玩了|收工)(?:[！!。.~～？?\s].*)?$")
BRACKET_RE = re.compile(r"[（(]([^（）()\n]{1,36})[）)]")
BARE_THROW_RE = re.compile(r"^\s*(?:扔|砸|丢|甩)\s*[@＠]\s*[^\s,，。！!？?]+\s*[^\s,，。！!？?]{1,6}")
AT_MENTION_RE = re.compile(r"[@＠]\s*([^\s,，。！!？?、；;：:]+)")
THROW_HINT_RE = re.compile(
    r"扔|砸|丢|甩|朝|向|给|对|戳|拉|衣角|袖|亲|吻|送|花|炸弹|屁|粑粑|屎|抱枕|枕头|揉|摸|贴|小红花|创可贴|投喂|零食|拉钩|盖章|[@＠]",
    re.I,
)


def truncate_short(text: str, limit: int = 12) -> str:
    s = re.sub(r"\s+", " ", (text or "").strip())
    return s if len(s) <= limit else s[:limit].rstrip()


def match_kind(inner: str) -> str | None:
    for kind, pat in KIND_PATTERNS:
        if re.search(pat, inner, re.I):
            return kind
    if re.search(r"扔|砸|丢|甩", inner):
        return "pillow"
    return None


class PillowFightManager:
    def __init__(
        self,
        *,
        emit_gesture: Callable[[dict], None],
        emit_system: Callable[[str], None],
        wake_member: Callable[[str, str, str], None],
        is_meeting: Callable[[], bool] = lambda: False,
        host_id: str = DEFAULT_HOST,
        players: tuple[str, ...] = DEFAULT_PLAYERS,
        display_names: dict[str, str] | None = None,
        aliases: dict[str, tuple[str, ...]] | None = None,
        clock: Callable[[], float] = time.time,
        batch_interval: float = 15.0,
        idle_timeout: float = 600.0,
        max_ai_throws: int = 5,
        max_chain_depth: int = 2,
        max_reply_chars: int = 12,
    ):
        self._lock = threading.RLock()
        self._emit_gesture = emit_gesture
        self._emit_system = emit_system
        self._wake_member = wake_member
        self._is_meeting = is_meeting
        self.host_id = host_id
        self.players = tuple(players)
        self.display_names = dict(display_names or DEFAULT_DISPLAY_NAME)
        raw_aliases = aliases or DEFAULT_ALIASES
        self._alias_pairs = sorted(
            [(a.lower(), mid) for mid, arr in raw_aliases.items() for a in arr],
            key=lambda x: len(x[0]),
            reverse=True,
        )
        self._clock = clock
        self.batch_interval = batch_interval
        self.idle_timeout = idle_timeout
        self.max_ai_throws = max_ai_throws
        self.max_chain_depth = max_chain_depth
        self.max_reply_chars = max_reply_chars
        self._reset_state()

    def _reset_state(self):
        self.active = False
        self.started_at = 0.0
        self.last_action_at = 0.0
        self.throws: dict[str, int] = {}
        self.hits: dict[str, int] = {}
        self.total_throws = 0
        self.last_attacker: dict[str, str] = {}
        self.last_woken_depth: dict[str, int] = {}
        self.pending_inbox: dict[str, list[dict]] = {}
        self.last_wake_at: dict[str, float] = {}

    def display_name(self, mid: str) -> str:
        return self.display_names.get(mid, mid)

    def resolve_member(self, raw: str) -> str | None:
        s = (raw or "").strip().lower()
        if not s:
            return None
        for alias, mid in self._alias_pairs:
            if s == alias or s.startswith(alias):
                return mid
        for alias, mid in self._alias_pairs:
            if alias in s:
                return mid
        return None

    def format_text(self, from_id: str, to_id: str, kind: str) -> str:
        tpl = GESTURE_TEMPLATES.get(kind, GESTURE_TEMPLATES["pillow"])
        return tpl.format(src=self.display_name(from_id), dst=self.display_name(to_id))

    def parse_ai_gesture(self, author: str, text: str, default_target: str | None = None) -> tuple[dict | None, str]:
        raw = (text or "").strip()
        if not raw:
            return None, ""
        chosen, chosen_kind = None, None
        for m in BRACKET_RE.finditer(raw):
            inner = m.group(1).strip()
            if inner and THROW_HINT_RE.search(inner):
                k = match_kind(inner)
                if k:
                    chosen, chosen_kind = m, k
        if not chosen:
            bare = BARE_THROW_RE.match(raw)
            if bare and match_kind(bare.group(0)):
                chosen, chosen_kind = bare, match_kind(bare.group(0))
        if not chosen or not chosen_kind:
            return None, truncate_short(raw, self.max_reply_chars)

        inner = (chosen.group(1) if chosen.re is BRACKET_RE else chosen.group(0)).strip()
        at_m = AT_MENTION_RE.search(inner)
        target = self.resolve_member(at_m.group(1)) if at_m else None
        if not target:
            target = self.resolve_member(inner)
        fallback = default_target or self.host_id
        if not target or target == author:
            target = fallback if fallback != author else self.host_id

        rest = (raw[:chosen.start()] + " " + raw[chosen.end():]).strip()
        rest = re.sub(r"^[，,。.！!？?、；;：:\s]+", "", rest)
        return {"to": target, "kind": chosen_kind}, truncate_short(rest, self.max_reply_chars)

    def handle_command(self, author: str, text: str, now: float | None = None) -> bool:
        if author != self.host_id:
            return False
        s = (text or "").strip()
        if START_CMD_RE.match(s):
            return self.handle_start(now=now)
        if END_CMD_RE.match(s) and self.active:
            self.handle_end(reason="房主喊停", now=now)
            return True
        return False

    def handle_start(self, now: float | None = None) -> bool:
        ts = self._clock() if now is None else now
        with self._lock:
            if self._is_meeting():
                return False
            self._reset_state()
            self.active = True
            self.started_at = ts
            self.last_action_at = ts
        self._emit_system("🪶 枕头大赛开局！长按任意头像即可互扔，喊「散场」或 10 分钟无动作自动收场。")
        for p in self.players:
            self._wake_member(p, f"[枕头大赛] 开局啦！请用≤{self.max_reply_chars}字报个到。", "start")
        return True

    def handle_end(self, reason: str = "结束", now: float | None = None):
        with self._lock:
            if not self.active:
                return
            total = self.total_throws
            top_hit = max(self.hits.items(), key=lambda kv: kv[1]) if self.hits else None
            top_throw = max(self.throws.items(), key=lambda kv: kv[1]) if self.throws else None
            self._reset_state()
        parts = [f"🏁 枕头大赛结束（{reason}）！共扔了 {total} 下"]
        if top_hit:
            parts.append(f"最惨沙包：{self.display_name(top_hit[0])}（挨了 {top_hit[1]} 下）")
        if top_throw:
            parts.append(f"投掷王：{self.display_name(top_throw[0])}（扔了 {top_throw[1]} 下）")
        self._emit_system("｜".join(parts))

    def record_gesture(self, from_id: str, to_id: str, kind: str, *, depth: int = 0, now: float | None = None) -> dict:
        ts = self._clock() if now is None else now
        ev = {
            "id": str(uuid.uuid4()),
            "type": "gesture",
            "from": from_id,
            "to": to_id,
            "kind": kind if kind in GESTURE_TEMPLATES else "pillow",
            "text": self.format_text(from_id, to_id, kind),
            "ts": ts,
        }
        self._emit_gesture(ev)
        with self._lock:
            if not self.active:
                return ev
            self.last_action_at = ts
            self.total_throws += 1
            self.throws[from_id] = self.throws.get(from_id, 0) + 1
            self.hits[to_id] = self.hits.get(to_id, 0) + 1
            self.last_attacker[to_id] = from_id
            effective_depth = 0 if from_id == self.host_id else depth
            if to_id in self.players and effective_depth < self.max_chain_depth:
                if self.throws.get(to_id, 0) < self.max_ai_throws:
                    self.pending_inbox.setdefault(to_id, []).append(
                        {"from": from_id, "kind": ev["kind"], "depth": effective_depth}
                    )
        return ev

    def handle_ai_reply(self, author: str, text: str, now: float | None = None) -> tuple[str, dict | None]:
        with self._lock:
            if not self.active or author not in self.players:
                return text, None
            default_target = self.last_attacker.get(author) or self.host_id
            used = self.throws.get(author, 0)
            base_depth = self.last_woken_depth.get(author, 0)
        action, clean = self.parse_ai_gesture(author, text, default_target=default_target)
        ev = None
        if action and used < self.max_ai_throws:
            next_depth = base_depth + 1
            with self._lock:
                self.last_woken_depth[author] = next_depth
            ev = self.record_gesture(author, action["to"], action["kind"], depth=next_depth, now=now)
        return clean, ev

    def tick(self, now: float | None = None) -> list[tuple[str, str]]:
        ts = self._clock() if now is None else now
        to_wake: list[tuple[str, str]] = []
        should_timeout = False
        with self._lock:
            if not self.active:
                return []
            if ts - self.last_action_at >= self.idle_timeout:
                should_timeout = True
            elif self._is_meeting():
                self.pending_inbox.clear()
                return []
            else:
                for who in list(self.pending_inbox):
                    if ts - self.last_wake_at.get(who, 0) < self.batch_interval:
                        continue
                    items = self.pending_inbox.pop(who, [])
                    if not items:
                        continue
                    self.last_wake_at[who] = ts
                    used = self.throws.get(who, 0)
                    if used >= self.max_ai_throws:
                        continue
                    self.last_woken_depth[who] = min(it["depth"] for it in items)
                    remain = max(0, self.max_ai_throws - used)
                    summary = "、".join(
                        f"{self.display_name(it['from'])}{SHORT_TO_YOU.get(it['kind'], '朝你扔了个小抱枕')}"
                        for it in items
                    )
                    prompt = (
                        f"[枕头大赛] 刚才：{summary}。"
                        f"回击格式：（扔@名字 动作）+ 可选≤{self.max_reply_chars}字挑衅，剩余可扔 {remain} 次。"
                    )
                    to_wake.append((who, prompt))
        if should_timeout:
            self.handle_end(reason="10分钟无人扔动作", now=ts)
            return []
        for who, prompt in to_wake:
            self._wake_member(who, prompt, "batch")
        return to_wake
