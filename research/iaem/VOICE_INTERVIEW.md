# Local voice interview prototype

This research workflow connects faster-whisper transcription to the existing MiniLM similarity baseline and draft keyword concepts. It uses the existing `speech/.venv` and `iaem/.venv` environments; it does not add an application API or interface. The files contain transcript data, so use recordings you have permission to process and keep the outputs private.

In Windows Command Prompt, from the project directory:

```bat
cd /d "C:\Users\KumaraswamyBakkashet\OneDrive - Zeta Global\Documents\CareerPilot\research\iaem"
.venv\Scripts\python.exe voice_interview.py transcribe --audio ..\speech\data\sample.wav --draft data\voice_demo\draft.json --review-file data\voice_demo\review.txt --local-files-only
notepad data\voice_demo\review.txt
```

Read the transcript, correct any mistakes, and save it. The sample answer is for the `sql_index` question. Then run:

```bat
.venv\Scripts\python.exe voice_interview.py evaluate --question-id sql_index --reviewed data\voice_demo\review.txt --confirm-reviewed --output data\voice_demo\feedback.json --local-files-only
type data\voice_demo\feedback.json
```

The confirmation flag means that you reviewed the text. To use your recording, replace `..\speech\data\sample.wav` with its real path and choose a matching question ID from `questions.json`. Input must be an uncompressed PCM WAV, mono or stereo, 8–48 kHz, at most 120 seconds and 20 MiB. `--local-files-only` requires the existing cached Whisper base and pinned MiniLM weights. Choose new output filenames for each run; existing files are never overwritten. If the first step creates the JSON but cannot create the review file, use new filenames on retry.

MiniLM similarity is not a grade or correctness measure. Keyword matching does not understand negation, paraphrases, or word forms reliably, and the bank still needs expert review. This workflow does not invoke the experimental NLI baseline. Model inputs may be truncated at 256 tokens. Do not use these signals for automated hiring or student decisions; validate with independently reviewed real interviews first.
