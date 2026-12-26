# Company search

A student enters a company and sees what public web pages report about its interviews: rounds, DSA topics, AI topics and questions. Up to five questions can be practised in a custom mock interview.

## Setup

Create a key at <https://app.tavily.com> and set `CP_TAVILY_API_KEY` in `.env`, then restart the backend. A new company costs four Tavily credits. Tavily's free plan had 1,000 credits a month in December 2026, which is about 250 new companies.

## How it works

1. The backend runs four web searches in a background job: role questions, coding questions, AI questions, and the interview process.
2. It keeps pages that name the company in the title or address, or at least three times in the text.
3. Fixed rules pick out questions and count topics (`backend/app/modules/company/extract.py`). No language model is involved, so every question is a sentence from the linked page. At most 15 questions are taken from one page.
   Job adverts are left out.
4. The result is saved for 30 days, or one day when some of the searches failed.

After changing the rules, increase `RULES_VERSION` in `service.py`, so that saved results are searched again.

## Limits

- "Reported" means that a website says so. It is not confirmed by the company, and pages can be old. Many of the pages are written by interview preparation sites, some of them probably with AI, and not by candidates.
- Topic numbers count pages that mention a topic. They are not the chance of being asked.
- The rules miss questions that are only a title, such as "Majority Element", and long stories without a list.
- Glassdoor, LeetCode, LinkedIn, Reddit, YouTube and similar sites are linked and never read.
- A student can start ten new searches a day. Saved companies do not count.

## Privacy

Only the company and the name of the target role are sent to Tavily. Resumes, answers, names and emails are not. Saved guides are shared between students and do not record who asked.
