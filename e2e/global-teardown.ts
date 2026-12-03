import { existsSync, readFileSync, rmSync } from "node:fs";
import { RUNTIME_STATE_PATH, type E2ERuntimeState } from "./helpers/constants";

function killGroup(pid: number) {
  if (!pid) return;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    // Ignore if already exited.
  }
}

export default async function globalTeardown(): Promise<void> {
  if (!existsSync(RUNTIME_STATE_PATH)) return;
  try {
    const raw = readFileSync(RUNTIME_STATE_PATH, "utf8");
    const state = JSON.parse(raw) as E2ERuntimeState;
    killGroup(state.nextPid);
    killGroup(state.mockZoteroPid);
    if (state.tempDir) {
      rmSync(state.tempDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(RUNTIME_STATE_PATH, { force: true });
  }
}
