// The sidebar as offices seen from the side, in pixel art: every space is a room with rows of desks,
// each with a monitor whose screen shows what its agent is doing (dark when the desk is free), and
// a corner with a couch and a coffee machine. An agent sits at its desk while it works or needs
// you, and walks over to the corner when it does not. The agents get their own panel of small
// cards below it.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, spaces, run, theme, props, settings, setAgentOrder } from "herdr";

// The same list and the same pick by address are in office-tabs and office-pane, so a tab and a
// pane show the animal that sits at the desk. Change all three together.
const ANIMALS = ["🦊", "🐙", "🦉", "🐧", "🦄", "🐢", "🦁", "🐼", "🐸", "🦖", "🐝", "🦝", "🐨", "🦔", "🐳", "🐯", "🦜", "🐺", "🦦", "🐞"];

// Every office gets one of these as the tint of its walls, picked from the space's id so it stays put.
const WALL_TINTS = ["#E8662A", "#F2A33A", "#6AA6A0", "#6C8FB5", "#B07A9E", "#8FA860"];
const wallTintOf = (id) => WALL_TINTS[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % WALL_TINTS.length];

const WALL = "#2E2824";
const PLATE_BORDER = "#4A443E";
const PLANKS = "#5A4636";
const PLANK_EDGE = "#7A6049";
const PLANK_SEAM = "#4A3A2C";

// The art is drawn at two screen pixels per art pixel. All sizes below are screen pixels.
const ART = "mods/office/art";
const DESK_WIDTH = 52;
const DESK_HEIGHT = 60;
// Room between two desks, so the workstations do not crowd each other.
const DESK_GAP = 24;
// A row is a strip of wall the desks stand against, then the floor under them.
const ROW_HEIGHT = 72;
const FLOOR_LINE = 60;
const SIDE_PADDING = 6;
// The rest corner at the right of the first row: a couch and a coffee machine with a window above.
const COUCH_WIDTH = 60;
const COUCH_HEIGHT = 24;
const COFFEE_WIDTH = 24;
const COFFEE_HEIGHT = 44;
const CORNER_WIDTH = COUCH_WIDTH + COFFEE_WIDTH + 12;
const WORKER_SIZE = 28;
const WALK_MILLISECONDS = 1800;

// A hex color with an alpha byte, for soft backgrounds. Anything else stays as it is.
const tint = (color, alpha) => (/^#[0-9a-f]{6}/i.test(color ?? "") ? color.slice(0, 7) + alpha : color);

const between = (low, high) => low + Math.random() * (high - low);

// Drops the status glyph or spinner an agent puts before its title ("✦ Fix login", "⠋ Thinking").
const clean = (text) => (text ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}~/]+/u, "").trim();

// What the agent says it is working on. A shell-style title (a path, user@host or the program's
// own name) says nothing, so then the tab or pane name is used.
function task(agent) {
  if (agent.pane_name) return agent.pane_name;
  const live = clean(agent.title);
  const useless = !live || live === agent.address || live === agent.program?.name || /^[~/]/.test(live) || live.includes("@");
  if (!useless) return live;
  const named = agent.tab_name && !/^\d+$/.test(agent.tab_name);
  return named ? agent.tab_name : agent.program?.name ?? agent.address;
}

function duration(milliseconds) {
  const minutes = Math.floor(milliseconds / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

const statusColor = (t, status) => ({ working: t.working, blocked: t.blocked, done: t.done, idle: t.idle }[status] ?? t.idle);

const seated = (agent) => agent.status === "working" || agent.status === "blocked";

// How many desks fit in a stretch of wall with a gap between them, and where the first one starts
// so the row sits in the middle of the stretch.
function fit(start, length) {
  const count = Math.max(1, Math.floor((length + DESK_GAP) / (DESK_WIDTH + DESK_GAP)));
  const used = count * DESK_WIDTH + (count - 1) * DESK_GAP;
  return { count, first: start + Math.max(0, Math.floor((length - used) / 2)) };
}

// Where everything in a room goes for a given width: the desks in the first row (next to the
// corner), the desks of any row under it, and where the corner's pieces stand.
function plan(width) {
  const firstRow = fit(SIDE_PADDING, width - CORNER_WIDTH - SIDE_PADDING * 2);
  const otherRows = fit(SIDE_PADDING, width - SIDE_PADDING * 2);
  const coffee = { x: width - SIDE_PADDING - COFFEE_WIDTH, y: FLOOR_LINE - COFFEE_HEIGHT };
  const couch = { x: coffee.x - 6 - COUCH_WIDTH, y: FLOOR_LINE - COUCH_HEIGHT };
  // Where an idle agent goes: the two couch seats, the coffee machine, then standing on the floor
  // in the gap after each desk of the first row.
  const standing = FLOOR_LINE - WORKER_SIZE + 2;
  const rest = [
    { x: couch.x + 8, y: couch.y - 14 },
    { x: couch.x + 32, y: couch.y - 14 },
    { x: coffee.x - 18, y: standing },
    ...Array.from({ length: firstRow.count }, (_, index) => ({
      x: firstRow.first + index * (DESK_WIDTH + DESK_GAP) + DESK_WIDTH + DESK_GAP / 2 - WORKER_SIZE / 2,
      y: standing,
    })),
  ];
  return { firstRow: firstRow.count, firstRowStart: firstRow.first, otherRows: otherRows.count, otherRowsStart: otherRows.first, coffee, couch, rest };
}

function deskCorner(index, layout) {
  const step = DESK_WIDTH + DESK_GAP;
  if (index < layout.firstRow) return { x: layout.firstRowStart + index * step, y: 0, row: 0 };
  const extra = index - layout.firstRow;
  const row = 1 + Math.floor(extra / layout.otherRows);
  return { x: layout.otherRowsStart + (extra % layout.otherRows) * step, y: row * ROW_HEIGHT, row };
}

const rowCount = (deskCount, layout) => (deskCount <= layout.firstRow ? 1 : 1 + Math.ceil((deskCount - layout.firstRow) / layout.otherRows));

export default class Office extends View {
  init(_props, cx) {
    this.spots = {};
    this.sidebarWidth = 384;
    this.width = 300;
    // Folded offices and folded agent groups are remembered between starts.
    this.folded = this.load("folded");
    this.foldedGroups = this.load("folded-groups");
    if (props()?.roster) {
      // The minutes in "working 3m" only move when we redraw.
      cx.timer.every(30000, (cx) => cx.notify());
      return;
    }
    cx.timer.every(1000, (cx) => this.wander(cx));
  }

  // A list of ids kept in localStorage. Anything that is not a list of strings counts as empty.
  load(key) {
    try {
      const list = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(list) ? list.filter((id) => typeof id === "string") : [];
    } catch {
      return [];
    }
  }

  toggle(key, list, id) {
    const next = list.includes(id) ? list.filter((each) => each !== id) : [...list, id];
    localStorage.setItem(key, JSON.stringify(next));
    return next;
  }

  // Once a second: an agent that is not at its desk picks a new place to go when it has stood long
  // enough at the last one. Two agents never take the same place.
  wander(cx) {
    const now = Date.now();
    const places = plan(this.width).rest.length;
    const everyone = agents();
    for (const space of spaces()) {
      const here = everyone.filter((agent) => agent.space === space.id);
      here.forEach((agent) => {
        if (seated(agent)) {
          delete this.spots[agent.address];
          return;
        }
        const spot = this.spots[agent.address];
        if (spot && now < spot.next) return;
        const taken = here.filter((other) => other !== agent && this.spots[other.address]).map((other) => this.spots[other.address].index);
        const free = Array.from({ length: places }, (_, index) => index).filter((index) => index !== spot?.index && !taken.includes(index));
        if (!free.length) return;
        const index = free[Math.floor(Math.random() * free.length)];
        this.spots[agent.address] = { index, arrive: now + WALK_MILLISECONDS, next: now + WALK_MILLISECONDS + between(3000, 9000) };
      });
    }
    cx.notify();
  }

  // Taken from the address, so the desk, the card, the tab and the pane show the same animal
  // without sharing any state.
  animal(address) {
    const sum = [...address].reduce((total, char) => total * 31 + char.charCodeAt(0), 7);
    return ANIMALS[Math.abs(sum) % ANIMALS.length];
  }

  // "working 4m", "needs you 1m", "done 12m", "idle 2h".
  state(agent, tab) {
    const since = agent.status === "working" ? tab?.working_since : tab?.changed_at;
    const word = { working: "working", blocked: "needs you", done: "done", idle: "idle" }[agent.status] ?? agent.status;
    return since ? `${word} ${duration(Date.now() - since)}` : word;
  }

  // A desk with its chair and monitor. The screen shows the agent's state, and is dark when the
  // desk is free. While it works a cursor blinks on the screen; while it needs you the screen flashes.
  desk(t, key, corner, agent, tab) {
    const status = agent ? (["working", "blocked", "done"].includes(agent.status) ? agent.status : "idle") : "empty";
    return div()
      .id(`desk-${key}`)
      .absolute()
      .left(corner.x)
      .top(corner.y)
      .w(DESK_WIDTH)
      .h(DESK_HEIGHT)
      .rounded(4)
      .when(agent?.focused, (el) => el.bg(tint(t.accent, "26")))
      .when(Boolean(agent), (el) => el
        .cursor_pointer()
        .hover((inner) => inner.bg(tint(t.accent, "1A")))
        .tooltip(`${task(agent)} · ${this.state(agent, tab)}`)
        .on_click(() => run("agent.focus", { terminal: agent.address })))
      .child(image(`${ART}/desk-${status}.svg`).absolute().left(0).top(0).w(DESK_WIDTH).h(DESK_HEIGHT))
      .when(status === "working", (el) => el.child(div()
        .id(`cursor-${key}`)
        .absolute()
        .left(30)
        .top(20)
        .w(4)
        .h(2)
        .bg("#6FCF8E")
        .loop("opacity", { from: 0.05, to: 1, period: 900 })))
      .when(status === "blocked", (el) => el.child(div()
        .id(`flash-${key}`)
        .absolute()
        .left(14)
        .top(10)
        .w(24)
        .h(16)
        .bg("#FF6B57")
        .loop("opacity", { from: 0, to: 0.35, period: 700 })));
  }

  // The animal itself, with nothing around it: the screen on its desk already shows the state. The
  // outer element only travels (it glides when its place changes); the inner one does the small
  // moves: glowing while it works, shaking its head when it needs you, hopping while it walks.
  worker(agent, place, walking) {
    return div()
      .id(`worker-${agent.address}`)
      .absolute()
      .left(place.x)
      .top(place.y)
      .w(WORKER_SIZE)
      .h(WORKER_SIZE)
      .cursor_pointer()
      .transition("left", { duration: WALK_MILLISECONDS, easing: "ease-in-out" })
      .transition("top", { duration: WALK_MILLISECONDS, easing: "ease-in-out" })
      .tooltip(`${task(agent)} · ${this.state(agent, undefined)}`)
      .on_click(() => run("agent.focus", { terminal: agent.address }))
      .child(div()
        .id(`body-${agent.address}`)
        .absolute()
        .left(0)
        .top(0)
        .w(WORKER_SIZE)
        .h(WORKER_SIZE)
        .flex()
        .items_center()
        .justify_center()
        .text_size(22)
        .when(agent.status === "working", (el) => el.loop("opacity", { from: 0.75, to: 1, period: 900 }))
        .when(agent.status === "blocked", (el) => el.loop("left", { from: -3, to: 3, period: 300 }))
        .when(walking && !seated(agent), (el) => el.loop("top", { from: 0, to: -3, period: 260 }))
        .child(this.animal(agent.address)));
  }

  // One row's wall and floor: the wall in the office's tint, a skirting board, then planks.
  rowBackground(key, row, width, wallTint) {
    const seams = Array.from({ length: Math.floor(width / 24) }, (_, index) =>
      div().absolute().left(12 + index * 24 + (row % 2) * 12).top(FLOOR_LINE + 4).w(1).h(ROW_HEIGHT - FLOOR_LINE - 4).bg(PLANK_SEAM));
    return div()
      .id(`row-${key}-${row}`)
      .absolute()
      .left(0)
      .top(row * ROW_HEIGHT)
      .w(width)
      .h(ROW_HEIGHT)
      .bg(WALL)
      .child(div().absolute().left(0).top(0).w(width).h(FLOOR_LINE).bg(tint(wallTint, "1F")))
      .child(div().absolute().left(0).top(FLOOR_LINE - 3).w(width).h(3).bg("#3A322C"))
      .child(div().absolute().left(0).top(FLOOR_LINE).w(width).h(ROW_HEIGHT - FLOOR_LINE).bg(PLANKS))
      .child(div().absolute().left(0).top(FLOOR_LINE).w(width).h(2).bg(PLANK_EDGE))
      .children(seams);
  }

  // One office: a name plate, then the rows of desks with the rest corner in the first one.
  room(t, space, here, width) {
    const now = Date.now();
    const dot = statusColor(t, space.status);
    const wallTint = wallTintOf(space.id);
    const count = (status) => here.filter((agent) => agent.status === status).length;
    const summary = [
      count("working") && `${count("working")} working`,
      count("blocked") && `${count("blocked")} needs you`,
      count("done") && `${count("done")} done`,
    ].filter(Boolean).join(" · ") || (here.length ? `${here.length} idle` : "nobody in");

    const layout = plan(width);
    // As many desks as fit in the first row; more rows only when more agents than that are in.
    const deskCount = Math.max(layout.firstRow, here.length);
    const corners = Array.from({ length: deskCount }, (_, index) => deskCorner(index, layout));
    const rows = rowCount(deskCount, layout);
    const lit = here.length > 0;
    const folded = this.folded.includes(space.id);

    // On the chair in front of its monitor while working or waiting for you; else wherever it
    // walked to. Before its first walk it waits on the couch or at the coffee machine.
    const placeOf = (agent, index) => {
      if (seated(agent)) return { place: { x: corners[index].x + 11, y: corners[index].y + 30 }, walking: false };
      const spot = this.spots[agent.address];
      if (!spot || spot.index >= layout.rest.length) return { place: layout.rest[index % 3], walking: false };
      return { place: layout.rest[spot.index], walking: now < spot.arrive };
    };

    // A plant and a clock where the lower rows leave room at their right end.
    const decor = Array.from({ length: rows - 1 }, (_, offset) => {
      const row = offset + 1;
      const used = Math.min(layout.otherRows, Math.max(0, deskCount - layout.firstRow - offset * layout.otherRows));
      const left = layout.otherRowsStart + used * (DESK_WIDTH + DESK_GAP);
      if (width - SIDE_PADDING - left < 22) return [];
      return [
        image(`${ART}/plant.svg`).absolute().left(width - SIDE_PADDING - 20).top(row * ROW_HEIGHT + FLOOR_LINE - 36).w(20).h(36),
        image(`${ART}/clock.svg`).absolute().left(width - SIDE_PADDING - 19).top(row * ROW_HEIGHT + 4).w(18).h(18),
      ];
    }).flat();

    return v_flex()
      .id(`room-${space.id}`)
      .flex_none()
      .overflow_hidden()
      .rounded(8)
      .border_4()
      .border_color(space.active ? t.accent : PLATE_BORDER)
      .bg(WALL)
      .child(h_flex()
        .id(`room-name-${space.id}`)
        .items_center()
        .gap(8)
        .pl(4)
        .pr(8)
        .py(5)
        .bg("#2A2724")
        .cursor_pointer()
        .on_click(() => run("space.select", { id: space.id }))
        // The arrow folds the office down to this plate; the rest of the plate selects the space.
        .child(div()
          .id(`fold-${space.id}`)
          .w(16)
          .h(16)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(4)
          .text_size(13)
          .text_color(t.muted)
          .hover((el) => el.bg(t.hover).text_color(t.foreground))
          .tooltip(folded ? "Unfold this office" : "Fold this office")
          .on_click((_event, cx) => {
            cx.stop_propagation();
            this.folded = this.toggle("folded", this.folded, space.id);
            cx.notify();
          })
          .child(folded ? "▸" : "▾"))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(13).font_semibold().text_color(space.active ? t.foreground : t.muted).child(space.name))
          .child(div().truncate().text_size(10.5).text_color(t.dim).child(space.branch ? `${summary} · ${space.branch}` : summary)))
        .when(folded, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child("folded")))
        .child(div().w(7).h(7).flex_none().rounded_full().bg(dot)))
      .child(div().h(3).bg(tint(wallTint, "AA")))
      .when(!folded, (el) => el.child(div().p(6)
        .child(div().relative().overflow_hidden().rounded(4).w(width).h(rows * ROW_HEIGHT).flex_none()
          .children(Array.from({ length: rows }, (_, row) => this.rowBackground(space.id, row, width, wallTint)))
          .child(image(`${ART}/window.svg`).absolute().left(layout.couch.x + 10).top(4).w(40).h(28))
          .child(image(`${ART}/couch.svg`).absolute().left(layout.couch.x).top(layout.couch.y).w(COUCH_WIDTH).h(COUCH_HEIGHT))
          .child(image(`${ART}/coffee.svg`).absolute().left(layout.coffee.x).top(layout.coffee.y).w(COFFEE_WIDTH).h(COFFEE_HEIGHT))
          .children(decor)
          .children(corners.map((corner, index) => {
            const agent = here[index];
            return this.desk(t, `${space.id}-${index}`, corner, agent, agent && space.tabs.find((tab) => tab.id === agent.tab));
          }))
          // The light: warm while someone is in, the whole room dark when nobody is.
          .child(div().absolute().left(0).top(0).size_full().bg(lit ? "#FFD98A0A" : "#000000A6"))
          .children(here.map((agent, index) => {
            const { place, walking } = placeOf(agent, index);
            return this.worker(agent, place, walking);
          })))));
  }

  // One agent as a small card: the same animal as in the office, what it works on, and its state.
  // A working agent looks busy: a bar keeps running along the bottom and dots type.
  card(t, agent, tab) {
    const color = statusColor(t, agent.status);
    const idle = agent.status === "idle";
    const working = agent.status === "working";
    return div()
      .id(`card-${agent.address}`)
      .relative()
      .overflow_hidden()
      .flex_none()
      .w(144)
      .h(44)
      .rounded(7)
      .border_1()
      .border_color(agent.focused ? t.accent : tint(color, idle ? "33" : "88"))
      .bg(agent.focused ? tint(t.accent, "1A") : tint(color, "12"))
      .cursor_pointer()
      .hover((el) => el.bg(t.hover))
      .on_click(() => run("agent.focus", { terminal: agent.address }))
      .child(div().id(`card-body-${agent.address}`).absolute().left(6).top(8).w(28).h(28).flex().items_center().justify_center()
        .text_size(22)
        .when(working, (el) => el.loop("opacity", { from: 0.75, to: 1, period: 900 }))
        .when(agent.status === "blocked", (el) => el.loop("left", { from: 4, to: 10, period: 300 }))
        .child(this.animal(agent.address)))
      .child(v_flex().absolute().left(39).right(6).top(6)
        .child(div().truncate().text_size(11.5).text_color(agent.focused ? t.foreground : t.muted).child(task(agent)))
        .child(h_flex().gap(4).items_center()
          .child(div().truncate().text_size(10).text_color(idle ? t.dim : color).child(this.state(agent, tab)))
          .when(working, (el) => el.child(div().id(`dots-${agent.address}`).text_size(10).font_bold().text_color(color).frames(["·", "· ·", "· · ·", "· ·"], 220)))))
      .when(working, (el) => el.child(div().id(`bar-${agent.address}`).absolute().left(0).bottom(0).h(2).bg(color).loop("width", { from: 8, to: 140, period: 1400 })));
  }

  // A group heading: the state's name, a rule to the edge and how many are in it. Clicking it folds
  // the group, and the count then ends in "›".
  groupHeading(t, group, count) {
    const color = group.status === "idle" ? t.muted : statusColor(t, group.status);
    const folded = this.foldedGroups.includes(group.status);
    return h_flex()
      .id(`group-${group.status}`)
      .gap(6)
      .items_center()
      .px(2)
      .pt(8)
      .pb(5)
      .cursor_pointer()
      .text_size(10.5)
      .font_bold()
      .text_color(color)
      .on_click((_event, cx) => {
        this.foldedGroups = this.toggle("folded-groups", this.foldedGroups, group.status);
        cx.notify();
      })
      .child(group.title)
      .child(div().flex_1().h(1).bg(tint(color, "66")))
      .child(folded ? `${count} ›` : `${count}`);
  }

  // The agents panel: the agents grouped by state, the ones that need you first, each group a row
  // of small cards that wraps.
  roster(t, everyone, rooms) {
    const groups = [
      { status: "blocked", title: "NEEDS YOU" },
      { status: "done", title: "DONE" },
      { status: "working", title: "WORKING" },
      { status: "idle", title: "IDLE" },
    ];
    const known = groups.map((group) => group.status);
    // An agent in a state not listed above goes with the idle ones.
    const groupOf = (agent) => (known.includes(agent.status) ? agent.status : "idle");
    const filled = groups.map((group) => ({ ...group, agents: everyone.filter((agent) => groupOf(agent) === group.status) })).filter((group) => group.agents.length);
    setAgentOrder(filled.flatMap((group) => group.agents).map((agent) => agent.address));
    const tabs = new Map(rooms.flatMap((space) => space.tabs).map((tab) => [tab.id, tab]));
    const busy = everyone.filter((agent) => agent.status === "working").length;
    const waiting = everyone.filter((agent) => agent.status === "blocked").length;
    return v_flex()
      .size_full()
      .min_h(0)
      .border_t(1)
      .border_color(t.border)
      .child(h_flex().flex_none().gap(8).items_center().px(16).pt(12).pb(2).text_size(11.5)
        .child(div().font_medium().text_color(t.dim).child("Agents"))
        .when(busy > 0, (el) => el.child(div().font_semibold().text_color(t.working).child(`${busy} busy`)))
        .when(waiting > 0, (el) => el.child(div().font_semibold().text_color(t.blocked).child(`${waiting} needs you`))))
      .child(v_flex()
        .id("roster")
        .flex_1()
        .min_h(0)
        .px(10)
        .pb(8)
        .overflow_y_scrollbar()
        .mode("always")
        .when(everyone.length === 0, (el) => el.child(div().px(6).pt(6).text_size(12).text_color(t.dim).child("No agents yet.")))
        .children(filled.map((group) => v_flex()
          .child(this.groupHeading(t, group, group.agents.length))
          .when(!this.foldedGroups.includes(group.status), (el) => el
            .child(h_flex().flex_wrap().gap(6).children(group.agents.map((agent) => this.card(t, agent, tabs.get(agent.tab)))))))));
  }

  render() {
    const t = theme();
    const everyone = agents();
    const rooms = spaces();
    if (props()?.roster) return this.roster(t, everyone, rooms);
    // What is left of the sidebar once the paddings and walls of a room are taken off.
    this.width = Math.max(200, Math.min(700, Math.round(this.sidebarWidth / (settings()?.zoom ?? 1)) - 40));
    return v_flex()
      .id("office-root")
      .size_full()
      .on_size_change((size, cx) => {
        if (Math.abs(size.width - this.sidebarWidth) < 1) return;
        this.sidebarWidth = size.width;
        cx.notify();
      })
      .child(v_flex()
        .id("office")
        .flex_1()
        .min_h(0)
        .px(10)
        .py(8)
        .gap(12)
        .overflow_y_scrollbar()
        .mode("always")
        .children(rooms.map((space) => this.room(t, space, everyone.filter((agent) => agent.space === space.id), this.width))));
  }
}
