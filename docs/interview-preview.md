# Local interview practice preview

## Structured interview

In **My profile**, select a target role and upload and process a PDF or DOCX resume. Confirm any detected skills you want the interviewer to use. From the dashboard, choose **Start a mock interview**. The setup shows the active resume, selected role, and the project text extracted from an explicitly labeled projects section. Review this context, select a DSA or AI final round, and confirm its use. If no projects section is found, the interviewer asks you to describe a project instead.

The voice session follows an internal outline: introduction, projects, role-specific technical questions, and a DSA or AI question. Each topic has a follow-up, and a very brief follow-up answer gets at most one extra clarification. The session has a maximum of 12 turns. The local language model generates follow-ups and most questions using the role, confirmed skills, project excerpt, and conversation history. It is instructed to refer to the latest answer and avoid repetition, but relevance and factual accuracy are not guaranteed. The DSA round uses a prepared two-sum problem; the candidate explains their solution aloud, and the app does not execute code. Resume projects are treated as unverified. Project extraction depends on recognized headings and can miss content; inspect the context before starting.

Questions are spoken by the browser. The microphone meter reacts to input and the app tries to end a turn after roughly 4.5 seconds of silence; background noise, quiet speech, or thinking pauses can affect this, so **Done speaking** remains available. While recording, the browser periodically sends an accumulating audio preview to the existing local Whisper service; words appear in updates rather than true word-by-word streaming, and speed depends on the computer. Some browsers cannot decode an incomplete recording, in which case the final transcript is still produced after the answer. A final transcription replaces the preview and is used for the next question. These requests use the existing single local model slot, so a long preview can delay final transcription. After a completed answer, the next question is generated and spoken automatically. Completed structured answers are saved privately in MongoDB and can be reopened or deleted from **Interview history**. **End interview & view results** attempts to transcribe the current recording and saves the completed conversation; if transcription fails, earlier saved answers are still available. Transcript corrections must be saved from the reflection screen. No audio is kept in interview history. Structured interview answers are not graded; the separate single-question research baseline remains available through **Practice a single question instead**. Previously completed sessions were never stored and cannot be recovered through this history.

## Single-question practice

Sign into the student workspace, choose an interview question, and click **Start voice interview**. The browser speaks the question and asks for microphone permission; answer when listening begins. The app tries to detect when you finish speaking, or you can select **Finish answer**. It transcribes automatically. Review and correct the transcript, check the review box, and request research feedback. A pause of about three seconds after speech ends the answer; background noise or quiet speech may affect detection. There is a two-minute limit. You can also upload a PCM WAV file. Microphone access requires browser permission and localhost or HTTPS; spoken questions require browser speech synthesis. The browser converts recordings to PCM WAV before upload. This preview requires the backend to run on the host, alongside the existing local research environments. It is disabled in production and is unavailable in the current Docker backend image, which does not contain the research scripts or models.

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

Open `http://127.0.0.1:5173`, sign in or register, and select **Start a mock interview** on your dashboard. For a first test, select the SQL database index question and upload `research\speech\data\sample.wav`. Your existing `research\speech\.venv` and `research\iaem\.venv` need the faster-whisper and sentence-transformers dependencies respectively, and Whisper base and the pinned MiniLM model must already be in their local Hugging Face caches. The server never downloads model weights. See [speech setup](../research/speech/README.md) and [voice research workflow](../research/iaem/VOICE_INTERVIEW.md). If a model or environment is missing, the preview reports that it is unavailable. Restart the backend after changing code or environments.

Uploaded files must be uncompressed mono/stereo PCM WAV, 8–48 kHz, no more than 120 seconds and 20 MiB. The server uses authenticated endpoints, temporary local files removed after each request, and no attempt history; the transcript and feedback remain visible in the browser until changed or signed out. First inference can take time while models load. One model request at a time is allowed per backend process. This is a local single-process research preview, not a production deployment; it does not include rate limiting, durable history, or model services in Docker.

With automatic conversation enabled, the local language model uses each unreviewed transcription and earlier turns to generate the next question, which the browser speaks automatically. Select **End conversation** to stop and open the reflection screen; an answer still being recorded or processed is discarded. You can also open reflection after a completed answer with **View interview reflection**. Select a transcript to correct it and confirm the opening answer before requesting research feedback. Edits remain in the current session, not saved history. Transcription errors can affect follow-ups. To review each answer before continuing, turn off automatic continuation, then select **Ask a follow-up question** and **Start voice interview** after reviewing. Up to five follow-ups are supported per session. Follow-up answers can be transcribed and reviewed but are not scored against the original question's reference. The model may produce repetitive or inaccurate questions; this is a research preview.

### Local language-model setup

Install [Ollama for Windows](https://ollama.com/download/windows) and open a new Command Prompt. Ollama normally runs in the background after installation. Download the model once:

```bat
ollama pull qwen2.5:1.5b
ollama list
```

Restart the CareerPilot backend after updating the application. The backend connects only to Ollama on `127.0.0.1:11434` and does not automatically download a model. If Ollama is not running, start the Ollama application; `ollama serve` is an alternative if it is not already running. The model is approximately 1 GB, with additional disk and RAM needed by Ollama. To use another model installed in Ollama, set `CP_INTERVIEW_LLM_MODEL` before starting the backend. Only use a local model, as reviewed answers and earlier turns are sent to the local Ollama service. If the model is unavailable or produces unusable output, the app shows an error rather than substituting a predefined question.

MiniLM similarity is not a correctness grade. Keyword matches may miss paraphrases and word forms or match contradictions; long text can be truncated. The question bank needs expert review. The experimental contradiction detector is not connected. Human review and evaluation with real, independently labeled interview answers are necessary before using these signals for consequential decisions.
