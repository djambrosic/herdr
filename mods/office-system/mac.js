// Reads this Mac's numbers. macmon (Homebrew, no root) gives the graphics load, the temperatures and
// every core; without it, top, vm_stat and sysctl still give the processor and memory. The parsing
// itself is in readings.js.

import { exec } from "herdr";
import { macmonReadings, topCpuPercent, vmStatMemory } from "./readings.js";

// Herdr may start without Homebrew's folders on its PATH, so the usual places are tried first.
const MACMON_PATHS = ["/opt/homebrew/bin/macmon", "/usr/local/bin/macmon", "macmon"];

export const MACMON_HINT = "brew install macmon";

// macmon waits one interval before it prints its sample, so the interval stays well under the
// two-second refresh, and the timeout stops a stuck run before the next one.
const MACMON_ARGUMENTS = ["pipe", "-s", "1", "-i", "500"];
const MACMON_TIMEOUT = 1500;

async function outputOf(command, args, options) {
  try {
    const result = await exec(command, args, options);
    return result.code === 0 ? result.stdout : null;
  } catch {
    return null;
  }
}

async function findMacmon() {
  for (const path of MACMON_PATHS) {
    if ((await outputOf(path, ["--version"])) !== null) return path;
  }
  return null;
}

async function readingsWithoutMacmon() {
  const [top, vmStat, memsize] = await Promise.all([
    outputOf("top", ["-l", "2", "-n", "0", "-s", "1"]),
    outputOf("vm_stat", []),
    outputOf("sysctl", ["-n", "hw.memsize"]),
  ]);
  const memoryReading = vmStatMemory(vmStat, memsize);
  return {
    cpuPercent: topCpuPercent(top),
    corePercents: [],
    cpuTemperature: null,
    gpuPercent: null,
    gpuTemperature: null,
    memory: memoryReading,
    memoryPercent: memoryReading?.percent ?? null,
  };
}

// Looks for macmon until it is found, so installing it while Herdr runs is picked up. When macmon
// is there but its sample is unreadable, the readings fall back to top and vm_stat for that round.
export function createMacSampler() {
  let macmon = null;
  return async function sample() {
    macmon ??= await findMacmon();
    if (!macmon) return { ...(await readingsWithoutMacmon()), hint: MACMON_HINT };
    const readings = macmonReadings(await outputOf(macmon, MACMON_ARGUMENTS, { timeout: MACMON_TIMEOUT }));
    return readings ?? (await readingsWithoutMacmon());
  };
}
