import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import * as readingsModule from "./readings.js";
import { coreWarnings, corePercents, cpuPercent, findSensorDirectory, gpuPercent, macmonReadings, memory, topCpuPercent, vmStatMemory, temperatureCelsius, warnings } from "./readings.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

test("cpu percent is the busy share between two samples of /proc/stat", () => {
  assert.equal(cpuPercent(fixture("stat-first.txt"), fixture("stat-second.txt")), 14);
});

test("cpu percent is unknown with only one sample", () => {
  assert.equal(cpuPercent(null, fixture("stat-first.txt")), null);
});

test("each core has its own percent from two samples of /proc/stat", () => {
  assert.deepEqual(corePercents(fixture("stat-first.txt"), fixture("stat-second.txt")), [87, 1, 5, 32, 7, 2, 17, 1, 3, 0, 1, 0]);
});

test("every core is unknown with only one sample", () => {
  assert.deepEqual(corePercents(null, fixture("stat-first.txt")), Array(12).fill(null));
});

test("memory used is the total minus what is available, in gigabytes, with its percent", () => {
  assert.deepEqual(memory(fixture("meminfo.txt")), { usedGigabytes: 6.4, totalGigabytes: 14.8, percent: 43 });
});

test("load is no longer read", () => {
  assert.equal(readingsModule.loadAverages, undefined);
  assert.equal(readingsModule.coreCount, undefined);
});

test("a sensor folder is found by the name inside it, whatever its hwmon number", () => {
  const names = { "/sys/class/hwmon/hwmon3": "nvme\n", "/sys/class/hwmon/hwmon7": "amdgpu\n", "/sys/class/hwmon/hwmon2": "k10temp\n" };
  assert.equal(findSensorDirectory(names, "k10temp"), "/sys/class/hwmon/hwmon2");
  assert.equal(findSensorDirectory(names, "amdgpu"), "/sys/class/hwmon/hwmon7");
});

test("a sensor that is missing has no folder", () => {
  assert.equal(findSensorDirectory({ "/sys/class/hwmon/hwmon3": "nvme\n" }, "k10temp"), null);
});

test("temperature is the millidegrees of the processor and graphics sensors in whole degrees", () => {
  assert.equal(temperatureCelsius(fixture("k10temp-temp1_input.txt")), 69);
  assert.equal(temperatureCelsius(fixture("amdgpu-temp1_input.txt")), 52);
});

test("temperature is unknown when the sensor file is missing or empty", () => {
  assert.equal(temperatureCelsius(null), null);
  assert.equal(temperatureCelsius("\n"), null);
});

test("gpu percent is the number in gpu_busy_percent", () => {
  assert.equal(gpuPercent(fixture("gpu_busy_percent.txt")), 23);
});

test("gpu percent is unknown when the file is missing", () => {
  assert.equal(gpuPercent(null), null);
});

const calm = { cpuPercent: 10, cpuTemperature: 50, gpuPercent: 10, gpuTemperature: 50, memoryPercent: 10 };

test("nothing warns while every reading is below its limit", () => {
  assert.deepEqual(Object.values(warnings(calm)).filter(Boolean), []);
});

test("a percent warns at 90 and not at 89, for cpu, gpu and memory", () => {
  for (const [reading, key] of [["cpu", "cpuPercent"], ["gpu", "gpuPercent"], ["memory", "memoryPercent"]]) {
    assert.equal(warnings({ ...calm, [key]: 89 })[reading], false, `${reading} at 89`);
    assert.equal(warnings({ ...calm, [key]: 90 })[reading], true, `${reading} at 90`);
  }
});

test("a temperature warns at 85 degrees and not at 84, for cpu and gpu", () => {
  for (const [reading, key] of [["cpuTemperature", "cpuTemperature"], ["gpuTemperature", "gpuTemperature"]]) {
    assert.equal(warnings({ ...calm, [key]: 84 })[reading], false, `${reading} at 84`);
    assert.equal(warnings({ ...calm, [key]: 85 })[reading], true, `${reading} at 85`);
  }
});

test("only the readings on the screen can warn", () => {
  assert.deepEqual(Object.keys(warnings(calm)).sort(), ["cpu", "cpuTemperature", "gpu", "gpuTemperature", "memory"]);
});

test("a core warns at 90 percent and not at 89, and an unknown core never warns", () => {
  assert.deepEqual(coreWarnings([89, 90, 100, null]), [false, true, true, false]);
});

test("a reading that is unknown never warns", () => {
  const unknown = { cpuPercent: null, cpuTemperature: null, gpuPercent: null, gpuTemperature: null, memoryPercent: null };
  assert.deepEqual(Object.values(warnings(unknown)).filter(Boolean), []);
});

test("a macmon sample gives the busy share of cpu, gpu and every core, memory and both temperatures", () => {
  assert.deepEqual(macmonReadings(fixture("macmon-pipe.json")), {
    cpuPercent: 11,
    corePercents: [16, 7, 19, 2, 0, 1, 17, 16, 14, 14],
    cpuTemperature: 31,
    gpuPercent: 11,
    gpuTemperature: 30,
    memory: { usedGigabytes: 14.1, totalGigabytes: 24, percent: 59 },
    memoryPercent: 59,
  });
});

test("without macmon, cpu percent is everything but idle on top's last CPU usage line", () => {
  assert.equal(topCpuPercent(fixture("top.txt")), 6);
});

test("without macmon, memory used is active, wired and compressor pages from vm_stat, out of hw.memsize", () => {
  assert.deepEqual(vmStatMemory(fixture("vm_stat.txt"), fixture("hw.memsize.txt")), { usedGigabytes: 12.6, totalGigabytes: 24, percent: 52 });
});

test("empty or broken macmon output gives no readings instead of an error", () => {
  for (const output of ["", "\n", "{\"cpu_active", "not json", "null"]) assert.equal(macmonReadings(output), null, JSON.stringify(output));
});

test("a reading missing from a macmon sample is unknown, the others still filled in", () => {
  const sample = JSON.parse(fixture("macmon-pipe.json"));
  delete sample.temp;
  delete sample.gpu_active_ratio;
  delete sample.pcpu_cores;
  const readings = macmonReadings(JSON.stringify(sample));
  assert.equal(readings.cpuPercent, 11);
  assert.equal(readings.cpuTemperature, null);
  assert.equal(readings.gpuTemperature, null);
  assert.equal(readings.gpuPercent, null);
  assert.deepEqual(readings.corePercents, [16, 7, 19, 2, 0, 1]);
});
