"""Little Actions — 极简独立演示服务器（纯 Python 标准库，零外部依赖）。

运行：python3 demo/server.py
浏览器打开：http://127.0.0.1:8765
"""
from __future__ import annotations

import json
import random
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from pillow_fight import PillowFightManager  # noqa: E402
from private_actions import format_peer_record, peer_kind, strip_action  # noqa: E402

EVENTS: list[dict] = []
LOCK = threading.Lock()

BOT_LINES = {
    "bot2": ["（扔@一号 抱枕）接招！", "（扔@三号 炸弹）看炸！", "（扔@四号 粑粑）给你加餐"],
    "bot3": ["（扔@二号 抱枕）反击！", "（扔@一号 放屁）熏你一下", "（扔@四号 抱枕）别躲！"],
    "bot4": ["（扔@三号 炸弹）双倍奉还", "（扔@一号 抱枕）接着！", "（扔@二号 粑粑）吃我一招"],
}


def push(ev: dict):
    with LOCK:
        ev.setdefault("seq", len(EVENTS) + 1)
        EVENTS.append(ev)
        if len(EVENTS) > 200:
            del EVENTS[:50]


def wake_bot(who: str, prompt: str, reason: str):
    def _reply():
        time.sleep(random.uniform(0.45, 0.95))
        if reason == "start":
            push({"type": "msg", "author": who, "text": f"{mgr.display_name(who)}到！抱枕已就位"})
            return
        raw = random.choice(BOT_LINES.get(who, ["（扔@一号 抱枕）接招！"]))
        clean, _ = mgr.handle_ai_reply(who, raw)
        if clean:
            push({"type": "msg", "author": who, "text": clean})

    threading.Thread(target=_reply, daemon=True).start()


mgr = PillowFightManager(
    emit_gesture=lambda ev: push(ev),
    emit_system=lambda text: push({"type": "system", "text": text}),
    wake_member=wake_bot,
    batch_interval=1.0,
)

# 初始示范消息，让页面一打开就能看到四位成员
push({"type": "msg", "author": "bot2", "text": "长按我的头像可以扔抱枕、炸弹或粑粑～"})
push({"type": "msg", "author": "bot3", "text": "也可以点右上角「开始枕头大赛」一起混战！"})
push({"type": "msg", "author": "bot4", "text": "四号已就位，随时准备反击。"})
push({"type": "msg", "author": "user1", "text": "来吧，开打！"})


def _ticker():
    while True:
        time.sleep(0.5)
        mgr.tick()


threading.Thread(target=_ticker, daemon=True).start()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def _send(self, body: bytes, ctype: str, code: int = 200):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json(self, data: dict, code: int = 200):
        self._send(json.dumps(data, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", code)

    def do_GET(self):
        path = self.path.split("?")[0]
        static = {
            "/": (ROOT / "demo/index.html", "text/html; charset=utf-8"),
            "/gestures.css": (ROOT / "frontend/gestures.css", "text/css; charset=utf-8"),
            "/gestures.js": (ROOT / "frontend/gestures.js", "application/javascript; charset=utf-8"),
            "/room-gestures.js": (ROOT / "frontend/room-gestures.js", "application/javascript; charset=utf-8"),
        }
        if path in static:
            f, ct = static[path]
            return self._send(f.read_bytes(), ct)
        if path == "/api/events":
            since = 0
            if "since=" in self.path:
                try:
                    since = int(self.path.split("since=")[1].split("&")[0])
                except ValueError:
                    since = 0
            with LOCK:
                items = [e for e in EVENTS if e["seq"] > since]
            return self._json({"events": items, "active": mgr.active})
        self._send(b"Not Found", "text/plain", 404)

    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        data = json.loads(self.rfile.read(n) or b"{}")
        if self.path == "/api/message":
            text = (data.get("text") or "").strip()
            author = data.get("author") or "user1"
            if text:
                push({"type": "msg", "author": author, "text": strip_action(text)})
                k = peer_kind(text)
                if k and author != "user1":
                    push({"type": "gesture", "id": f"p-{time.time()}", "from": author, "to": "user1", "kind": k,
                          "text": format_peer_record(mgr.display_name(author), k), "ts": time.time()})
                mgr.handle_command(author, text)
            return self._json({"ok": True})
        if self.path == "/api/gesture":
            ev = mgr.record_gesture(data.get("from", "user1"), data.get("to", "bot2"), data.get("kind", "pillow"))
            return self._json({"ok": True, "event": ev})
        self._send(b"Not Found", "text/plain", 404)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    print(f"Little Actions Demo running at http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
