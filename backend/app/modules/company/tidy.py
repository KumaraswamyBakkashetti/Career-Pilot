"""Tidy the questions found for a company: drop odd ones, merge repeats, name other companies.

It runs on new and on saved questions, so better rules need no new web search.
"""

import re
from collections.abc import Iterable
from dataclasses import replace

from app.modules.company.extract import MAX_QUESTIONS, FoundQuestion, mentions

LONG = 100
# Questions that need the text before them, advice to the reader, and questions to the company.
ODD = re.compile(
    r"^(?:how|what|why|when|where|is|are|does|do|did|can|could|would)(?: \w+){0,2}"
    r" (?:it|this|that|they|these|those) (?:change|work|scale|compare|differ|affect|impact|matter"
    r"|mean|perform|improve|help|take|fail)s?\b"
    r"|^(?:how|what|why|when|where)(?: \w+){0,3} (?:it|this|that|they|these|those)\?$"
    r"|^what (?:is|was) the (?:worst case|impact|result|outcome)\b"
    r"|\bin the company\.?$|\b(?:professional|career) growth\b"
    r"|\byou will be asked\b|\bdo you (?:ask clarifying|listen to)\b|\bcoding interview\b"
    r"|^(?:explain|define|describe) [\w-]+(?: [\w-]+)?: [A-Z]"
    r"|^describe the structure how\b",
    re.I,
)
FILLER = frozenset(
    "a about an and any are as at be been briefly by can choose code concept could describe"
    " detail did do does each example explain for from function give given handle has have how"
    " i if important in into is it its join learn learned let life like machine me method my"
    " of on or our please program real should simple singly so someone something tell term"
    " that the their them then there these this those time to us use used using walk want was"
    " way we were what when where which while who will with work would write you your".split()
)
SAME_WORD = {
    "conflict": "disagree",
    "disagreed": "disagree",
    "disagreement": "disagree",
    "hashmap": "hashtable",
    "object-oriented": "oop",
    "tradeoff": "trade",
    "trade-off": "trade",
    "imbalanced": "imbalance",
    "failed": "fail",
    "indexing": "index",
    "resolved": "resolve",
}
PHRASES = (
    (re.compile(r"\bobject[- ]oriented programming\b"), "oop"),
    (re.compile(r"\bhash (?:map|table)s?\b"), "hashtable"),
    (re.compile(r"\blinkedlists?\b"), "linked list"),
    (re.compile(r"\btrade[- ]offs?\b"), "trade"),
    (re.compile(r"\bk[- ]nearest neighbou?rs?\b"), "knn"),
    (re.compile(r"\bin (?:a )?(?:databases?|dataset|machine learning)\b"), ""),
    (re.compile(r"\b(?:from|in) your (?:project|experience|team)\b"), ""),
    (re.compile(r"isation\b"), "ization"),
)
COMPARES = re.compile(r"\b(?:differen\w+|differ|differentiate|vs|versus|compare|choose between)\b")
CODES = re.compile(r"^(?:write|implement|code|develop)\b|\bprogram to\b")
ACTIONS = frozenset(
    "add check convert count delete design detect find insert merge print remove return reverse"
    " rotate search sort swap".split()
)
# Case matters: "Oracle" is also a database, so only names that mean one company are here.
NAMES = (
    "Accenture|Adobe|Agoda|Airbnb|Amazon|Atlassian|Bloomberg|Booking\\.com|Capgemini|CRED|Cisco"
    "|Cognizant|Coinbase|Deloitte|DoorDash|Dropbox|Expedia|Flipkart|Freshworks|Goldman Sachs"
    "|Google|Grab|HCL|IBM|Infosys|Intuit|JP ?Morgan|LinkedIn|Lyft|Meesho|Microsoft|Myntra"
    "|Nvidia|NVIDIA|Ola|Palantir|PayPal|Paytm|PhonePe|Pinterest|Qualcomm|Razorpay|Robinhood"
    "|SAP Labs|Salesforce|Samsung|ServiceNow|Shopify|Skyscanner|Snowflake|Spotify|Stripe|Swiggy"
    "|TCS|Tata Consultancy Services|Tech Mahindra|Tesla|TikTok|ByteDance|Walmart|Wayfair|Wipro"
    "|Workday|Zerodha|Zoho|Zomato"
)
# "Design Netflix" is asked everywhere; "at Netflix" is not.
FAMOUS = "Apple|Facebook|Instagram|Meta|Netflix|Oracle|Twitter|Uber|Visa|WhatsApp|YouTube"
OTHER = re.compile(rf"(?<![\w-])(?:({NAMES})|(?:at|join|joining) ({FAMOUS}))(?!\w|[- ]like\b)")


def is_odd(text: str) -> bool:
    cut_off = len(text) > LONG and text[-1] not in ".?!)"
    return bool(cut_off or ODD.search(text) or text.count("“") != text.count("”"))


def other_company(text: str, company: str) -> str | None:
    for match in OTHER.finditer(text):
        name = match[1] or match[2]
        if not mentions(company, name) and not mentions(name, company):
            return str(name)
    return None


def _words(text: str) -> frozenset[str]:
    """What a question is about, without the words that only ask it."""
    line = text.lower().replace("’", "'")
    asks = {"vs"} if COMPARES.search(line) else set()
    codes = bool(CODES.search(line))
    line = COMPARES.sub(" ", line)
    for pattern, word in PHRASES:
        line = pattern.sub(word, line)
    found = set()
    for word in re.findall(r"[a-z0-9+#]+(?:'[a-z]+)?", line):
        word = word.split("'")[0]
        if word in FILLER:
            continue
        if len(word) > 3 and word.endswith("ies"):
            word = f"{word[:-3]}y"
        elif len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
            word = word[:-1]
        if (word := SAME_WORD.get(word, word)) not in FILLER:
            found.add(word)
    if codes and not found & ACTIONS:
        found.add("implement")
    return frozenset(found | asks)


def _same(one: frozenset[str], two: frozenset[str], coding: bool) -> bool:
    if not one or not two:
        return False
    shared = len(one & two)
    # One more word can make it another problem: "reverse a doubly linked list".
    if coding:
        return shared / len(one | two) >= 0.8
    small, large = sorted((len(one), len(two)))
    return shared / len(one | two) >= 0.75 or (shared == small >= 3 and large <= 2 * small)


def merge(groups: Iterable[list[FoundQuestion]]) -> list[FoundQuestion]:
    """Take one from each page in turn, so one long page cannot fill the list.

    The first wording of a question is kept, word for word, with links to the other pages.
    """
    queues = [[item for item in group if not is_odd(item.text)] for group in groups]
    result: list[FoundQuestion] = []
    words: list[frozenset[str]] = []
    while any(queues):
        for queue in queues:
            if not queue:
                continue
            item = queue.pop(0)
            about = _words(item.text)
            for index, kept in enumerate(result):
                coding = "dsa" in (item.kind, kept.kind)
                if item.text == kept.text or _same(about, words[index], coding):
                    links = dict.fromkeys((*kept.also, item.url, *item.also))
                    links.pop(kept.url, None)
                    result[index] = replace(kept, also=tuple(links))
                    break
            else:
                result.append(item)
                words.append(about)
    return result[:MAX_QUESTIONS]
