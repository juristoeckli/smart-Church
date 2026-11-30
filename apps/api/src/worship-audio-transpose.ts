import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpegPath from "ffmpeg-static";
import { storedFileUploadLimit } from "./modules/file-storage/upload.js";

const maxSeconds = 20 * 60;
const timeoutMs = 45_000;
const sampleRate = 48_000;

export class WorshipAudioTransposeError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

export function validWorshipAudioShift(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value !== 0 && Math.abs(value) <= 6;
}

function runTranspose(binary: string, input: string, output: string, semitones: number) {
  const shiftedRate = Math.round(sampleRate * 2 ** (semitones / 12));
  const filter = [
    "aresample=" + sampleRate, "asetrate=" + shiftedRate, "aresample=" + sampleRate,
    "atempo=" + (sampleRate / shiftedRate).toFixed(9),
  ].join(",");
  return new Promise<void>((resolve, reject) => {
    const child = spawn(binary, [
      "-hide_banner", "-loglevel", "error", "-nostats", "-nostdin", "-xerror", "-progress", "pipe:1",
      "-protocol_whitelist", "file", "-f", "mp3", "-i", input,
      "-map", "0:a:0", "-vn", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1",
      "-filter_threads", "1", "-af", filter, "-c:a", "libmp3lame", "-b:a", "160k",
      "-t", String(maxSeconds + 1), "-fs", String(storedFileUploadLimit + 1), "-f", "mp3", output,
    ], { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let progress = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.setEncoding("utf8").on("data", chunk => { progress = (progress + chunk).slice(-4096); });
    child.once("error", () => {
      clearTimeout(timer);
      reject(new WorshipAudioTransposeError(503, "audio_processing_unavailable", "Audio processing is unavailable on this server."));
    });
    child.once("close", code => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new WorshipAudioTransposeError(504, "audio_transpose_timeout", "Audio processing took too long. Try a shorter MP3."));
      } else if (code !== 0) {
        reject(new WorshipAudioTransposeError(422, "invalid_mp3", "The source could not be decoded as an MP3."));
      } else {
        const lastTime = [...progress.matchAll(/^out_time_us=(\d+)$/gm)].at(-1)?.[1];
        if (!lastTime || !/^progress=end$/m.test(progress)) {
          reject(new WorshipAudioTransposeError(422, "invalid_mp3", "The source could not be decoded as an MP3."));
        } else if (Number(lastTime) >= maxSeconds * 1_000_000) {
          reject(new WorshipAudioTransposeError(422, "audio_duration_limit", "Choose an MP3 under 20 minutes."));
        } else {
          resolve();
        }
      }
    });
  });
}

export async function transposeWorshipMp3(inputData: Buffer, semitones: number) {
  if (!validWorshipAudioShift(semitones)) throw new WorshipAudioTransposeError(400, "invalid_shift", "Choose a pitch shift of one to six semitones.");
  if (!inputData.length || inputData.length > storedFileUploadLimit) {
    throw new WorshipAudioTransposeError(422, "audio_file_size", "Choose an MP3 up to 25 MiB.");
  }
  if (!ffmpegPath) throw new WorshipAudioTransposeError(503, "audio_processing_unavailable", "Audio processing is unavailable on this server.");
  const directory = await mkdtemp(join(tmpdir(), "smart-church-audio-"));
  try {
    const input = join(directory, "source.mp3");
    const output = join(directory, "transposed.mp3");
    await writeFile(input, inputData, { mode: 0o600 });
    await runTranspose(ffmpegPath, input, output, semitones);
    const result = await stat(output);
    if (!result.isFile() || !result.size || result.size > storedFileUploadLimit) {
      throw new WorshipAudioTransposeError(422, "audio_file_size", "Choose an MP3 up to 25 MiB.");
    }
    return await readFile(output);
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 2 });
  }
}
