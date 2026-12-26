"""Web search through the Tavily API. Only a company and a role name are ever sent."""

import json
import urllib.error
import urllib.request
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import urlsplit

from app.core.errors import ApplicationError, ErrorCode
from app.modules.company.extract import WebPage

TIMEOUT_SECONDS = 30
RESULTS_PER_SEARCH = 10
MAX_RESPONSE_BYTES = 20_000_000
MAX_PAGE_CHARACTERS = 150_000
MAX_TITLE = 200
# Trying these again cannot help until someone changes the key or the plan.
FINAL: dict[int, ErrorCode] = {
    401: "COMPANY_SEARCH_NOT_CONFIGURED",
    403: "COMPANY_SEARCH_NOT_CONFIGURED",
    432: "COMPANY_SEARCH_LIMIT",
    433: "COMPANY_SEARCH_LIMIT",
}


def _day(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    for read in (parsedate_to_datetime, datetime.fromisoformat):
        try:
            return read(value).date().isoformat()
        except ValueError:
            continue
    return None


def _pages(results: list[dict[str, Any]]) -> Iterator[WebPage]:
    for result in results:
        url = str(result["url"])
        parsed = urlsplit(url)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username:
            continue
        text = result.get("raw_content") or result.get("content") or ""
        yield WebPage(
            title=str(result.get("title") or parsed.hostname)[:MAX_TITLE],
            url=url,
            text=str(text)[:MAX_PAGE_CHARACTERS],
            published=_day(result.get("published_date")),
        )


@dataclass(frozen=True)
class WebSearch:
    base_url: str
    api_key: str

    def search(self, query: str) -> list[WebPage]:
        request = urllib.request.Request(
            f"{self.base_url}/search",
            data=json.dumps(
                {
                    "query": query,
                    "search_depth": "basic",
                    "max_results": RESULTS_PER_SEARCH,
                    "include_raw_content": "markdown",
                    "include_published_date": True,
                }
            ).encode(),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                return list(_pages(json.loads(response.read(MAX_RESPONSE_BYTES))["results"]))
        except urllib.error.HTTPError as exc:
            exc.close()
            raise ApplicationError(FINAL.get(exc.code, "COMPANY_SEARCH_FAILED")) from exc
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
            raise ApplicationError("COMPANY_SEARCH_FAILED") from exc
