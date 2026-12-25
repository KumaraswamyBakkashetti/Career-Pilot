const START_TIMEOUT_MS = 3000;
const PREFERRED_VOICE = /natural|google us english|samantha|aria|jenny/i;

/** Browsers never report the end of some utterances, so each one has a time limit. */
function speakingLimit(text: string): number {
  return 6000 + text.split(/\s+/).length * 700;
}

/**
 * Read text aloud, then call `done` exactly once, also when no voice works.
 * Returns a function that stops speaking without calling `done`.
 */
export function speakAloud(text: string, done: () => void): () => void {
  const synthesis = window.speechSynthesis;
  if (!synthesis || !window.SpeechSynthesisUtterance) {
    done();
    return () => {};
  }
  // Chrome can cut off long utterances, so sentences are spoken one at a time.
  const sentences = text.split(/(?<=[.?!])\s+/).filter(Boolean);
  const voices = synthesis.getVoices?.() ?? [];
  const voice =
    voices.find(
      (item) => item.lang === "en-US" && PREFERRED_VOICE.test(item.name),
    ) ?? voices.find((item) => item.lang === "en-US");
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Kept here because Chrome can garbage-collect an utterance before it ends.
  let current: SpeechSynthesisUtterance | null = null;

  const end = (notify: boolean) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    current = null;
    if (notify) done();
  };
  const giveUp = () => {
    if (finished) return;
    end(true);
    synthesis.cancel();
  };
  const next = () => {
    const sentence = sentences.shift();
    if (!sentence) {
      end(true);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(sentence);
    current = utterance;
    utterance.lang = "en-US";
    if (voice) utterance.voice = voice;
    utterance.onstart = () => {
      if (finished || current !== utterance) return;
      clearTimeout(timer);
      timer = setTimeout(giveUp, speakingLimit(sentence));
    };
    utterance.onend = () => {
      if (finished || current !== utterance) return;
      clearTimeout(timer);
      next();
    };
    utterance.onerror = () => {
      if (current === utterance) giveUp();
    };
    clearTimeout(timer);
    timer = setTimeout(giveUp, START_TIMEOUT_MS);
    synthesis.speak(utterance);
  };
  next();
  return () => {
    if (finished) return;
    end(false);
    synthesis.cancel();
  };
}
