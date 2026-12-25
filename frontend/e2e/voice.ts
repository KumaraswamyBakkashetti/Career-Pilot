import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** What the browser's pretend microphone hears: a little speech-like sound, then silence. */
export const VOICE_FILE = path.join(os.tmpdir(), "careerpilot-voice.wav");
const RATE = 16_000;

export default function writeVoice() {
  const samples = new Int16Array(RATE * 40);
  for (let at = RATE; at < RATE * 5; at++) {
    const time = at / RATE;
    const syllable = Math.max(0, Math.sin(2 * Math.PI * 3 * time));
    const voice =
      Math.sin(2 * Math.PI * 180 * time) +
      0.6 * Math.sin(2 * Math.PI * 720 * time) +
      0.3 * Math.sin(2 * Math.PI * 1900 * time);
    samples[at] = 9_000 * syllable * voice;
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.byteLength, 40);
  fs.writeFileSync(
    VOICE_FILE,
    Buffer.concat([header, Buffer.from(samples.buffer)]),
  );
}
