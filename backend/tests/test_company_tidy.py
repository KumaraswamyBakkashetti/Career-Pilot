"""Tidying reported questions: repeats become one, and different problems never do."""

import pytest

from app.modules.company.extract import FoundQuestion, kind_of
from app.modules.company.tidy import is_odd, merge, other_company


def merged(*texts: str) -> list[FoundQuestion]:
    found = [FoundQuestion(t, kind_of(t), f"https://{n}.example") for n, t in enumerate(texts)]
    return merge([[item] for item in found])


@pytest.mark.parametrize(
    ("one", "two"),
    [
        (
            "Explain the difference between Array and LinkedList",
            "What is the difference between an array and a linked list?",
        ),
        (
            "Explain the four pillars of OOPs with real-life examples.",
            "What are the four pillars of object-oriented programming?",
        ),
        ("Why TCS?", "Why do you want to join TCS?"),
        ("How would you reverse a linked list?", "Write a code to reverse a Singly Linked List."),
        (
            "Explain the bias-variance tradeoff and its impact on model performance.",
            "What is the bias-variance trade-off in machine learning?",
        ),
        ("Differentiate between bagging and boosting.", "Explain bagging vs. boosting."),
    ],
)
def test_the_same_question_in_other_words_is_shown_once(one: str, two: str) -> None:
    (kept,) = merged(one, two)
    assert kept.text == one and kept.also == ("https://1.example",)


@pytest.mark.parametrize(
    ("one", "two"),
    [
        ("Reverse a linked list.", "Reverse a linked list in groups of k."),
        ("Write code to reverse a linked list.", "Write code to reverse a doubly linked list."),
        ("What is a stack?", "Implement a stack using two queues."),
        ("What is an array?", "What is the difference between an array and a linked list?"),
        ("What is a hash table?", "Implement a hash table."),
        ("How do you handle exceptions in Python?", "How do you handle exceptions in Java?"),
        ("Tell me about yourself.", "Tell me about yourself and why you want to join TCS."),
        ("Design a URL shortener.", "Design a rate limiter."),
        ("What is supervised learning?", "What is unsupervised learning?"),
    ],
)
def test_different_questions_are_kept_apart(one: str, two: str) -> None:
    assert [item.text for item in merged(one, two)] == [one, two]


@pytest.mark.parametrize(
    ("text", "odd"),
    [
        ("How does this change if the input no longer fits in memory?", True),
        ("What was the impact on systems/processes?", True),
        ("Can you explain your thinking clearly? Do you listen to hints?", True),
        ("Explain Trade-offs: Articulate the advantages of each approach.", True),
        ("Write a code to find the middle element in a given Linked List “K.", True),
        ("Explain the concept of closures and " + "show how they can be used " * 3 + "meth", True),
        ("What is a deadlock, and how can you prevent it?", False),
        ("What is indexing and how does it improve query performance?", False),
        ("Tell me about a conflict. How did you resolve it?", False),
        ("Explain CAP theorem with a real outage you handled", False),
    ],
)
def test_odd_questions_are_recognised(text: str, odd: bool) -> None:
    assert is_odd(text) is odd


@pytest.mark.parametrize(
    ("text", "company", "name"),
    [
        ("Design a pipeline for data from Skyscanner's partners.", "Zeta Global", "Skyscanner"),
        ("Synchronize two hotel databases at Agoda.", "Zeta Global", "Agoda"),
        ("Tell me how you would scale search at Netflix.", "Zeta Global", "Netflix"),
        ("Design Netflix.", "Zeta Global", None),
        ("Why do you want to join TCS?", "Tata Consultancy Services", None),
        ("Why Tata Consultancy Services?", "TCS", None),
        ("Design an Amazon-like shop.", "Zeta Global", None),
        ("How do you tune an Oracle database?", "Zeta Global", None),
    ],
)
def test_other_companies_in_a_question_are_named(text: str, company: str, name: str | None) -> None:
    assert other_company(text, company) == name


def test_questions_about_web_pages_and_models_get_the_right_type() -> None:
    assert kind_of("Design a tooltip using only HTML and CSS without JavaScript.") == "technical"
    assert kind_of("How would you prioritize signals for an upsell propensity model?") == "ai"
    assert kind_of("Why business software, and why Zoho rather than a larger vendor?") == (
        "behavioral"
    )
