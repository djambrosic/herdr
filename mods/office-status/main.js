// The status bar of the office layout: the machine, the branch, how many agents there are and a
// count for each state, the most urgent first. The palette key sits on the right in a keycap.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys } from "herdr";

// Most urgent first. The busy square blinks so a glance shows work is going on.
const STATES = [
  { status: "blocked", word: "needs you" },
  { status: "working", word: "busy" },
  { status: "done", word: "done" },
  { status: "idle", word: "idle" },
];

export default class OfficeStatus extends View {
  // The palette key as it is really bound. Without a binding there is no keycap, only "commands".
  paletteKey() {
    const mac = window()?.platform === "macos";
    const names = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const binding = keys().find((key) => key.section === "global" && key.action === "app.palette");
    const parts = binding && binding.keys.endsWith("--") ? [...binding.keys.slice(0, -2).split("-"), "-"] : binding?.keys.split("-");
    return parts ? parts.map((part) => names[part.toLowerCase()] ?? part.toUpperCase()).join("") : null;
  }

  render() {
    const t = theme();
    const space = spaces().find((each) => each.active);
    const everyone = agents();
    const separator = () => div().text_color(t.border).child("│");
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    const counts = STATES.map((state) => ({ ...state, count: everyone.filter((agent) => agent.status === state.status).length })).filter((state) => state.count > 0);
    const key = this.paletteKey();

    return h_flex().size_full().px(14).gap(10).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), (el) => el.child(separator()).child(div().max_w(220).truncate().child(label("branch", space.branch))))
      .child(separator())
      .child(`${everyone.length} ${everyone.length === 1 ? "agent" : "agents"}`)
      .children(counts.map((state) => {
        const color = t[state.status] ?? t.idle;
        return h_flex().id(`count-${state.status}`).gap(5).items_center().font_semibold().text_color(color)
          .child(div()
            .id(`square-${state.status}`)
            .size(6)
            .rounded(1)
            .bg(color)
            .when(state.status === "working", (square) => square.loop("opacity", { from: 0.15, to: 1, period: 1000 })))
          .child(`${state.count} ${state.word}`);
      }))
      .child(div().flex_1())
      .child(h_flex().id("palette").gap(6).items_center().cursor_pointer().text_color(t.dim).on_click(() => run("app.palette"))
        .when(Boolean(key), (el) => el.child(div().px(5).border_1().border_color(t.dim).rounded(4).text_size(10.5).child(key)))
        .child("commands"));
  }
}
