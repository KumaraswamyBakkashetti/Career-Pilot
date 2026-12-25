const RATE = 16000;
const MAX_SECONDS = 120;

// Audio captured directly from the microphone is already decodable while recording.
export async function samplesToPcmWav(
  chunks: Float32Array[],
  rate: number,
): Promise<File> {
  // A recording stopped at the limit can run a moment over it; the rest is still good.
  const length = Math.min(
    chunks.reduce((total, chunk) => total + chunk.length, 0),
    rate * MAX_SECONDS,
  );
  if (!length) throw new Error("Invalid recording duration");
  const offline = new OfflineAudioContext(
    1,
    Math.min(Math.ceil((length * RATE) / rate), RATE * MAX_SECONDS),
    RATE,
  );
  const input = offline.createBuffer(1, length, rate);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= length) break;
    input.getChannelData(0).set(chunk.subarray(0, length - offset), offset);
    offset += chunk.length;
  }
  const source = offline.createBufferSource();
  source.buffer = input;
  source.connect(offline.destination);
  source.start();
  return encodeWav((await offline.startRendering()).getChannelData(0));
}

function encodeWav(samples: Float32Array): File {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const string = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  };
  string(0, "RIFF");
  view.setUint32(4, buffer.byteLength - 8, true);
  string(8, "WAVE");
  string(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  string(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(
      44 + i * 2,
      clamped < 0 ? clamped * 32768 : clamped * 32767,
      true,
    );
  });
  return new File([buffer], "interview-answer.wav", { type: "audio/wav" });
}

// Decode the browser's recording and produce the 16-bit PCM WAV accepted by the API.
export async function toPcmWav(recording: Blob): Promise<File> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(
      await recording.arrayBuffer(),
    );
    if (!decoded.length || decoded.duration > MAX_SECONDS + 1)
      throw new Error("Invalid recording duration");
    const frames = Math.min(
      Math.ceil(decoded.duration * RATE),
      RATE * MAX_SECONDS,
    );
    const offline = new OfflineAudioContext(1, frames, RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const samples = (await offline.startRendering()).getChannelData(0);
    return encodeWav(samples);
  } finally {
    await context.close();
  }
}
