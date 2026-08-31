#!/usr/bin/env python3
"""
beforeShellExecution hook: block Docker commands that delete volumes,
except removal of the allowlisted node_modules cache volume only.
"""
import json
import re
import shlex
import sys

ALLOWED_VOLUME_NAMES = frozenset({"time_justin-time_node_modules"})


def emit_allow() -> None:
    print(json.dumps({"permission": "allow"}))
    sys.exit(0)


def emit_deny(user_message: str, agent_message: str) -> None:
    print(
        json.dumps(
            {
                "permission": "deny",
                "user_message": user_message,
                "agent_message": agent_message,
            }
        )
    )
    sys.exit(0)


def main() -> None:
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        emit_allow()

    cmd = (payload.get("command") or "").strip()
    if not cmd:
        emit_allow()

    normalized = re.sub(r"\s+", " ", cmd)

    # docker compose / docker-compose down -v (wipes compose volumes including postgres)
    if re.search(r"\b(docker-compose|docker\s+compose)\b", normalized, re.I):
        if re.search(r"\bdown\b", normalized, re.I) and re.search(
            r"(^|\s)-v\b|--volumes\b", normalized
        ):
            emit_deny(
                "Blocked: `docker compose down -v` / `--volumes` removes all compose volumes (including the database). "
                "Use `docker compose down` without `-v`, or remove only the allowlisted volume: "
                "`docker volume rm time_justin-time_node_modules`.",
                "Workspace hook: never use compose down -v here; it deletes postgres_data and other volumes.",
            )
        if re.search(r"\brm\b", normalized, re.I) and re.search(
            r"(^|\s)-v\b|--volumes\b", normalized
        ):
            emit_deny(
                "Blocked: `docker compose rm` with `-v` / `--volumes` removes volumes.",
                "Workspace hook: docker compose rm -v is not allowed.",
            )

    # docker volume prune
    if re.search(r"\bdocker\s+volume\s+prune\b", normalized, re.I):
        emit_deny(
            "Blocked: `docker volume prune` can delete many volumes.",
            "Workspace hook: docker volume prune is not allowed in this workspace.",
        )

    # docker system prune --volumes (or -v where it means volumes for system prune)
    if re.search(r"\bdocker\s+system\s+prune\b", normalized, re.I) and re.search(
        r"--volumes\b", normalized, re.I
    ):
        emit_deny(
            "Blocked: `docker system prune --volumes` deletes unused volumes.",
            "Workspace hook: docker system prune --volumes is not allowed.",
        )

    # docker volume rm / remove — only the allowlisted name(s), no extras
    rm_match = re.search(
        r"\bdocker\s+volume\s+(rm|remove)\b(.*)$", normalized, re.I
    )
    if rm_match:
        tail = rm_match.group(2) or ""
        try:
            tokens = shlex.split(tail)
        except ValueError:
            emit_deny(
                "Blocked: could not parse `docker volume rm` arguments safely.",
                "Workspace hook: unparsable docker volume rm command.",
            )
        volume_args = [t for t in tokens if not t.startswith("-")]
        if not volume_args:
            emit_allow()
        bad = [v for v in volume_args if v not in ALLOWED_VOLUME_NAMES]
        if bad:
            emit_deny(
                f"Blocked: removing Docker volume(s) {bad!r} is not allowed. "
                f"Only {sorted(ALLOWED_VOLUME_NAMES)} may be removed (node_modules cache).",
                "Workspace hook: docker volume rm is limited to time_justin-time_node_modules only.",
            )

    emit_allow()


if __name__ == "__main__":
    main()
