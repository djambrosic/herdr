// Reads this Linux machine's numbers from /proc and /sys, nothing installed and no root. The
// parsing itself is in readings.js.

import { exec, readTextFile } from "herdr";
import { corePercents, cpuPercent, findSensorDirectory, gpuPercent, memory, temperatureCelsius } from "./readings.js";

const HWMON = "/sys/class/hwmon";
const DRM = "/sys/class/drm";

async function listNames(directory) {
  try {
    const result = await exec("ls", [directory]);
    return result.code === 0 ? result.stdout.split("\n").filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function readOrNull(path) {
  try {
    return await readTextFile(path);
  } catch {
    return null;
  }
}

// The processor and graphics sensor folders, found by the name inside them.
async function findSensorDirectories() {
  const folders = (await listNames(HWMON)).map((name) => `${HWMON}/${name}`);
  const names = Object.fromEntries(await Promise.all(folders.map(async (folder) => [folder, await readOrNull(`${folder}/name`)])));
  return { cpu: findSensorDirectory(names, "k10temp"), gpu: findSensorDirectory(names, "amdgpu") };
}

// The first graphics card that reports how busy it is.
async function findGpuBusyPath() {
  const cards = (await listNames(DRM)).filter((name) => /^card\d+$/.test(name));
  for (const card of cards) {
    const path = `${DRM}/${card}/device/gpu_busy_percent`;
    if ((await readOrNull(path)) !== null) return path;
  }
  return null;
}

const readSensor = async (directory) => (directory ? temperatureCelsius(await readOrNull(`${directory}/temp1_input`)) : null);

// Finds the sensor files once, then every call to the returned function reads them again. CPU
// percent needs the sample before it, so the first call has none.
export function createLinuxSampler() {
  let found = null;
  let previousStat = null;
  return async function sample() {
    found ??= { sensors: await findSensorDirectories(), gpuBusyPath: await findGpuBusyPath() };
    const [stat, meminfo, gpuBusy, cpuTemperature, gpuTemperature] = await Promise.all([
      readOrNull("/proc/stat"),
      readOrNull("/proc/meminfo"),
      found.gpuBusyPath ? readOrNull(found.gpuBusyPath) : null,
      readSensor(found.sensors.cpu),
      readSensor(found.sensors.gpu),
    ]);
    const memoryReading = meminfo ? memory(meminfo) : null;
    const readings = {
      cpuPercent: stat ? cpuPercent(previousStat, stat) : null,
      corePercents: stat ? corePercents(previousStat, stat) : [],
      cpuTemperature,
      gpuPercent: gpuPercent(gpuBusy),
      gpuTemperature,
      memory: memoryReading,
      memoryPercent: memoryReading?.percent ?? null,
    };
    previousStat = stat;
    return readings;
  };
}
