import { spawn } from "node:child_process";

/**
 * Kiểm tra file media có audio stream hay không bằng FFmpeg native (không dùng shell).
 */
export async function probeHasAudioStream(
  ffmpegBin: string,
  filePath: string,
): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn(
      ffmpegBin,
      [
        "-v",
        "error",
        "-i",
        filePath,
        "-map",
        "0:a:0",
        "-t",
        "0.01",
        "-f",
        "null",
        "-",
      ],
      { stdio: ["ignore", "ignore", "ignore"] },
    );

    proc.on("error", () => resolve(false));
    proc.on("close", (code) => resolve(code === 0));
  });
}

/**
 * Chạy FFmpeg native trong thư mục tạm `workDir`, theo dõi tiến độ thực qua `-progress pipe:1`.
 */
export async function runNativeFFmpeg(params: {
  ffmpegBin: string;
  args: string[];
  workDir: string;
  totalDurationMs: number;
  onProgress: (percent: number) => void;
}): Promise<void> {
  const { ffmpegBin, args, workDir, totalDurationMs, onProgress } = params;
  const fullArgs = ["-y", "-nostdin", "-progress", "pipe:1", "-nostats", ...args];
  const totalDurationUs = Math.max(1, totalDurationMs * 1000);

  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBin, fullArgs, {
      cwd: workDir,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const stderrTail: string[] = [];
    let stdoutBuffer = "";
    let lastReported = -1;

    proc.stdout.on("data", (chunk: Buffer) => {
      stdoutBuffer += chunk.toString("utf8");
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? "";

      for (const line of lines) {
        if (line.startsWith("out_time_us=")) {
          const us = Number(line.slice("out_time_us=".length));
          if (Number.isFinite(us) && us > 0) {
            const ratio = Math.min(1, us / totalDurationUs);
            const pct = Math.min(92, Math.max(35, Math.round(35 + ratio * 57)));
            if (pct !== lastReported) {
              lastReported = pct;
              onProgress(pct);
            }
          }
        }
      }
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8").trim();
      if (!text) return;
      stderrTail.push(text);
      if (stderrTail.length > 25) stderrTail.shift();
    });

    proc.on("error", (err) => {
      reject(
        new Error(
          `Không chạy được FFmpeg native ("${ffmpegBin}"): ${err.message}`,
        ),
      );
    });

    proc.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        const detail = stderrTail.slice(-5).join(" | ");
        reject(
          new Error(
            `FFmpeg thoát với mã lỗi ${code ?? -1}${detail ? `: ${detail}` : ""}`,
          ),
        );
      }
    });
  });
}
