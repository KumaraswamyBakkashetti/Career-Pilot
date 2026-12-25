const PREVIEW_EVERY_SECONDS = 1;
const PAUSE_SECONDS = 0.7;
const PRE_ROLL_SECONDS = 0.5;
const MAX_SEGMENT_SECONDS = 14;
const RETRY_SECONDS = 1.5;
const FAILURES_BEFORE_NOTICE = 3;

export function loudness(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

/** Follows background noise, so a fan or a quiet microphone does not look like speech. */
export class SpeechDetector {
  private floor = 0.005;

  hears(level: number): boolean {
    // Gaps between words pull the floor down at once; speech raises it only slowly.
    this.floor =
      level < this.floor
        ? level
        : Math.min(0.012, this.floor + (level - this.floor) * 0.002);
    return level > Math.max(0.01, this.floor * 2.5);
  }
}

type Chunk = { samples: Float32Array; speech: boolean; level: number };

/**
 * Turns a running recording into text, one phrase at a time.
 *
 * Finished phrases are settled and never change again. Only the phrase being spoken is
 * transcribed repeatedly, and phrases are split at pauses so words are not cut in half.
 */
export class LiveTranscriber {
  private chunks: Chunk[] = [];
  private settled = "";
  private busy = false;
  private stopped = false;
  private failures = 0;
  private sinceRequest = 0;
  private wait = PREVIEW_EVERY_SECONDS;
  private request: Promise<void> = Promise.resolve();
  private readonly detector = new SpeechDetector();

  constructor(
    private readonly rate: number,
    private readonly options: {
      /** Resolves to null when this audio could not be transcribed this time. */
      transcribe: (chunks: Float32Array[]) => Promise<string | null>;
      onText: (settled: string, changing: string) => void;
      onUnavailable?: () => void;
    },
  ) {}

  push(samples: Float32Array): void {
    if (this.stopped) return;
    const level = loudness(samples);
    this.chunks.push({ samples, level, speech: this.detector.hears(level) });
    this.sinceRequest += samples.length / this.rate;
    if (this.busy) return;
    this.dropLeadingSilence();
    const heard = this.chunks.some((chunk) => chunk.speech);
    if (!heard || this.sinceRequest < this.wait) return;
    const length = this.seconds(this.chunks);
    if (this.trailingSilence() >= PAUSE_SECONDS)
      this.send(this.chunks.length, true);
    else if (length >= MAX_SEGMENT_SECONDS) this.send(this.quietestCut(), true);
    else this.send(this.chunks.length, false);
  }

  /** Stop updating. Resolves once a request already in progress has finished. */
  stop(): Promise<void> {
    this.stopped = true;
    return this.request;
  }

  private send(count: number, settle: boolean): void {
    this.busy = true;
    this.sinceRequest = 0;
    this.wait = PREVIEW_EVERY_SECONDS;
    this.request = this.options
      .transcribe(this.chunks.slice(0, count).map((chunk) => chunk.samples))
      .catch(() => null)
      .then((result) => {
        if (this.stopped) return;
        if (result === null) {
          this.wait = RETRY_SECONDS;
          this.failures += 1;
          if (this.failures === FAILURES_BEFORE_NOTICE)
            this.options.onUnavailable?.();
          return;
        }
        this.failures = 0;
        const text = result.trim();
        if (settle) {
          this.chunks.splice(0, count);
          this.settled = [this.settled, text].filter(Boolean).join(" ");
          this.options.onText(this.settled, "");
        } else if (text)
          // Punctuation at a cut-off point is only a guess, and it flickers.
          this.options.onText(this.settled, text.replace(/[\s.,…-]+$/, ""));
      })
      .finally(() => {
        this.busy = false;
      });
  }

  private seconds(chunks: Chunk[]): number {
    return (
      chunks.reduce((total, chunk) => total + chunk.samples.length, 0) /
      this.rate
    );
  }

  /** Silence costs time to transcribe and tempts speech models to invent words. */
  private dropLeadingSilence(): void {
    const first = this.chunks.findIndex((chunk) => chunk.speech);
    let silent = first < 0 ? this.chunks.length : first;
    while (
      silent > 1 &&
      this.seconds(this.chunks.slice(1, silent)) >= PRE_ROLL_SECONDS
    ) {
      this.chunks.shift();
      silent -= 1;
    }
  }

  private trailingSilence(): number {
    let start = this.chunks.length;
    while (start > 0 && !this.chunks[start - 1]!.speech) start -= 1;
    return this.seconds(this.chunks.slice(start));
  }

  /** Someone speaking without a pause is split at the quietest recent moment. */
  private quietestCut(): number {
    const half = Math.floor(this.chunks.length / 2);
    let cut = half;
    for (let index = half; index < this.chunks.length; index++)
      if (this.chunks[index]!.level < this.chunks[cut]!.level) cut = index;
    return cut + 1;
  }
}
