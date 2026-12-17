// Pure parsing of what Linux's /proc and /sys files contain, and of what macmon, top and vm_stat
// print on a Mac. No Herdr imports, so `node --test` can check it against saved copies of the real
// output.

// The numbers on the aggregate "cpu" line of /proc/stat: user, nice, system, idle, iowait, irq,
// softirq, steal. Guest time is already counted inside user, so it is left out.
const countersOf = (line) => line.trim().split(/\s+/).slice(1, 9).map(Number);

const IDLE_COUNTERS = [3, 4];

function busyAndTotal(counters) {
  const total = counters.reduce((sum, value) => sum + value, 0);
  const idle = IDLE_COUNTERS.reduce((sum, index) => sum + counters[index], 0);
  return { busy: total - idle, total };
}

const aggregateLine = (stat) => stat.split("\n").find((line) => line.startsWith("cpu "));
const coreLines = (stat) => stat.split("\n").filter((line) => /^cpu\d+ /.test(line));

function percentBetween(previousLine, currentLine) {
  const before = busyAndTotal(countersOf(previousLine));
  const after = busyAndTotal(countersOf(currentLine));
  const elapsed = after.total - before.total;
  if (elapsed <= 0) return null;
  return Math.round(((after.busy - before.busy) / elapsed) * 100);
}

// One percent per core, in core order. Every core is unknown without a sample to compare with.
export function corePercents(previousStat, currentStat) {
  const lines = coreLines(currentStat);
  const previousLines = previousStat ? coreLines(previousStat) : [];
  return lines.map((line, index) => (previousLines[index] ? percentBetween(previousLines[index], line) : null));
}

const KILOBYTES_PER_GIGABYTE = 1024 * 1024;

const oneDecimal = (value) => Math.round(value * 10) / 10;

function meminfoKilobytes(meminfo, key) {
  const match = meminfo.match(new RegExp(`^${key}:\\s+(\\d+)`, "m"));
  return match ? Number(match[1]) : null;
}

// Used memory is the total minus what programs could still get (MemAvailable counts reclaimable
// caches as free), which is what btop shows too.
export function memory(meminfo) {
  const total = meminfoKilobytes(meminfo, "MemTotal");
  const available = meminfoKilobytes(meminfo, "MemAvailable");
  if (!total || available === null) return null;
  const used = total - available;
  return {
    usedGigabytes: oneDecimal(used / KILOBYTES_PER_GIGABYTE),
    totalGigabytes: oneDecimal(total / KILOBYTES_PER_GIGABYTE),
    percent: Math.round((used / total) * 100),
  };
}

// The hwmon folder numbers change between boots, so a sensor is found by the name written in its
// "name" file. `namesByDirectory` maps each folder to the text of that file.
export function findSensorDirectory(namesByDirectory, sensorName) {
  const match = Object.entries(namesByDirectory).find(([, name]) => name?.trim() === sensorName);
  return match ? match[0] : null;
}

// The kernel reports temperatures in thousandths of a degree.
export function temperatureCelsius(text) {
  const millidegrees = Number.parseInt(text ?? "", 10);
  return Number.isFinite(millidegrees) ? Math.round(millidegrees / 1000) : null;
}

export function gpuPercent(text) {
  const percent = Number.parseInt(text ?? "", 10);
  return Number.isFinite(percent) ? percent : null;
}

const PERCENT_LIMIT = 90;
const TEMPERATURE_LIMIT = 85;

const atLeast = (value, limit) => value !== null && value >= limit;

export const coreWarnings = (percents) => percents.map((percent) => atLeast(percent, PERCENT_LIMIT));

// Which readings turn the warning colour. An unknown reading never does.
export function warnings(readings) {
  return {
    cpu: atLeast(readings.cpuPercent, PERCENT_LIMIT),
    cpuTemperature: atLeast(readings.cpuTemperature, TEMPERATURE_LIMIT),
    gpu: atLeast(readings.gpuPercent, PERCENT_LIMIT),
    gpuTemperature: atLeast(readings.gpuTemperature, TEMPERATURE_LIMIT),
    memory: atLeast(readings.memoryPercent, PERCENT_LIMIT),
  };
}

// The share of time the processors were busy between two samples of /proc/stat. One sample says
// nothing, because the counters only ever count up from boot.
export function cpuPercent(previousStat, currentStat) {
  if (!previousStat || !currentStat) return null;
  return percentBetween(aggregateLine(previousStat), aggregateLine(currentStat));
}

const BYTES_PER_GIGABYTE = 1024 * 1024 * 1024;

const ratioPercent = (ratio) => (Number.isFinite(ratio) ? Math.round(ratio * 100) : null);
const wholeDegrees = (value) => (Number.isFinite(value) ? Math.round(value) : null);

function memoryFromBytes(used, total) {
  if (!Number.isFinite(used) || !(total > 0)) return null;
  return {
    usedGigabytes: oneDecimal(used / BYTES_PER_GIGABYTE),
    totalGigabytes: oneDecimal(total / BYTES_PER_GIGABYTE),
    percent: Math.round((used / total) * 100),
  };
}

// One sample of `macmon pipe`, a line of JSON. Percents are the share of time busy ("active"), as
// on Linux and in top; macmon's own usage figure also scales by clock speed, so a slowed-down core
// that is busy all the time would look half idle. Cores are the efficiency ones first, then the
// performance ones.
export function macmonReadings(text) {
  let sample;
  try {
    sample = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof sample !== "object" || sample === null) return null;
  const cores = [...(sample.ecpu_cores ?? []), ...(sample.pcpu_cores ?? [])];
  const memoryReading = memoryFromBytes(sample.memory?.ram_usage, sample.memory?.ram_total);
  return {
    cpuPercent: ratioPercent(sample.cpu_active_ratio),
    corePercents: cores.map((core) => ratioPercent(core?.active_ratio)),
    cpuTemperature: wholeDegrees(sample.temp?.cpu_temp_avg),
    gpuPercent: ratioPercent(sample.gpu_active_ratio),
    gpuTemperature: wholeDegrees(sample.temp?.gpu_temp_avg),
    memory: memoryReading,
    memoryPercent: memoryReading?.percent ?? null,
  };
}

// `top -l 2` prints two samples; the first one counts from boot, so only the last is current.
export function topCpuPercent(text) {
  const idle = [...(text ?? "").matchAll(/^CPU usage:.*?([\d.]+)% idle/gm)].at(-1)?.[1];
  return idle === undefined ? null : Math.round(100 - Number(idle));
}

function vmStatPages(vmStat, label) {
  const match = vmStat.match(new RegExp(`^${label}:\\s+(\\d+)`, "m"));
  return match ? Number(match[1]) : null;
}

// Used is what Activity Monitor counts too: pages in active use, wired pages the system keeps, and
// what the compressor holds. Inactive pages are left out, because the system can take them back.
export function vmStatMemory(vmStat, memsize) {
  const pageSize = Number(vmStat?.match(/page size of (\d+) bytes/)?.[1]);
  if (!pageSize) return null;
  const pages = ["Pages active", "Pages wired down", "Pages occupied by compressor"].map((label) => vmStatPages(vmStat, label));
  if (pages.includes(null)) return null;
  const used = pages.reduce((sum, count) => sum + count, 0) * pageSize;
  return memoryFromBytes(used, Number.parseInt(memsize ?? "", 10));
}
