"""
room_bus.py — 「一起听 · 共振空间」纯标准库同步房间总线

提供局域网 / 本机多端「一起听」房间同步能力（零第三方依赖，兼容 PyInstaller）：
  - POST /api/room/create  创建 6 位房间码（返回 roomCode, clientId, state）
  - POST /api/room/join    凭房间码加入房间（支持重连）
  - GET  /api/room/state   拉取最新曲目/进度/成员/增量互动反应（?code=XXXXXX&sinceSeq=0&clientId=...）
  - POST /api/room/sync    房主推送曲目与精确播放进度（携带服务器毫秒时间戳）
  - POST /api/room/react   发送表情反应（❤️ 🔥 😭 ✨ 👏）或短句歌词弹幕
  - POST /api/room/leave   离开房间（房主离开自动顺延或清理空房）
"""

import json
import math
import random
import threading
import time
import urllib.parse

_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_MEMBER_TTL_SEC = 35.0
_ROOM_TTL_SEC = 1800.0
_MAX_REACTIONS = 64
_MAX_ROOMS = 64


def _safe_float(val, default: float = 0.0) -> float:
    try:
        num = float(val)
        return num if math.isfinite(num) else default
    except Exception:
        return default


def _now_ms() -> int:
    return int(time.time() * 1000)


class RoomBus:
    def __init__(self):
        self._lock = threading.Lock()
        self._rooms = {}

    def _gen_code(self) -> str:
        for _ in range(40):
            code = "".join(random.choice(_CODE_ALPHABET) for _ in range(6))
            if code not in self._rooms:
                return code
        return "".join(random.choice(_CODE_ALPHABET) for _ in range(8))

    def _gen_client_id(self) -> str:
        return "u" + "".join(random.choice("0123456789abcdef") for _ in range(10))

    def _prune_locked(self, now_sec: float):
        dead_rooms = []
        for code, room in self._rooms.items():
            members = room["members"]
            expired = [cid for cid, m in members.items() if now_sec - m["lastSeen"] > _MEMBER_TTL_SEC]
            for cid in expired:
                members.pop(cid, None)
            if not members and now_sec - room["updatedAt"] > 120.0:
                dead_rooms.append(code)
            elif now_sec - room["updatedAt"] > _ROOM_TTL_SEC:
                dead_rooms.append(code)
            elif room["hostId"] not in members and members:
                # 房主掉线时自动顺延最早加入的在线成员
                next_host = min(members.values(), key=lambda m: m["joinedAt"])["id"]
                room["hostId"] = next_host
        for code in dead_rooms:
            self._rooms.pop(code, None)

    def _snapshot_locked(self, room: dict, since_seq: int = 0) -> dict:
        members = [
            {
                "id": m["id"],
                "name": m["name"],
                "isHost": m["id"] == room["hostId"],
            }
            for m in sorted(room["members"].values(), key=lambda x: x["joinedAt"])
        ]
        reactions = [r for r in room["reactions"] if r["seq"] > since_seq]
        return {
            "ok": True,
            "code": room["code"],
            "hostId": room["hostId"],
            "serverTimeMs": _now_ms(),
            "members": members,
            "playback": dict(room["playback"]),
            "reactions": reactions,
            "latestSeq": room["seq"],
        }

    def create_room(self, host_name: str = "房主", playback: dict | None = None) -> dict:
        now_sec = time.time()
        clean_name = (str(host_name or "房主").strip()[:24]) or "房主"
        with self._lock:
            self._prune_locked(now_sec)
            if len(self._rooms) >= _MAX_ROOMS:
                oldest = min(self._rooms.items(), key=lambda kv: kv[1]["updatedAt"])[0]
                self._rooms.pop(oldest, None)
            code = self._gen_code()
            cid = self._gen_client_id()
            pb = self._normalize_playback(playback)
            room = {
                "code": code,
                "hostId": cid,
                "createdAt": now_sec,
                "updatedAt": now_sec,
                "members": {
                    cid: {
                        "id": cid,
                        "name": clean_name,
                        "joinedAt": now_sec,
                        "lastSeen": now_sec,
                    }
                },
                "playback": pb,
                "reactions": [],
                "seq": 0,
            }
            self._rooms[code] = room
            snap = self._snapshot_locked(room, 0)
            snap["clientId"] = cid
            snap["role"] = "host"
            return snap

    def join_room(self, code: str, member_name: str = "听友", client_id: str = "") -> dict:
        norm_code = str(code or "").strip().upper()
        clean_name = (str(member_name or "听友").strip()[:24]) or "听友"
        now_sec = time.time()
        with self._lock:
            self._prune_locked(now_sec)
            room = self._rooms.get(norm_code)
            if not room:
                return {"ok": False, "error": "房间不存在或已过期"}
            cid = client_id.strip() if client_id and client_id.strip() in room["members"] else self._gen_client_id()
            existing = room["members"].get(cid)
            room["members"][cid] = {
                "id": cid,
                "name": clean_name,
                "joinedAt": existing["joinedAt"] if existing else now_sec,
                "lastSeen": now_sec,
            }
            room["updatedAt"] = now_sec
            snap = self._snapshot_locked(room, 0)
            snap["clientId"] = cid
            snap["role"] = "host" if cid == room["hostId"] else "guest"
            return snap

    def get_state(self, code: str, client_id: str = "", since_seq: int = 0) -> dict:
        norm_code = str(code or "").strip().upper()
        now_sec = time.time()
        with self._lock:
            self._prune_locked(now_sec)
            room = self._rooms.get(norm_code)
            if not room:
                return {"ok": False, "error": "房间不存在或已关闭"}
            if client_id and client_id in room["members"]:
                room["members"][client_id]["lastSeen"] = now_sec
            snap = self._snapshot_locked(room, since_seq)
            snap["role"] = "host" if client_id == room["hostId"] else "guest"
            return snap

    def sync_playback(self, code: str, client_id: str, playback: dict) -> dict:
        norm_code = str(code or "").strip().upper()
        now_sec = time.time()
        with self._lock:
            self._prune_locked(now_sec)
            room = self._rooms.get(norm_code)
            if not room:
                return {"ok": False, "error": "房间不存在或已关闭"}
            if client_id and client_id in room["members"]:
                room["members"][client_id]["lastSeen"] = now_sec
            if client_id != room["hostId"]:
                return {"ok": False, "error": "仅房主可同步播放进度"}
            room["playback"] = self._normalize_playback(playback)
            room["updatedAt"] = now_sec
            return self._snapshot_locked(room, room["seq"])

    def push_reaction(self, code: str, client_id: str, emoji: str = "", text: str = "", lyric_time: float = 0.0) -> dict:
        norm_code = str(code or "").strip().upper()
        now_sec = time.time()
        clean_emoji = str(emoji or "").strip()[:8]
        clean_text = str(text or "").strip()[:80]
        if not clean_emoji and not clean_text:
            return {"ok": False, "error": "互动内容不能为空"}
        with self._lock:
            self._prune_locked(now_sec)
            room = self._rooms.get(norm_code)
            if not room:
                return {"ok": False, "error": "房间不存在或已关闭"}
            sender = "听友"
            if client_id and client_id in room["members"]:
                room["members"][client_id]["lastSeen"] = now_sec
                sender = room["members"][client_id]["name"]
            room["seq"] += 1
            item = {
                "seq": room["seq"],
                "sender": sender,
                "emoji": clean_emoji,
                "text": clean_text,
                "lyricTime": round(max(0.0, _safe_float(lyric_time, 0.0)), 2),
                "ts": _now_ms(),
            }
            room["reactions"].append(item)
            if len(room["reactions"]) > _MAX_REACTIONS:
                room["reactions"] = room["reactions"][-_MAX_REACTIONS:]
            room["updatedAt"] = now_sec
            return {"ok": True, "item": item, "latestSeq": room["seq"]}

    def leave_room(self, code: str, client_id: str) -> dict:
        norm_code = str(code or "").strip().upper()
        now_sec = time.time()
        with self._lock:
            room = self._rooms.get(norm_code)
            if not room:
                return {"ok": True}
            room["members"].pop(client_id, None)
            if not room["members"]:
                self._rooms.pop(norm_code, None)
            elif room["hostId"] == client_id:
                next_host = min(room["members"].values(), key=lambda m: m["joinedAt"])["id"]
                room["hostId"] = next_host
                room["updatedAt"] = now_sec
            return {"ok": True}

    @staticmethod
    def _normalize_playback(raw: dict | None) -> dict:
        d = raw if isinstance(raw, dict) else {}
        return {
            "title": str(d.get("title") or "")[:120],
            "artist": str(d.get("artist") or "")[:120],
            "cover": str(d.get("cover") or "")[:500],
            "source": str(d.get("source") or "")[:32],
            "trackId": str(d.get("trackId") or d.get("id") or "")[:120],
            "mid": str(d.get("mid") or "")[:120],
            "hash": str(d.get("hash") or "")[:120],
            "positionSec": max(0.0, _safe_float(d.get("positionSec"), 0.0)),
            "durationSec": max(0.0, _safe_float(d.get("durationSec"), 0.0)),
            "isPlaying": bool(d.get("isPlaying", False)),
            "updatedAtMs": _now_ms(),
        }


_BUS = RoomBus()


def _read_json_body(handler) -> dict:
    try:
        length = int(handler.headers.get("Content-Length", "0") or "0")
    except Exception:
        length = 0
    if length <= 0 or length > 262144:
        return {}
    raw = handler.rfile.read(length)
    try:
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _send_json(handler, payload: dict, status: int = 200):
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.end_headers()
    handler.wfile.write(body)


def handle(handler):
    parsed = urllib.parse.urlparse(handler.path)
    path = parsed.path.rstrip("/")
    qs = urllib.parse.parse_qs(parsed.query)
    method = getattr(handler, "command", "GET").upper()

    if method == "GET" and path == "/api/room/state":
        code = (qs.get("code") or [""])[0]
        client_id = (qs.get("clientId") or [""])[0]
        try:
            since_seq = int((qs.get("sinceSeq") or ["0"])[0] or "0")
        except Exception:
            since_seq = 0
        res = _BUS.get_state(code, client_id=client_id, since_seq=since_seq)
        _send_json(handler, res, 200 if res.get("ok") else 404)
        return

    if method == "POST":
        body = _read_json_body(handler)
        if path == "/api/room/create":
            res = _BUS.create_room(body.get("name", "房主"), body.get("playback"))
            _send_json(handler, res, 200)
            return
        if path == "/api/room/join":
            res = _BUS.join_room(body.get("code", ""), body.get("name", "听友"), body.get("clientId", ""))
            _send_json(handler, res, 200 if res.get("ok") else 404)
            return
        if path == "/api/room/sync":
            res = _BUS.sync_playback(body.get("code", ""), body.get("clientId", ""), body.get("playback") or {})
            _send_json(handler, res, 200 if res.get("ok") else 400)
            return
        if path == "/api/room/react":
            res = _BUS.push_reaction(
                body.get("code", ""),
                body.get("clientId", ""),
                emoji=body.get("emoji", ""),
                text=body.get("text", ""),
                lyric_time=body.get("lyricTime", 0.0),
            )
            _send_json(handler, res, 200 if res.get("ok") else 400)
            return
        if path == "/api/room/leave":
            res = _BUS.leave_room(body.get("code", ""), body.get("clientId", ""))
            _send_json(handler, res, 200)
            return

    _send_json(handler, {"ok": False, "error": "unknown room endpoint"}, 404)
