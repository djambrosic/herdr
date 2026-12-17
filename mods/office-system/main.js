// A pixel-art monitor in the sidebar. Its screen shows how hard this computer works: processor,
// graphics, memory and every core, refreshed every two seconds, on Linux and on a Mac. The monitor is one image drawn on an
// art-pixel grid and shown at a whole-number scale, so its pixels stay square; the readings are real
// text laid over its screen, so they stay sharp, in the theme's colours.

import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, settings, theme, window } from "herdr";
import { createLinuxSampler } from "./linux.js";
import { createMacSampler } from "./mac.js";
import { coreWarnings, warnings } from "./readings.js";

const REFRESH_MILLISECONDS = 2000;

const ART = "mods/office-system/art";
// The monitor art's size and its screen rectangle, in art pixels (see art/monitor.svg).
const MONITOR = { width: 100, height: 94 };
const SCREEN = { x: 8, y: 8, width: 76, height: 64 };
// The art is meant for three screen pixels per art pixel; two is the fallback for a narrow sidebar.
// The layout gives the panel the height the monitor needs at three.
const LARGEST_SCALE = 3;
const SMALLEST_SCALE = 2;

const PANEL_MARGIN = 8;
const SCREEN_PADDING = 6;

const SAMPLERS = { linux: createLinuxSampler, macos: createMacSampler };

// Sizes below are in screen pixels at the largest scale; a smaller scale shrinks them with the monitor.
const SEGMENT_WIDTH = 5;
const SEGMENT_GAP = 1;
const MOST_SEGMENTS = 24;
const FEWEST_SEGMENTS = 2;

// The icons are drawn in mods/office-system/art at two screen pixels per art pixel; sizes are in art pixels.
const ICON_PIXEL = 2;
const ICONS = {
  cpu: { file: "chip", width: 9, height: 9 },
  gpu: { file: "graphics-card", width: 12, height: 7 },
  memory: { file: "memory", width: 12, height: 6 },
  thermometer: { file: "thermometer", width: 5, height: 10 },
};

const LINE_HEIGHT = 22;
const LINE_TEXT = 13;
const LABEL_WIDTH = 26;
const VALUE_WIDTH = 40;
const MEMORY_WIDTH = 92;
const TEMPERATURE_WIDTH = 44;
const CORE_HEIGHT = 18;
const CORE_TEXT = 12;
const CORE_LABEL_WIDTH = 24;
const CORE_VALUE_WIDTH = 34;
const CORE_COLUMN_GAP = 10;
const CORES_TOP = 4;
const HINT_TEXT = 11;
const GAP = 5;

const DASH = "—";

const NO_READINGS = {
  cpuPercent: null,
  corePercents: [],
  cpuTemperature: null,
  gpuPercent: null,
  gpuTemperature: null,
  memory: null,
  memoryPercent: null,
};

const percentText = (value) => (value === null ? DASH : `${value}%`);
const temperatureText = (value) => (value === null ? DASH : `${value}°`);

// How many bar segments fit in the space a bar may have, at the largest scale.
const segmentsIn = (space) => Math.max(FEWEST_SEGMENTS, Math.min(MOST_SEGMENTS, Math.floor(space / (SEGMENT_WIDTH + SEGMENT_GAP))));

export default class System extends View {
  init(_props, cx) {
    this.readings = NO_READINGS;
    this.panelWidth = 320;
    // Side effects stay off while `herdr-app check` loads the mod.
    if (checking()) return;
    const createSampler = SAMPLERS[window()?.platform];
    this.sample = createSampler ? createSampler() : async () => NO_READINGS;
    cx.timer.every(REFRESH_MILLISECONDS, async (asyncContext) => {
      try {
        this.readings = await this.sample();
      } catch {
        this.readings = NO_READINGS;
      }
      asyncContext.notify();
    });
  }

  // A size given for the largest scale, at the scale the monitor is drawn at now.
  sized(size) {
    return (size * this.scale) / LARGEST_SCALE;
  }

  // Filled segments in the muted theme colour, in the warning colour when the reading is high, so
  // orange only ever means a warning. Empty segments are dim.
  bar(t, percent, warns, segments, height) {
    const filled = percent === null ? 0 : Math.round((percent / 100) * segments);
    const color = warns ? t.blocked : t.muted;
    return h_flex()
      .flex_none()
      .gap(this.sized(SEGMENT_GAP))
      .children(Array.from({ length: segments }, (_, index) => div().w(this.sized(SEGMENT_WIDTH)).h(this.sized(height)).bg(index < filled ? color : t.border)));
  }

  icon(icon) {
    return image(`${ART}/${icon.file}.svg`).flex_none().w(this.sized(icon.width * ICON_PIXEL)).h(this.sized(icon.height * ICON_PIXEL));
  }

  line(icon, children) {
    return h_flex().items_center().gap(this.sized(GAP)).h(this.sized(LINE_HEIGHT)).text_size(this.sized(LINE_TEXT))
      .child(div().w(this.sized(LABEL_WIDTH)).flex_none().flex().items_center().child(this.icon(icon)))
      .children(children);
  }

  // A reading with a number, a bar, a thermometer and a temperature.
  reading(t, icon, percent, percentWarns, temperature, temperatureWarns, segments) {
    const color = (warns) => (warns ? t.blocked : t.foreground);
    return this.line(icon, [
      div().w(this.sized(VALUE_WIDTH)).flex_none().text_color(color(percentWarns)).child(percentText(percent)),
      this.bar(t, percent, percentWarns, segments, 10),
      h_flex().w(this.sized(TEMPERATURE_WIDTH)).flex_none().items_center().gap(this.sized(3))
        .child(this.icon(ICONS.thermometer))
        .child(div().text_color(color(temperatureWarns)).child(temperatureText(temperature))),
    ]);
  }

  core(t, index, percent, warns, segments) {
    return h_flex().items_center().gap(this.sized(GAP)).h(this.sized(CORE_HEIGHT)).text_size(this.sized(CORE_TEXT))
      .child(div().w(this.sized(CORE_LABEL_WIDTH)).flex_none().text_color(t.dim).child(`C${index}`))
      .child(div().w(this.sized(CORE_VALUE_WIDTH)).flex_none().text_color(warns ? t.blocked : t.foreground).child(percentText(percent)))
      .child(this.bar(t, percent, warns, segments, 8));
  }

  // The cores in two compact columns, filled down the left one first.
  cores(t, segments) {
    const percents = this.readings.corePercents;
    const warns = coreWarnings(percents);
    const half = Math.ceil(percents.length / 2);
    const column = (from, to) => v_flex().flex_1().min_w(0).children(percents.slice(from, to).map((percent, offset) => this.core(t, from + offset, percent, warns[from + offset], segments)));
    return h_flex().gap(this.sized(CORE_COLUMN_GAP)).pt(this.sized(CORES_TOP)).child(column(0, half)).child(column(half, percents.length));
  }

  screen(t) {
    const readings = this.readings;
    const warns = warnings(readings);
    const memory = readings.memory;
    const memoryText = memory ? `${memory.usedGigabytes}/${memory.totalGigabytes} GB` : DASH;
    const innerWidth = SCREEN.width * LARGEST_SCALE - SCREEN_PADDING * 2;
    const topSegments = segmentsIn(innerWidth - LABEL_WIDTH - VALUE_WIDTH - TEMPERATURE_WIDTH - GAP * 3);
    const memorySegments = segmentsIn(innerWidth - LABEL_WIDTH - MEMORY_WIDTH - GAP * 2);
    const coreSegments = segmentsIn((innerWidth - CORE_COLUMN_GAP) / 2 - CORE_LABEL_WIDTH - CORE_VALUE_WIDTH - GAP * 2);
    return v_flex()
      .absolute()
      .left(SCREEN.x * this.scale)
      .top(SCREEN.y * this.scale)
      .w(SCREEN.width * this.scale)
      .h(SCREEN.height * this.scale)
      .overflow_hidden()
      .p(this.sized(SCREEN_PADDING))
      .child(this.reading(t, ICONS.cpu, readings.cpuPercent, warns.cpu, readings.cpuTemperature, warns.cpuTemperature, topSegments))
      .child(this.reading(t, ICONS.gpu, readings.gpuPercent, warns.gpu, readings.gpuTemperature, warns.gpuTemperature, topSegments))
      .child(this.line(ICONS.memory, [
        div().w(this.sized(MEMORY_WIDTH)).flex_none().text_color(warns.memory ? t.blocked : t.foreground).child(memoryText),
        this.bar(t, readings.memoryPercent, warns.memory, memorySegments, 10),
      ]))
      .when(readings.corePercents.length > 0, (element) => element.child(this.cores(t, coreSegments)))
      // What to install for the readings that are missing, once and small.
      .when(Boolean(readings.hint), (element) => element.child(div().pt(this.sized(CORES_TOP)).text_size(this.sized(HINT_TEXT)).text_color(t.dim).child(readings.hint)));
  }

  render() {
    const t = theme();
    const zoom = settings()?.zoom ?? 1;
    const room = this.panelWidth / zoom - PANEL_MARGIN * 2;
    this.scale = Math.max(SMALLEST_SCALE, Math.min(LARGEST_SCALE, Math.floor(room / MONITOR.width)));
    return h_flex()
      .id("system-root")
      .size_full()
      .justify_center()
      .items_start()
      .p(PANEL_MARGIN)
      .border_t(1)
      .border_color(t.border)
      .on_size_change((size, cx) => {
        if (Math.abs(size.width - this.panelWidth) < 1) return;
        this.panelWidth = size.width;
        cx.notify();
      })
      .child(div()
        .relative()
        .flex_none()
        .w(MONITOR.width * this.scale)
        .h(MONITOR.height * this.scale)
        .child(image(`${ART}/monitor.svg`).absolute().left(0).top(0).size_full())
        .child(this.screen(t)));
  }
}
