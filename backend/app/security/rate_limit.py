from collections import deque
import threading
import time

from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

_lock = threading.Lock()
_buckets: dict[str, deque[float]] = {}


def reset_rate_limits() -> None:
    """Clear in-memory rate-limit buckets (used by automated tests)."""
    with _lock:
        _buckets.clear()


def get_client_ip(request: Request) -> str:
    forwarded_for = request.headers.get("x-forwarded-for", "").strip()
    if forwarded_for:
        first_ip = forwarded_for.split(",")[0].strip()
        if first_ip:
            return first_ip[:128]
    if request.client and request.client.host:
        return request.client.host[:128]
    return "unknown"


def enforce_rate_limit(
    _db: Session,
    *,
    namespace: str,
    identifier: str,
    max_requests: int,
    window_seconds: int,
) -> None:
    now = time.monotonic()
    cutoff = now - window_seconds
    rate_key = f"{namespace}:{identifier}"[:256]

    with _lock:
        timestamps = _buckets.get(rate_key)
        if timestamps is None:
            timestamps = deque()
            _buckets[rate_key] = timestamps

        while timestamps and timestamps[0] <= cutoff:
            timestamps.popleft()

        if len(timestamps) >= max_requests:
            retry_after = max(1, int(window_seconds - (now - timestamps[0])) + 1)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please wait before trying again.",
                headers={"Retry-After": str(retry_after)},
            )

        timestamps.append(now)

        # Opportunistically prune empty buckets if map grows large.
        if len(_buckets) > 2048:
            stale_keys = [k for k, q in _buckets.items() if not q or q[-1] <= cutoff]
            for k in stale_keys:
                _buckets.pop(k, None)
