"""Pick interview questions, topics and rounds out of the text of public web pages.

Everything here is copied or counted from the pages. No model writes any of it, so nothing
on a company page can be invented.
"""

import re
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Literal

Kind = Literal["dsa", "ai", "system_design", "technical", "behavioral", "other"]
Terms = tuple[tuple[str, str], ...]

MAX_QUESTION = 270  # The longest question an interview accepts.
MIN_QUESTION = 8
MAX_PER_PAGE = 15  # A sample with a link to the page, not a copy of it.
MAX_QUESTIONS = 60
MAX_TOPICS = 14
MAX_LINE = 2000

DSA: Terms = (
    ("Arrays", r"arrays?|subarrays?"),
    ("Strings", r"(?:sub)?strings?|palindrom\w+|anagrams?"),
    ("Linked lists", r"linked[- ]lists?"),
    (
        "Trees",
        r"(?<!decision )(?<!boosted )(?:binary |search |balanced |spanning )?trees?|bst"
        r"|inorder|preorder",
    ),
    ("Graphs", r"graphs?|bfs|dfs|breadth[- ]first|depth[- ]first|shortest path|islands"),
    ("Dynamic programming", r"dynamic programming|knapsack|memoi[sz]ation|longest .{0,20}sequence"),
    ("Hash tables", r"hash[- ]?(?:maps?|tables?|sets?|ing)"),
    (
        "Stacks and queues",
        r"(?<!full )(?<!tech )(?<!technology )stacks?(?! overflow)|(?<!message )queues?",
    ),
    ("Heaps", r"heaps?|priority queues?|k(?:th)? (?:largest|smallest|most frequent)|top k"),
    ("Sorting", r"sorting|sorted (?:array|list)|sort (?:an?|the)|merge ?sort|quick ?sort"),
    ("Searching", r"binary search|search algorithms?|searching"),
    ("Two pointers and sliding window", r"two[- ]pointers?|sliding window"),
    ("Recursion and backtracking", r"recursi(?:on|ve)|backtracking|n-queens|permutations"),
    ("Greedy algorithms", r"greedy"),
    ("Bit manipulation", r"bit manipulation|bitwise|xor"),
    ("Tries", r"tries|trie"),
    ("Complexity", r"(?:time|space) complexity|big[- ]?o"),
)
AI: Terms = (
    ("Machine learning basics", r"machine learning|ml models?|supervised|unsupervised"),
    ("Overfitting and regularisation", r"overfit\w*|underfit\w*|regulari[sz]ation|bias.variance"),
    (
        "Model evaluation",
        r"precision and recall|f1[- ]score|roc|auc|confusion matrix"
        r"|cross[- ]valid\w+",
    ),
    (
        "Regression and classification",
        r"(?:linear|logistic) regression|classifiers?"
        r"|classification",
    ),
    (
        "Tree models and ensembles",
        r"decision trees?|random forests?|xgboost|gradient boost\w*"
        r"|bagging",
    ),
    ("Clustering", r"clustering|k-?means"),
    (
        "Neural networks",
        r"neural net\w*|deep learning|backprop\w*|cnns?|rnns?|lstms?"
        r"|gradient descent",
    ),
    (
        "Transformers and LLMs",
        r"transformers?|llms?|large language models?|bert|gpt"
        r"|attention mechanism",
    ),
    (
        "RAG and agents",
        r"rag|retrieval[- ]augmented|vector (?:databases?|stores?)|ai agents?"
        r"|prompt engineering",
    ),
    (
        "Natural language processing",
        r"nlp|natural language processing|word embeddings?"
        r"|tokeni[sz]ation",
    ),
    ("Computer vision", r"computer vision|image (?:classification|recognition)|object detection"),
    ("Recommendation systems", r"recommend(?:ation|er) (?:systems?|engines?)"),
    ("Feature engineering", r"feature (?:engineering|selection)|dimensionality|pca"),
    (
        "A/B testing and statistics",
        r"a/b test\w*|hypothesis test\w*|p-values?"
        r"|statistical significance",
    ),
    ("Model deployment", r"mlops|model (?:deployment|serving|monitoring|drift)"),
)
DESIGN = (
    r"system design|scal(?:e|ing|able|ability)|load balanc\w+|sharding|cach(?:e|ing)|cap theorem"
    r"|message queues?|micro-?services?|distributed (?:system|cache)\w*|url shorten\w+|tinyurl"
    r"|high[- ]level design|low[- ]level design|^(?:how would you )?design (?!patterns?)"
)
CODING = (
    r"^given (?:an?|the|two|n|k)\b|^you are given|\blru\b|^design an? (?:stack|queue|hash|linked)"
    r"|write (?:an?|the|code|efficient)\b.*"
    r"\b(?:program|function|code|algorithm|method)|^implement\b|\breverse\b|\bmatrix\b"
    r"|\bcompute how\b|\bvariable\b.*\bswap|\bswap\b.*\bvariable"
)
TECHNICAL = (
    r"sql|databases?|dbms|acid|normali[sz]ation|index(?:es)?|joins?|transactions?|deadlocks?"
    r"|threads?|process(?:es)?|operating systems?|\bos\b|memory|scheduling|pagin?g"
    r"|semaphores?|mutex"
    r"|tcp|udp|https?|dns|network\w*|sockets?|subnet|ethernet|encryption|algorithm"
    r"|rest(?:ful)?|apis?"
    r"|java|python|c\+\+|javascript|react|node|html|css|spring|docker|kubernetes|git"
    r"|linux|aws|cloud"
    r"|class(?:es)?|objects?|oops?|object-oriented|polymorphism|inheritance"
    r"|encapsulation|abstraction"
    r"|interfaces?|overload\w*|overrid\w*|exceptions?|garbage|pointers?|compilers?"
    r"|macros?|interrupts?"
    r"|testing|software|sdlc|agile|design patterns?|singleton|bugs?|programs?|code|schema|ping|nat"
    r"|oauth\w*|quer(?:y|ies)|indexing|comparable|comparator|promises?|async|await|\w+exception|dom"
    r"|browsers?|continuous integration|truncate|script tag"
    r"|programming languages?|stored procedures?|waterfall|dll|json|xml|protocols?|piggybacking"
)
MODELS = (
    r"loss functions?|train(?:ing)? (?:a|the|your) model|(?:corrupt|your) model|feedback loops?"
    r"|ml|class imbalance|imbalanced|datasets?|missing (?:values|data)|data leakage"
    r"|calibration curve"
    r"|knn|nearest neighbou?rs?|boosting"
)
BEHAVIORAL = (
    r"tell me about|about yourself|a time (?:when|you|that)|have you ever"
    r"|your (?:greatest |biggest )?"
    r""
    r"(?:strengths?|weakness\w*|career|goals?|hobbies|manager|team|colleagues?|salary|experience|role)"
    r"|why (?:do you want|should we|are you|did you|this|our)|where do you see|describe a (?:time"
    r"|situation|project|conflict)|what (?:motivates|would you do)|are you willing|relocat\w+"
    r"|expected salary|disagree\w*|conflicts?|proud|expectations|leadership|final[- ]year project"
    r"|(?:difficult|angry|unhappy) customers?|you(?:['’]ve| have) (?:solved|built)|^why \w+\?$"
    r"|favou?rite|(?:team|personal) challenge|skill gap|(?:handle|deal with) (?:projects?|pressure)"
)
TECHNICAL_TOPICS: Terms = (
    (
        "Databases and SQL",
        r"sql|databases?|dbms|acid|normali[sz]ation|index(?:es|ing)?|joins?|quer\w+",
    ),
    (
        "Object-oriented programming",
        r"oops?|object-oriented|inheritance|polymorphism|encapsulation",
    ),
    (
        "Operating systems",
        r"process(?:es)?|threads?|deadlocks?|memory|semaphores?|mutex|scheduling",
    ),
    (
        "Networks and the web",
        r"tcp|udp|https?|dns|network\w*|rest(?:ful)?|apis?|browsers?|oauth\w*",
    ),
    ("Languages and frameworks", r"java|python|c\+\+|javascript|react|node|spring|html|css|dom"),
    (
        "Tools and delivery",
        r"docker|kubernetes|git|linux|aws|cloud|continuous integration|testing|agile",
    ),
)
DESIGN_TOPICS: Terms = (
    ("Scaling and caching", r"scal\w+|cach\w+|load balanc\w+|sharding|rate limiter|cap theorem"),
    ("Services and APIs", r"micro-?services?|apis?|webhooks?|notifications?|message queues?"),
    ("Data pipelines", r"pipelines?|etl|warehouse|stream\w*|data ?lake|reporting"),
    (
        "Designing a product",
        r"(?:design|build) an? .*(?:system|service|shortener|platform|feature)",
    ),
)
PEOPLE_TOPICS: Terms = (
    ("About you", r"about yourself|strengths?|weakness\w*|hobbies|motivates|career|goals?"),
    ("Why this company", r"why (?:do you want|should we|this|our|\w+\?)|expectations|values"),
    ("Teamwork and conflict", r"conflicts?|disagree\w*|teams?|colleagues?|difficult customers?"),
    (
        "Challenges and mistakes",
        r"mistakes?|fail\w*|challeng\w+|difficult|pressure|problem|decisions?",
    ),
    ("Leadership", r"leadership|led|lead|mentor\w*|prioriti[sz]ed?"),
    ("Your projects", r"projects?|built|proud"),
)
ROUNDS: Terms = (
    (
        "Online test",
        r"online (?:assessment|test|coding)|coding test|aptitude (?:test|round)"
        r"|written test|nqt",
    ),
    (
        "Recruiter or phone screen",
        r""
        r"(?:recruiter|phone|telephonic|initial) (?:screen\w*|round|call|interview)",
    ),
    ("Group discussion", r"group discussion"),
    (
        "Coding or technical round",
        r""
        r"(?:technical|coding|dsa|data structures and algorithms) (?:interviews?|rounds?|screen)",
    ),
    ("System design round", r"(?:system )?design (?:interviews?|rounds?)"),
    (
        "Machine learning round",
        r""
        r"(?:machine learning|ml|ai)(?: system)?(?: design)? (?:interviews?|rounds?)",
    ),
    ("Managerial round", r"manager(?:ial)? (?:interviews?|rounds?)"),
    ("Behavioural round", r"behaviou?ral (?:interviews?|rounds?)|bar raiser|culture fit"),
    ("HR round", r"hr (?:interviews?|rounds?)"),
)

# Questions about getting the job, asked by readers and not by interviewers.
ABOUT_HIRING = re.compile(
    r"\b(?:i|my|one should)\b"
    r"|\b(?:appl(?:y|ying|ication)|eligib\w+|hired|hiring|recruit\w*|dress code"
    r"|rounds?|expect in|perks|benefits|work culture|working hours|certification|freshers|cut-?off"
    r"|package|ctc|selection process|interview process|interview questions?"
    r"|questions? (?:are )?asked|prepar\w+|crack|how (?:hard|difficult|long)"
    r"|(?:hard|difficult|tough)"
    r" (?:is|are|to)|interviews? (?:hard|difficult|tough|easy)|per year|sign up|log ?in|cookies?"
    r"|newsletter|subscribe|courses?|bootcamp|coaching|take-home|how to answer"
    r"|negative marking|bar raiser|section"
    r"|this team|the team (?:faces?|measures?)|your (?:solution|approach)|brute-force idea"
    r"|replace software)\b",
    re.I,
)
SALARY = re.compile(r"\bsalar(?:y|ies)\b", re.I)
STARTS_QUESTION = re.compile(
    r""
    r"(?:what|what's|why|how|when|where|which|who|can|could|do|does|did|is|are|have|has|would|should"
    r"|will|if|given|suppose|imagine|say|there|you|in|explain|describe|tell|write|design|implement"
    r"|for|walk|discuss|define|differentiate)\b",
    re.I,
)
INSTRUCTION = re.compile(
    r"(?:explain|describe|tell (?:me|us)|walk (?:me|us)|differentiate|define|give (?:me |us )?an"
    r"|provide (?:an )?examples?|enlist|list the|implement (?:an?|the)\b|design (?:an?|the)\b"
    r"|write (?:an?|the|code|sql)\b|given (?:an?|the|two|n|k)\b|you are given|say you have)\b",
    re.I,
)
# A question of no known kind is kept only when it stands on its own and asks for knowledge.
STANDS_ALONE = re.compile(
    r"(?:how (?:would you|do you|does|do|to)|what(?:'s| is| are| happens| does| do you)"
    r"|when would you|why (?:do|does|is|are|would)|can you|have you|explain|describe|define"
    r"|differentiate|walk|write|design|implement|given)\b(?! (?:it|this|that|they|these)\b)",
    re.I,
)
NUMBER = (
    r"(?:q(?:uestion)?\s*)?\d{1,3}(?:\s*[.):]|(?:\.\d{1,2})+[.):]?)\s"  # "1.", "Q2:" or "3.1.5"
)
MARKER = re.compile(rf"^\s*(?:#{{1,6}}\s+|[-*+•]\s+|>\s+)*(?:\**\s*{NUMBER}\s*)?", re.I)
NUMBERED = re.compile(rf"^\s*(?:[#*\-\s]*){NUMBER}", re.I)
IMAGE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
FIRST_LINK = re.compile(r"\[([^\]]{20,})\]\(")
LINK = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
NOTE = re.compile(r"\s*[(\[](?:solution|answer|leetcode|link|source|hint)[^)\]]*[)\]]\.?\s*$", re.I)
LABELS = re.compile(r"\s*\bhas video answer$|(?:\s*[—–|·]\s*\w{2,14})+$", re.I)
SENTENCE_END = re.compile(r"(?<=[.?!])[\"”’]?\s+")


@dataclass(frozen=True)
class WebPage:
    title: str
    url: str
    text: str
    published: str | None = None


@dataclass(frozen=True)
class FoundQuestion:
    text: str
    kind: Kind
    url: str
    full_text: str | None = None  # Set when a long question was cut.


@dataclass(frozen=True)
class Count:
    name: str
    pages: int


def _whole(pattern: str) -> re.Pattern[str]:
    return re.compile(rf"(?<![\w-])(?:{pattern})(?!\w)", re.I)


COMPILED = {
    terms: tuple((name, _whole(pattern)) for name, pattern in terms)
    for terms in (DSA, AI, TECHNICAL_TOPICS, DESIGN_TOPICS, PEOPLE_TOPICS, ROUNDS)
}
TOPICS_OF_KIND: dict[Kind, Terms] = {
    "dsa": DSA,
    "ai": AI,
    "system_design": DESIGN_TOPICS,
    "behavioral": PEOPLE_TOPICS,
    "technical": TECHNICAL_TOPICS,
    "other": TECHNICAL_TOPICS,
}
KINDS: tuple[tuple[Kind, re.Pattern[str]], ...] = (
    ("behavioral", _whole(BEHAVIORAL)),
    ("ai", _whole("|".join((MODELS, *(pattern for _, pattern in AI))))),
    ("dsa", re.compile(CODING, re.I)),
    ("system_design", re.compile(rf"\b(?:{DESIGN})", re.I)),
    ("dsa", _whole("|".join(pattern for _, pattern in DSA))),
    ("technical", _whole(TECHNICAL)),
    ("behavioral", _whole(r"prioriti[sz]ed?|priorities")),
)


def kind_of(question: str) -> Kind:
    return next((kind for kind, pattern in KINDS if pattern.search(question)), "other")


def topics_of(question: str, kind: Kind) -> list[str]:
    return [name for name, pattern in COMPILED[TOPICS_OF_KIND[kind]] if pattern.search(question)]


def mentions(company: str, text: str) -> int:
    """Also finds the initials of a long name, such as TCS for Tata Consultancy Services."""
    words = company.split()
    names = [company, "".join(word[0] for word in words)] if len(words) > 2 else [company]
    pattern = "|".join(re.escape(name) for name in names)
    return len(re.findall(rf"(?<!\w)(?:{pattern})(?!\w)", text, re.I))


def _clean(line: str) -> str:
    line = MARKER.sub("", IMAGE.sub(" ", line), count=1)
    if found := FIRST_LINK.match(line):
        line = found[1]  # What follows a linked question is a date or a count.
    line = LINK.sub(r"\1", line).replace("**", "").replace("`", "").replace("\\_", "_")
    line = LABELS.sub("", NOTE.sub("", " ".join(line.split())))
    line = line.strip(" \"“”'‘’*_|")
    return re.sub(r"^please (\w)", lambda found: found[1].upper(), line, flags=re.I)


def _shorten(text: str) -> str:
    """Whole sentences only, so a long problem is never cut in the middle."""
    kept = ""
    for sentence in SENTENCE_END.split(text):
        longer = f"{kept} {sentence}".strip()
        if len(longer) > MAX_QUESTION:
            break
        kept = longer
        if sentence.endswith("?") and not INSTRUCTION.match(kept):
            following = text[len(kept) :].lstrip(' "”')
            if not STARTS_QUESTION.match(following):
                break  # What follows a question is usually its answer or a remark.
    return kept.strip(' "“”')


def _is_question(text: str, listed: bool, company: str) -> bool:
    if not MIN_QUESTION <= len(text) <= MAX_QUESTION or len(text.split()) < 2:
        return False
    asks = text.endswith("?") and bool(STARTS_QUESTION.match(text))
    if not asks and not (listed and INSTRUCTION.match(text)):
        return False
    personal = bool(re.search(r"\byour?\b", text, re.I))
    if ABOUT_HIRING.search(text) or (SALARY.search(text) and not personal):
        return False
    # "What is TCS Ninja?" is about the company; "Why do you want to join TCS?" is a question.
    wanted = text.lower().startswith(("design", "why "))
    return personal or wanted or not mentions(company, text)


def questions_in(page: WebPage, company: str) -> list[FoundQuestion]:
    found: list[FoundQuestion] = []
    seen: set[str] = set()
    answering = False
    for full_line in page.text.splitlines():
        line = full_line[:MAX_LINE]
        if not line.strip():
            continue
        heading = line.lstrip().startswith("#")
        numbered = bool(NUMBERED.match(line))
        listed = heading or numbered or bool(re.match(r"\s*[-*+•>\"“]", line))
        if heading:
            answering = False
        elif answering and not numbered:
            continue  # The lines under a question are its answer.
        whole = _clean(line)
        text = _shorten(whole)
        if not _is_question(text, listed, company):
            continue
        kind = kind_of(text)
        if kind == "other" and not STANDS_ALONE.match(text):
            continue
        key = re.sub(r"\W+", " ", text.lower()).strip()
        if heading:
            answering = True
        if key in seen:
            continue
        seen.add(key)
        # A short line that was cut had an answer or a remark behind the question.
        cut = len(whole) > MAX_QUESTION and not text.endswith("?")
        found.append(FoundQuestion(text, kind, page.url, whole if cut else None))
    return found[:MAX_PER_PAGE]


def _counts(terms: Terms, texts: Sequence[str]) -> list[Count]:
    pages: dict[str, int] = defaultdict(int)
    for name, pattern in COMPILED[terms]:
        for text in texts:
            if pattern.search(text):
                pages[name] += 1
    return [Count(name, number) for name, number in pages.items()]


def topics(terms: Terms, pages: Iterable[WebPage]) -> list[Count]:
    """Most widely mentioned first."""
    found = _counts(terms, [page.text for page in pages])
    return sorted(found, key=lambda item: -item.pages)[:MAX_TOPICS]


def rounds(pages: Iterable[WebPage]) -> list[Count]:
    """In the order they usually happen."""
    return _counts(ROUNDS, [page.text for page in pages])


def merge(groups: Iterable[list[FoundQuestion]]) -> list[FoundQuestion]:
    """Take one from each page in turn, so one long page cannot fill the list."""
    queues = [list(group) for group in groups]
    result: list[FoundQuestion] = []
    seen: set[str] = set()
    while any(queues) and len(result) < MAX_QUESTIONS:
        for queue in queues:
            if queue:
                item = queue.pop(0)
                key = re.sub(r"\W+", " ", item.text.lower()).strip()
                if key not in seen:
                    seen.add(key)
                    result.append(item)
    return result[:MAX_QUESTIONS]
