# Local interview practice preview

## Structured interview

In **My profile**, select a target role and upload and process a PDF or DOCX resume. Confirm any detected skills you want the interviewer to use. From the dashboard, choose **Start a mock interview**, or pick a type on the **Mock interviews** page. The setup shows the active resume, selected role, and the project text extracted from an explicitly labeled projects section. Review this context, choose the skill for the technical round, select a DSA or AI final round, and confirm its use. If no projects section is found, the interviewer asks you to describe a project instead.

| Type | Rounds | Scored |
| --- | --- | --- |
| Full | Introduction, projects, technical, DSA or AI | Yes |
| Technical | Technical, DSA or AI | Yes |
| Behavioral | Teamwork, challenges, leadership | Yes |
| HR | Motivation, strengths, career goals | No, tips only |
| Custom | One to five questions you write, asked as written | No, tips only |

HR and custom answers are not scored because, in our trials, the local model passed vague answers about as often as strong ones. Practising one skill from the plan opens the technical type.

The full interview follows an internal outline: introduction, projects, role-specific technical questions, and a DSA or AI question. Each topic has a follow-up, and a very brief follow-up answer gets at most one extra clarification. The session has a maximum of 12 turns. The local language model generates follow-ups and most questions using the role, confirmed skills, project excerpt, and conversation history. It is instructed to refer to the latest answer and avoid repetition, but relevance and factual accuracy are not guaranteed. The DSA round uses a prepared two-sum problem; the candidate explains their solution aloud, and the app does not execute code. Resume projects are treated as unverified. Project extraction depends on recognized headings and can miss content; inspect the context before starting.

The setup screen loads the speech model, lets you test the microphone, and offers four choices: read questions aloud, finish an answer after a pause, check each answer before the next question, or type answers. If speech recognition is unavailable, the interview uses typed answers.

Questions are spoken by the browser and always shown. If no voice works, listening starts anyway. While you speak, each phrase is transcribed about once a second. A phrase is settled at the next pause and does not change afterwards; paler words may still change. After about five quiet seconds the answer ends, with a visible countdown that speaking cancels. **Done speaking** always works, and answers are limited to two minutes. The complete recording is then transcribed again with the more accurate model, and that version is the one saved. Previews and final transcription share one local model, so updates slow down on a busy computer.

If transcription fails, the recording stays in the page so you can try again, record again or type. Finished answers are saved in MongoDB as you go. An interrupted interview can be continued from the setup screen; the answer being given at the time is lost. **End interview** transcribes the current recording, saves the conversation and opens the results, after which it cannot be continued. No audio is kept.

### Results and scoring

A finished interview is scored automatically, usually in 10 to 30 seconds. Every answer is listed below the scores and can be corrected; the page warns before you leave with unsaved corrections and marks scores that describe the earlier wording. Only rounds you corrected are scored again.

Each round has a short checklist, such as "testing or results". For a written technical question, the checklist is four key facts about that question. The language model is asked about each point in four ways, and a point counts only when all four agree. The score is 1 to 9, from the share of points found, and the points not found become the advice. There is no communication score, because the model passed almost every answer.

This replaced a single request for a score from 1 to 10, which gave vague and incorrect answers about the same score as strong ones. The checklist was tuned on 13 short interviews written by the developers and then tried on four new ones, which it ranked as intended (1.5, 2.0, 4.2 and 8.2). That is a sanity check, not a validation: no real candidates or independent graders were involved, and an answer that is confident, specific and wrong can still score too high.

### What to practise next

The dashboard and the results page show the first skills to practise, with a reason and, where the knowledge graph has one, a learning link. The **Roadmap** page has the whole list. **Practise** opens the interview setup with that skill selected. A scored technical round updates the list; correcting or deleting the interview updates it too. See [ADR-007](architecture/ADR-007-coaching-loop.md) for the rule, the scoring check and the limits.

## Single-question practice

Sign into the student workspace, choose an interview question, and click **Start voice interview**. The browser speaks the question and asks for microphone permission; answer when listening begins. The app tries to detect when you finish speaking, or you can select **Done speaking**. It transcribes automatically. Review and correct the transcript, check the review box, and select **Compare with reference**. A pause of about five seconds after speech ends the answer; background noise or quiet speech may affect detection. There is a two-minute limit. You can also upload a PCM WAV file. Microphone access requires browser permission and localhost or HTTPS; spoken questions require browser speech synthesis. The browser converts recordings to PCM WAV before upload. This preview requires the backend to run on the host, alongside the existing local research environments. Single-question similarity feedback needs the local research environment, so it is unavailable in Docker and production. Structured interviews work there when a language model and an OpenAI-compatible speech server are configured.

For the setup already used in this project, start databases in Command Prompt at the repository root:

```bat
docker compose up -d --wait --wait-timeout 240
```

In a second Command Prompt start the backend on the host (not the Docker `app` profile):

```bat
cd /d "C:\Users\KumaraswamyBakkashet\OneDrive - Zeta Global\Documents\CareerPilot\backend"
.venv\Scripts\python.exe -m app
```

In a third Command Prompt start the frontend:

```bat
cd /d "C:\Users\KumaraswamyBakkashet\OneDrive - Zeta Global\Documents\CareerPilot\frontend"
npm.cmd run dev
```

Open `http://127.0.0.1:5173`, sign in or register, and select **Start a mock interview** on your dashboard. For a first test, select the SQL database index question and upload `research\speech\data\sample.wav`. Your existing `research\speech\.venv` and `research\iaem\.venv` need the faster-whisper and sentence-transformers dependencies respectively, and a Whisper model and the pinned MiniLM model must already be in their local Hugging Face caches. The most accurate installed Whisper model is used (`small.en`, `small`, `base.en`, `base`, `tiny.en`, then `tiny`); set the environment variable `CP_LOCAL_SPEECH_MODEL` before starting the backend to choose another. The server never downloads model weights. See [speech setup](../research/speech/README.md) and [voice research workflow](../research/iaem/VOICE_INTERVIEW.md). If a model or environment is missing, the preview reports that it is unavailable. Restart the backend after changing code or environments.

Uploaded files must be uncompressed mono/stereo PCM WAV, 8–48 kHz, no more than 120 seconds and 20 MiB. The server uses authenticated endpoints, temporary local files removed after each request, and no attempt history; the transcript and feedback remain visible in the browser until changed or signed out. First inference can take time while models load. One model request at a time is allowed per backend process. Single-question practice is a local research preview.

With automatic conversation enabled, the local language model uses each unreviewed transcription and earlier turns to generate the next question, which the browser speaks automatically. Select **End conversation** to stop and open the results; an answer still being recorded or processed is discarded. You can also select **View results** after a completed answer, correct any answer there, and compare the opening one with its reference. Edits remain in the current session, not saved history. Transcription errors can affect follow-ups. To review each answer before continuing, turn off automatic continuation, then select **Ask a follow-up question** after reviewing. Up to five follow-ups are supported per session. Follow-up answers can be transcribed and reviewed but are not scored against the original question's reference. The model may produce repetitive or inaccurate questions; this is a research preview.

### Local language-model setup

Install [Ollama for Windows](https://ollama.com/download/windows) and open a new Command Prompt. Ollama normally runs in the background after installation. Download the model once:

```bat
ollama pull qwen2.5:1.5b
ollama list
```

Restart the CareerPilot backend after updating the application. The backend connects to Ollama at `CP_INTERVIEW_LLM_URL` (`http://127.0.0.1:11434` by default) and does not automatically download a model. If Ollama is not running, start the Ollama application; `ollama serve` is an alternative if it is not already running. The model is approximately 1 GB, with additional disk and RAM needed by Ollama. To use another model installed in Ollama, set `CP_INTERVIEW_LLM_MODEL` before starting the backend. Only use a local model, as reviewed answers and earlier turns are sent to the local Ollama service. If the model is unavailable, the app shows an error. If it responds but keeps repeating itself, a structured interview continues with a question labelled **Prepared question**.

MiniLM similarity is not a correctness grade. Keyword matches may miss paraphrases and word forms or match contradictions; long text can be truncated. The question bank needs expert review. The experimental contradiction detector is not connected. Human review and evaluation with real, independently labeled interview answers are necessary before using these signals for consequential decisions.
