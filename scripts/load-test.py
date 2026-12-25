"""Measure how the API behaves with many students at once. Use only a disposable server.

Every student signs in once, then keeps opening the pages of the workspace with a short pause
between them. Language model and speech time is not included; those depend on other machines.
"""

import argparse
import asyncio
import json
import random
import time
from collections import Counter, defaultdict
from urllib.parse import urlsplit
from uuid import uuid4

import httpx2 as httpx

PASSWORD = "synthetic-load-password"
ROLE = "role_backend_developer"
PDF_LINES = ("SKILLS", "Python, SQL, REST APIs", "PROJECTS", "Built REST APIs with Python")


def pdf() -> bytes:
    body = "BT /F1 12 Tf 72 720 Td "
    body += " 0 -18 Td ".join(f"({line}) Tj" for line in (*PDF_LINES, uuid4().hex)) + " ET"
    objects = (
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        "/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        f"<< /Length {len(body)} >>\nstream\n{body}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    )
    content, offsets = "%PDF-1.4\n", []
    for number, value in enumerate(objects, 1):
        offsets.append(len(content))
        content += f"{number} 0 obj\n{value}\nendobj\n"
    start = len(content)
    content += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n"
    content += "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    content += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n"
    return content.encode()


class Results:
    def __init__(self) -> None:
        self.milliseconds: dict[str, list[float]] = defaultdict(list)
        self.problems: Counter[str] = Counter()

    async def call(
        self, client: httpx.AsyncClient, name: str, method: str, path: str, **options: object
    ) -> httpx.Response | None:
        start = time.perf_counter()
        try:
            response = await client.request(method, "/api/v1" + path, **options)
        except httpx.HTTPError as exc:
            self.problems[f"{name}: {type(exc).__name__}"] += 1
            return None
        self.milliseconds[name].append((time.perf_counter() - start) * 1000)
        if response.status_code >= 400:
            self.problems[f"{name}: {response.status_code}"] += 1
            return None
        return response


def percentile(values: list[float], share: float) -> float:
    ordered = sorted(values)
    return round(ordered[min(len(ordered) - 1, int(len(ordered) * share))], 1)


async def prepare(client: httpx.AsyncClient, results: Results) -> str:
    """Create one student with a role and a resume, and return their address."""
    email = f"load-{uuid4().hex}@example.test"
    account = {"email": email, "password": PASSWORD, "display_name": "Load Student"}
    created = await results.call(client, "register", "POST", "/auth/register", json=account)
    if created is None:
        raise SystemExit(f"Could not create students: {dict(results.problems)}")
    headers = {"Authorization": f"Bearer {created.json()['access_token']}"}
    client.cookies.clear()
    await results.call(
        client, "role", "PUT", "/student/profile", headers=headers, json={"target_role_id": ROLE}
    )
    file = {"file": ("resume.pdf", pdf(), "application/pdf")}
    await results.call(
        client, "resume upload", "POST", "/student/resumes", headers=headers, files=file
    )
    return email


async def student(
    base: str, email: str, begin: asyncio.Event, seconds: float, pause: float, results: Results
) -> None:
    async with httpx.AsyncClient(base_url=base, timeout=30) as client:
        await begin.wait()
        until = time.perf_counter() + seconds
        signed_in = await results.call(
            client, "sign in", "POST", "/auth/token", json={"email": email, "password": PASSWORD}
        )
        if signed_in is None:
            return
        headers = {"Authorization": f"Bearer {signed_in.json()['access_token']}"}
        client.cookies.clear()
        pages = (
            ("profile", "GET", "/student/profile"),
            ("resumes", "GET", "/student/resumes"),
            ("skills", "GET", "/student/evidence"),
            ("history", "GET", "/interview/sessions"),
            ("role skills", "GET", f"/knowledge/roles/{ROLE}/skills"),
            ("role comparison", "POST", "/student/gap-analyses"),
        )
        while time.perf_counter() < until:
            for name, method, path in pages:
                await results.call(client, name, method, path, headers=headers)
                await asyncio.sleep(random.uniform(0.5, 1.5) * pause)


async def run(args: argparse.Namespace) -> dict[str, object]:
    setup, results = Results(), Results()
    async with httpx.AsyncClient(base_url=args.base, timeout=30) as client:
        emails = [await prepare(client, setup) for _ in range(args.students)]
    if setup.problems:
        raise SystemExit(f"Preparation failed: {dict(setup.problems)}")
    begin = asyncio.Event()
    work = [
        asyncio.create_task(student(args.base, email, begin, args.seconds, args.pause, results))
        for email in emails
    ]
    await asyncio.sleep(0.5)
    start = time.perf_counter()
    begin.set()
    await asyncio.gather(*work)
    elapsed = time.perf_counter() - start
    everything = [value for values in results.milliseconds.values() for value in values]
    return {
        "students": args.students,
        "seconds": round(elapsed, 1),
        "requests": len(everything),
        "requests_per_second": round(len(everything) / elapsed, 1),
        "problems": dict(results.problems),
        "milliseconds": {
            name: {
                "p50": percentile(values, 0.5),
                "p95": percentile(values, 0.95),
                "p99": percentile(values, 0.99),
            }
            for name, values in {"all": everything, **results.milliseconds}.items()
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://127.0.0.1:8011")
    parser.add_argument("--students", type=int, default=50)
    parser.add_argument("--seconds", type=float, default=30)
    parser.add_argument("--pause", type=float, default=1, help="Average seconds between pages")
    parser.add_argument("--max-p95", type=float, help="Fail when slower than this, in milliseconds")
    args = parser.parse_args()
    if urlsplit(args.base).hostname not in {"127.0.0.1", "localhost"}:
        raise SystemExit("This test creates accounts, so it only runs against this computer")
    result = asyncio.run(run(args))
    print(json.dumps(result, indent=2))
    slow = args.max_p95 is not None and result["milliseconds"]["all"]["p95"] > args.max_p95  # type: ignore[index]
    if result["problems"] or slow:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
