# Company search

A student enters a company and sees what public web pages report about its interviews: rounds, DSA topics, AI topics and questions. Up to five questions can be practised in a custom mock interview.

## Setup

Create a key at <https://app.tavily.com> and set `CP_TAVILY_API_KEY` in `.env`, then restart the backend. A new company costs four Tavily credits, and the same company for a second role costs two. Tavily's free plan had 1,000 credits a month in December 2026, which is about 250 new companies.

New searches stop after 950 in a calendar month (UTC), so the free plan is not exceeded. Change this with `CP_COMPANY_SEARCHES_PER_MONTH`. The `company_search_usage` collection has the number used each month.

## How it works

1. The backend runs four web searches in a background job: role questions, coding questions, AI questions, and the interview process.
2. It keeps pages that name the company in the title or address, or at least three times in the text.
3. Fixed rules pick out questions and count topics (`backend/app/modules/company/extract.py`). No language model is involved, so every question is a sentence from the linked page. At most 15 questions are taken from one page.
   Job adverts are left out.
4. The result is used for 90 days, or one day when some of the searches failed. After a week a student can ask for a new search.
5. A result is stored for a year. When a new search is not possible, for example because the credits are used up, the old result is shown with its date.
6. The text of the pages is kept for 90 days in `company_searches` and is never shown. Two of the four searches do not name the role, so other roles reuse them.

Each time a result is shown, `tidy.py` cleans its questions, so better rules there also work for saved results and cost no credits:

- The same question in other words is shown once, in its first wording, with links to every page that reports it. The words must match closely, because one more word can make another problem ("reverse a doubly linked list"). Some repeats therefore remain.
- Questions that need the text before them, advice to the reader and text that was cut off are left out.
- A question that names another well-known company is moved to the end and labelled. The list of names is fixed, so small companies are missed.

After changing `extract.py`, increase `RULES_VERSION` in `service.py`. Results are then made again from the saved page text, without new searches while that text is kept.

## The page

`frontend/src/app/companyPlan.ts` turns the result into steps with fixed rules: interview rounds in their usual order, the topics to study for each, and its questions. Questions reported by several pages come first, then those about widely mentioned topics. "Often" means at least 40% of the pages mention it, and "sometimes" at least 20%. With fewer than five pages or ten questions, only the questions are shown, with a warning.

A question is marked as practised when the student answered it, word for word, in one of their last 50 interviews.

## Hints and answers

Create a free key at <https://console.groq.com/keys> and set `CP_GROQ_API_KEY` in `.env`. Without it the buttons are hidden.

- A hint and an answer are written together the first time any student asks, by `openai/gpt-oss-120b` at Groq. They are saved in `question_answers` and shared by all students and companies.
- The free plan allowed 100 requests a day and 10 a minute in December 2026. One student can open 40 new answers a day. Saved answers do not count.
- Questions about the student's own life get steps for building an answer, and never a sample answer. In a test with 20 real questions, the model invented a story for all four such questions when it had room to answer. An answer that still reads like a personal story is thrown away.
- In that test the other 16 answers had no mistakes that we found, and the four programs passed checks with random data. That is a small test: answers can be wrong, and the page says so.
- Increase `ANSWER_VERSION` in `answers.py` after changing the instructions.

## Limits

- "Reported" means that a website says so. It is not confirmed by the company, and pages can be old. Many of the pages are written by interview preparation sites, some of them probably with AI, and not by candidates.
- Topic numbers count pages that mention a topic. They are not the chance of being asked.
- The rules miss questions that are only a title, such as "Majority Element", and long stories without a list.
- Glassdoor, LeetCode, LinkedIn, Reddit, YouTube and similar sites are linked and never read.
- A student can start ten new searches a day. Saved companies do not count.

## Privacy

Only the company and the name of the target role are sent to Tavily. Resumes, answers, names and emails are not. Only the text of a reported question is sent to Groq, and the server refuses text that is not in a saved guide. Saved guides are shared between students and do not record who asked.
