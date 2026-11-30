# CareerPilot speech-to-text research starter

This is a local, CPU-only research prototype using pretrained Whisper through faster-whisper. It **does not train Whisper** and is not connected to the application or IAEM. The first model load downloads pretrained weights; audio is processed locally. Students should review/correct every transcript before using it for evaluation.

## Setup on Windows Command Prompt

From the project root:

```cmd
cd research\speech
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Record a short, consented test clip as uncompressed PCM `.wav` (mono or stereo, 8–48 kHz). Place it in the ignored `data` folder. The prototype accepts at most 120 seconds and 20 MiB. It does not record microphone audio itself.

```cmd
mkdir data
.venv\Scripts\python.exe transcribe.py --audio data\sample.wav --output data\transcript.json --language en
```

The first run downloads `base` weights from Hugging Face. The file `data\transcript.json` contains the draft transcript, segments, detected language, timing and model settings. It is private research data: store it with access controls and never commit audio or transcripts. The command refuses to overwrite an existing output. To rerun offline after weights are cached, choose a new output name and add `--local-files-only`:

```cmd
.venv\Scripts\python.exe transcribe.py --audio data\sample.wav --output data\transcript2.json --language en --local-files-only
```

`--model` selects a supported model size or local model directory. CPU/int8 and beam size 5 are fixed for this starter. The output currently records a model name but does not pin a Hub revision; for reproducible research, obtain a reviewed, version-pinned local model snapshot and record its revision/hash and package lock before benchmarking.

## Evaluate against a human transcript

Have a human listen to the recording and save a verified UTF-8 transcription in `data\reference.txt`, under the same approved privacy policy. Then:

```cmd
.venv\Scripts\python.exe evaluate.py --reference data\reference.txt --transcript data\transcript.json
.venv\Scripts\python.exe -m unittest -v test_speech
```

The evaluator outputs word error rate (WER) and character error rate (CER), including the counts and the text normalization policy. WER can exceed 1 if many words are inserted. CER includes spaces. These measures do not specifically measure technical-term accuracy; build a reviewed term-level reference and compare it separately before making claims about technical vocabulary. Review transcripts for omissions and invented speech, especially for silence, noise and unfamiliar terminology. A single clip or synthetic speech cannot establish real-world accuracy or performance across accents.

## Local smoke check

The prototype was run on CPU with the first 10 seconds of the public [faster-whisper `physicsworks.wav` test fixture](https://github.com/SYSTRAN/faster-whisper/tree/master/tests/data). It generated two nonempty transcript segments. This verifies that actual audio decoding and pretrained model inference work; the fixture has not been independently transcribed here, so no WER, accuracy, or technical-interview claim is made. PyAV is pinned because version 19 changed an API used by faster-whisper 1.2.1.

## Research status

The current functionality is a prototype and must not assign interview scores or modify student evidence. To evaluate properly, collect consented clips and human references from multiple speakers, hold out speakers across splits, record conditions and hardware, measure WER/CER and technical terms, and compare downstream answer grading on human versus corrected ASR transcripts. Establish a retention, withdrawal and access policy before collection. Fine-tuning is deferred until errors and data justify it.
