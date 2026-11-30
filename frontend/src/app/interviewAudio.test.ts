import { afterEach, expect, it, vi } from "vitest";
import { toPcmWav } from "./interviewAudio";

afterEach(() => vi.unstubAllGlobals());

it("encodes mono 16 kHz 16-bit PCM with a valid WAV header", async () => {
  const samples = new Float32Array([-1, 0, 1]);
  vi.stubGlobal(
    "AudioContext",
    class {
      decodeAudioData() {
        return Promise.resolve({ length: 3, duration: 3 / 16000 });
      }
      close() {
        return Promise.resolve();
      }
    },
  );
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      createBufferSource() {
        return { buffer: null, connect() {}, start() {} };
      }
      destination = {};
      startRendering() {
        return Promise.resolve({ getChannelData: () => samples });
      }
    },
  );
  const input = { arrayBuffer: async () => new ArrayBuffer(1) } as Blob;
  const file = await toPcmWav(input);
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
  const view = new DataView(bytes);
  expect(String.fromCharCode(...new Uint8Array(bytes, 0, 4))).toBe("RIFF");
  expect(view.getUint16(20, true)).toBe(1);
  expect(view.getUint16(22, true)).toBe(1);
  expect(view.getUint32(24, true)).toBe(16000);
  expect(view.getUint16(34, true)).toBe(16);
  expect([
    view.getInt16(44, true),
    view.getInt16(46, true),
    view.getInt16(48, true),
  ]).toEqual([-32768, 0, 32767]);
});
