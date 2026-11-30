# CareerPilot pilot interview: collection form template

Copy this template into your chosen form tool. **Before publishing**, your supervisor must approve the study and complete the bracketed fields. Configure the form to avoid collecting names, email addresses, login IDs, IP addresses, or automatic identifying metadata where the chosen platform permits. Check the platform's actual settings; this template does not create an online form.

## Participant information

You are invited to help test a research prototype for feedback on technical interview answers. The study asks you to answer five questions in writing. Your answers may be scored independently by two reviewers and used to evaluate research models. Participation is voluntary and there is no penalty for declining or stopping.

- Research team and contact: **[team name and contact]**
- Supervisor and approval/reference, if applicable: **[complete before collection]**
- Estimated time: **[team to establish during pilot]**
- Storage location and who can access the data: **[complete]**
- Retention period and deletion process: **[complete]**
- Publication/sharing: **[specify exactly what may be published or shared]**
- Withdrawal deadline and procedure, including limits after data are de-identified or aggregated: **[complete]**
- Assistance policy and how responses will be used: **[complete]**

Please do not include your name, email address, phone number, employer, or other identifying information in an answer. If you do not know an answer, write “I don't know.” Please answer in your own words and follow the assistance policy above.

## Consent (required, single choice)

“I have read the study information above, understand that participation is voluntary, and agree to the described use of my responses.”

- I agree and want to participate.
- I do not agree.

Configure the form so a “do not agree” response ends the form before the interview questions. Do not collect answers from participants who decline. Obtain consent again if the approved use materially changes.

## Participant code (required, short text)

Enter the research team's assigned pseudonymous participant code. Do not enter your name or email address. The team maintains any optional contact-to-code mapping separately in restricted storage.

## Assistance (required, single choice)

- No outside assistance
- Course notes or documentation
- Another person
- AI tool
- Prefer not to say

## Interview questions (long text; required; allow “I don't know”)

1. **sql_index:** What is a database index, and what are its trade-offs?
2. **sql_join:** What does an inner join return?
3. **python_mutable:** Explain mutable and immutable objects in Python.
4. **http_methods:** How do HTTP GET and POST generally differ?
5. **api_auth:** How do authentication and authorization differ?

Keep the question IDs in the team's export mapping. Do not show reference answers or scoring rubrics to participants during collection unless the approved protocol requires it. Ask all participants the same questions for this initial form; additional question sets can be made after reviewing the draft bank and the split design.

## Closing message

Thank you for participating. If you have questions or want to withdraw, contact **[study contact]** using the procedure and deadline described above.

## Coordinator export checklist

1. Confirm an affirmative consent record under the approved protocol; do not place contact identifiers in the answer workbook.
2. Generate a unique answer ID for each participant/question pair; retain the participant code and question ID. Create one row per answer, not one row per form submission.
3. Record the assistance field separately for each answer if it applies to the whole response. Remove direct identifiers before sharing with reviewers.
4. Send separate answer copies to independent raters; keep their ratings hidden from each other until submitted. Preserve both ratings and adjudication history.
5. Group questions and participants by split before training/evaluation; the same participant and question must not appear in multiple splits for the primary unseen-question/student test. For the first five-question pilot, reserve distinct questions and participants or defer test evaluation until additional questions and participants are collected; a full crossed set cannot be split both ways without excluding cross-boundary records.
