"""Run every active alert once, then exit. Use from cron if you disable the in-process timer.

    python -m scripts.run_alerts
"""
import asyncio
import json

from app.alerts import AlertRunner
from app.main import build_service


async def main() -> None:
    svc = await build_service()
    try:
        print(json.dumps(await AlertRunner(svc).run(), indent=2))
    finally:
        await svc.aclose()
        await svc.engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
