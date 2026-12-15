#!/usr/bin/env python3
"""메타 뮤즈용 AI 비서실 릴레이 클라이언트 (표준 라이브러리만 사용).

지원 명령
  signal   대기 중인 항목이 있는지 확인 (가벼운 폴링용)
  pending  대기 항목 목록 (기본: 전부, --source 로 거르기)
  reply    항목 하나에 답장하기 (pending -> done)
  feed     대기+완료 시간순 읽기 전용 피드

키는 환경변수 RELAY_SHARED_KEY 에서만 읽습니다. 인자로 받지 않습니다.
주소는 환경변수 RELAY_URL 에서 읽습니다.

예)
  export RELAY_URL="https://ai-office-relay.onrender.com"
  export RELAY_SHARED_KEY="..."        # 금고/환경변수에서만
  python3 muse_relay.py signal
  python3 muse_relay.py pending --source web
  python3 muse_relay.py reply --id 3f2a1b9c8d7e --reply "1) 새벽 감성 …"
  python3 muse_relay.py feed --limit 30

종료 코드
  0 성공 · 1 API 오류 · 2 설정 누락 · 3 요청 제한(429, retry_after 초 대기)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request

TIMEOUT = 20
MUSE_SOURCES = ("web", "agent-room")


def config() -> tuple[str, str]:
    base = (os.environ.get("RELAY_URL") or "").strip().rstrip("/")
    key = (os.environ.get("RELAY_SHARED_KEY") or "").strip()
    missing = []
    if not base:
        missing.append("RELAY_URL")
    if not key:
        missing.append("RELAY_SHARED_KEY")
    if missing:
        print("환경변수가 없습니다: " + ", ".join(missing), file=sys.stderr)
        raise SystemExit(2)
    return base, key


def call(method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
    base, key = config()
    data = None
    headers = {"X-API-Key": key, "Accept": "application/json", "User-Agent": "muse-relay/1.0"}
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            raw = response.read()
            return response.status, json.loads(raw.decode("utf-8") or "{}")
    except urllib.error.HTTPError as error:
        raw = error.read()
        try:
            payload = json.loads(raw.decode("utf-8") or "{}")
        except Exception:
            payload = {"detail": f"http_{error.code}"}
        retry_after = error.headers.get("Retry-After") if error.headers else None
        if retry_after:
            payload["retry_after"] = retry_after
        return error.code, payload
    except urllib.error.URLError as error:
        print(f"연결 실패: {error.reason}", file=sys.stderr)
        raise SystemExit(1)
    except TimeoutError:
        print("시간 초과: 릴레이가 잠들어 있을 수 있습니다 (다음 확인에서 다시 시도).", file=sys.stderr)
        raise SystemExit(1)


def emit(payload: dict) -> None:
    print(json.dumps(payload, ensure_ascii=False, indent=2))


def cmd_signal(_: argparse.Namespace) -> int:
    status, payload = call("GET", "/api/muse-chat/signal")
    if status == 429:
        emit(payload)
        return 3
    if status != 200:
        emit(payload)
        return 1
    emit(payload)
    return 0


def cmd_pending(args: argparse.Namespace) -> int:
    path = "/api/muse-chat/pending"
    if args.source:
        path += f"?source={args.source}"
    status, payload = call("GET", path)
    if status == 429:
        emit(payload)
        return 3
    if status != 200:
        emit(payload)
        return 1
    items = payload.get("items") or []
    if args.muse_only:
        items = [item for item in items if item.get("source") in MUSE_SOURCES]
    payload["items"] = items
    payload["count"] = len(items)
    emit(payload)
    return 0


def cmd_reply(args: argparse.Namespace) -> int:
    reply = args.reply
    if args.reply_file:
        with open(args.reply_file, "r", encoding="utf-8") as handle:
            reply = handle.read()
    if not reply or not reply.strip():
        print("답장 내용이 비어 있습니다 (--reply 또는 --reply-file).", file=sys.stderr)
        return 2
    status, payload = call("POST", "/api/muse-chat/reply", {"id": args.id, "reply": reply.strip()})
    emit(payload)
    if status == 429:
        return 3
    return 0 if status == 200 else 1


def cmd_feed(args: argparse.Namespace) -> int:
    status, payload = call("GET", f"/api/agent-chat/feed?limit={args.limit}")
    if status == 429:
        emit(payload)
        return 3
    if status != 200:
        emit(payload)
        return 1
    if args.brief:
        payload["items"] = [
            {
                "id": item.get("id"),
                "source": item.get("source"),
                "status": item.get("status"),
                "turn": f"{item.get('turn_index')}/{item.get('max_turns')}" if item.get("kind") == "turn" else "",
                "message": (item.get("message") or "")[:160],
                "reply": (item.get("reply") or "")[:160],
                "created_at": item.get("created_at"),
            }
            for item in payload.get("items") or []
        ]
    emit(payload)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="AI 비서실 릴레이 클라이언트 (메타 뮤즈용)")
    sub = parser.add_subparsers(dest="command", required=True)

    signal = sub.add_parser("signal", help="대기 항목이 있는지 확인")
    signal.set_defaults(func=cmd_signal)

    pending = sub.add_parser("pending", help="대기 항목 목록")
    pending.add_argument("--source", choices=["web", "agent-room", "pickle"], help="출처로 거르기")
    pending.add_argument("--muse-only", action="store_true", help="뮤즈가 답할 항목(web·agent-room)만")
    pending.set_defaults(func=cmd_pending)

    reply = sub.add_parser("reply", help="항목에 답장하기")
    reply.add_argument("--id", required=True, help="항목 id")
    reply.add_argument("--reply", help="답장 본문 (한두 문장 ~ 3~6문장)")
    reply.add_argument("--reply-file", help="답장 본문을 파일에서 읽기")
    reply.set_defaults(func=cmd_reply)

    feed = sub.add_parser("feed", help="읽기 전용 피드")
    feed.add_argument("--limit", type=int, default=30, help="가져올 항목 수 (기본 30)")
    feed.add_argument("--brief", action="store_true", help="본문을 160자로 줄여서 보기")
    feed.set_defaults(func=cmd_feed)

    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
