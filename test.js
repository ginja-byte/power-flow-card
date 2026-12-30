/**
 * Test harness for power-flow-card render logic.
 *
 * Mocks the browser globals the card file expects, then loads the card module.
 * The card registers itself with customElements (mocked), but we mainly want
 * to exercise the pure render functions with various hass + config inputs.
 */

// ---- Mock browser globals so the card file loads under node ---------------
global.window = global.window || {};
global.window.customCards = [];

// Minimal DOM so the card's in-place morph can be exercised without jsdom.
class FakeClassList {
  constructor(el) { this._el = el; }
  contains(name) {
    return (` ${this._el.getAttribute("class") || ""} `).includes(` ${name} `);
  }
}

class FakeNode {
  constructor(nodeType, nodeName) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = [];
    this.nodeValue = "";
    this.classList = new FakeClassList(this);
  }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get firstChild() { return this.childNodes[0] || null; }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    const idx = ref ? this.childNodes.indexOf(ref) : -1;
    if (idx === -1) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    return child;
  }
  removeChild(child) {
    if (!child) return child;
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) this.childNodes.splice(idx, 1);
    child.parentNode = null;
    return child;
  }
  replaceChild(neu, old) {
    const idx = this.childNodes.indexOf(old);
    if (idx >= 0) {
      if (neu.parentNode) neu.parentNode.removeChild(neu);
      this.childNodes[idx] = neu;
      neu.parentNode = this;
      old.parentNode = null;
    }
    return old;
  }
  cloneNode(deep) {
    if (this.nodeType === 3 || this.nodeType === 8) {
      const t = new FakeNode(this.nodeType, this.nodeName);
      t.nodeValue = this.nodeValue;
      return t;
    }
    const Ctor = global.customElements.get(this.nodeName.toLowerCase()) || FakeElement;
    const el = new Ctor();
    el.nodeName = this.nodeName;
    el.attributes = this.attributes.map((a) => ({ name: a.name, value: a.value }));
    if (deep) {
      for (const c of this.childNodes) el.appendChild(c.cloneNode(true));
    }
    return el;
  }
  getAttribute(name) {
    const a = this.attributes.find((x) => x.name === name);
    return a ? a.value : null;
  }
  setAttribute(name, value) {
    const a = this.attributes.find((x) => x.name === name);
    if (a) a.value = String(value);
    else this.attributes.push({ name, value: String(value) });
  }
  removeAttribute(name) {
    this.attributes = this.attributes.filter((a) => a.name !== name);
  }
  querySelector(sel) {
    const all = this.querySelectorAll(sel);
    return all[0] || null;
  }
  querySelectorAll(sel) {
    const out = [];
    const match = (el) => {
      if (el.nodeType !== 1) return false;
      if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
      if (sel.startsWith("[") && sel.endsWith("]")) {
        const body = sel.slice(1, -1);
        const eq = body.indexOf("=");
        if (eq === -1) return el.getAttribute(body) !== null;
        const k = body.slice(0, eq);
        const v = body.slice(eq + 1).replace(/^"|"$/g, "");
        return el.getAttribute(k) === v;
      }
      return el.nodeName.toLowerCase() === sel.toLowerCase();
    };
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (match(c)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  set innerHTML(html) {
    this.childNodes = [];
    parseHtmlInto(this, String(html ?? ""));
  }
  get innerHTML() {
    return this.childNodes.map(serializeNode).join("");
  }
  addEventListener() {}
  dispatchEvent() {}
}

class FakeElement extends FakeNode {
  constructor(tag = "div") {
    super(1, String(tag).toUpperCase());
  }
}

function serializeNode(n) {
  if (n.nodeType === 3) return n.nodeValue;
  if (n.nodeType !== 1) return "";
  const attrs = n.attributes.map((a) => ` ${a.name}="${a.value}"`).join("");
  const tag = n.nodeName.toLowerCase();
  return `<${tag}${attrs}>${n.childNodes.map(serializeNode).join("")}</${tag}>`;
}

function parseHtmlInto(root, html) {
  const voidTags = new Set(["area","base","br","col","embed","hr","img","input","link","meta","param","source","track","wbr","line","circle","path","rect","ellipse","polyline","polygon","use","stop"]);
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith("<!--")) continue;
    if (m[3] !== undefined) {
      const t = new FakeNode(3, "#text");
      t.nodeValue = m[3];
      stack[stack.length - 1].appendChild(t);
      continue;
    }
    const tag = m[1];
    const closing = m[0].startsWith("</");
    if (closing) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].nodeName.toLowerCase() === tag.toLowerCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const el = new FakeElement(tag);
    const attrRe = /([^\s=]+)(?:\s*=\s*"([^"]*)")?/g;
    let am;
    const attrSrc = m[2] || "";
    while ((am = attrRe.exec(attrSrc))) {
      if (!am[1] || am[1] === "/") continue;
      el.setAttribute(am[1], am[2] !== undefined ? am[2] : "");
    }
    stack[stack.length - 1].appendChild(el);
    const selfClose = /\/\s*$/.test(attrSrc) || voidTags.has(tag.toLowerCase());
    if (!selfClose) stack.push(el);
  }
}

global.HTMLElement = class HTMLElement extends FakeElement {
  constructor() {
    super("div");
  }
};

global.customElements = {
  _registry: new Map(),
  define(name, ctor) { this._registry.set(name, ctor); },
  get(name) { return this._registry.get(name); },
};

global.requestAnimationFrame = (cb) => setTimeout(cb, 0);
global.CustomEvent = class CustomEvent {
  constructor(name, init) {
    this.type = name;
    this.detail = init?.detail;
  }
};

global.document = {
  createElement(tag) {
    const Ctor = global.customElements.get(tag);
    if (Ctor) return new Ctor();
    return new FakeElement(tag);
  },
};

// ---- Load the card module by reading it and evaluating in a context -------
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "dist/power-flow-card.js"), "utf8");

// Wrap in a function to capture top-level functions/classes by appending an
// export trailer. We need access to normalizeConfig, deriveState, renderCard,
// and the PowerFlowCard class to drive the tests.
const wrapper = `
${src}
module.exports = {
  normalizeConfig,
  deriveState,
  computeColors,
  computeBatteryEta,
  computeLayout,
  renderCard,
  PowerFlowCard,
  PowerFlowCardEditor,
  collectWatchedEntities,
  resolveAnimatedIcon,
  ANIMATED_SEP_ICONS,
  morphChildren,
  layoutSignature,
};
`;

const Module = require("module");
const mod = new Module("power-flow-card-test");
mod._compile(wrapper, "power-flow-card-test");
const api = mod.exports;

// ---- Helpers --------------------------------------------------------------
function makeHass(states) {
  const out = { states: {} };
  for (const [eid, val] of Object.entries(states)) {
    out.states[eid] = { state: String(val), attributes: {} };
  }
  return out;
}

function assert(name, condition, detail = "") {
  if (condition) {
    console.log(`✓ ${name}`);
  } else {
    console.log(`✗ ${name}${detail ? ` — ${detail}` : ""}`);
    process.exitCode = 1;
  }
}

function contains(haystack, needle, name) {
  assert(name, haystack.includes(needle), `missing "${needle}"`);
}

function notContains(haystack, needle, name) {
  assert(name, !haystack.includes(needle), `unexpected "${needle}"`);
}

// ============================================================================
// Tests
// ============================================================================

console.log("\n=== Scenario 1: typical daytime — solar producing, battery charging from PV ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    title: "Test",
    solar: { power_entity: "sensor.pv", energy_today_entity: "sensor.pv_today" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc",
               capacity_kwh: 10, min_soc_percent: 20,
               energy_in_today_entity: "sensor.batt_in", energy_out_today_entity: "sensor.batt_out" },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v",
            energy_in_today_entity: "sensor.grid_in", energy_out_today_entity: "sensor.grid_out" },
    load: { power_entity: "sensor.load", percentage_entity: "sensor.load_pct",
            energy_today_entity: "sensor.load_today" },
    inverter: { output_source_priority_entity: "select.out", charger_source_priority_entity: "select.chg" },
  });
  const hass = makeHass({
    "sensor.pv": 3200, "sensor.pv_today": 12.4,
    "sensor.batt": 1800, "sensor.soc": 76,
    "sensor.batt_in": 5.1, "sensor.batt_out": 1.2,
    "sensor.grid": -50, "sensor.grid_v": 231,
    "sensor.grid_in": 0.4, "sensor.grid_out": 2.1,
    "sensor.load": 1200, "sensor.load_pct": 30, "sensor.load_today": 8.4,
    "select.out": "Solar/Battery/Utility (SBU)",
    "select.chg": "Solar Only (SO)",
  });
  const state = api.deriveState(hass, cfg);
  assert("solar detected as producing", state.solarOn);
  assert("battery detected as charging", state.battCharging);
  assert("battery not discharging",      !state.battDischarging);
  assert("grid online",                  !state.gridOff);
  assert("load is on",                   state.loadOn);
  const colors = api.computeColors(state, cfg);
  assert("solar color is solar yellow",  colors.cSol === "#fbbf24");
  assert("battery color is charging green", colors.cBat === "#10b981");
  const eta = api.computeBatteryEta(state, cfg);
  assert("battery ETA computed",         eta && eta.label === "FULL IN");
  const html = api.renderCard(hass, cfg);
  contains(html, "SOLAR",      "renders SOLAR label");
  contains(html, "GRID",       "renders GRID label");
  contains(html, "BATTERY",    "renders BATTERY label");
  contains(html, "LOAD",       "renders LOAD label");
  contains(html, "INVERTER",   "renders INVERTER box");
  contains(html, "TEST",       "renders card title");
  contains(html, "FULL IN",    "renders battery ETA");
  contains(html, "kW",         "renders power units");
  contains(html, "kWh",        "renders energy units");
  contains(html, "76%",        "renders battery SOC");
  // Inverter source mode shorthand extraction
  contains(html, "SBU",        "extracts inverter output source shorthand");
  contains(html, "SO",         "extracts inverter charger source shorthand");
  notContains(html, "GEN TODAY", "no generator footer column when disabled");
  notContains(html, '<div class="pfc-sep-node', "no separator nodes when none configured");
  notContains(html, '<div class="pfc-phases"',  "no 3-phase panel when disabled");
}

console.log("\n=== Scenario 2: night — solar off, battery discharging, grid importing ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
  });
  const hass = makeHass({
    "sensor.pv": 0, "sensor.batt": -2000, "sensor.soc": 55,
    "sensor.grid": 800, "sensor.grid_v": 230, "sensor.load": 2800,
  });
  const state = api.deriveState(hass, cfg);
  assert("solar off",            !state.solarOn);
  assert("battery discharging",  state.battDischarging);
  assert("grid importing",       state.gridImporting);
  const eta = api.computeBatteryEta(state, cfg);
  assert("battery EMPTY IN eta", eta && eta.label === "EMPTY IN");
  const html = api.renderCard(hass, cfg);
  contains(html, "55%", "renders SOC");
  contains(html, "EMPTY IN", "renders empty-in ETA");
}

console.log("\n=== Scenario 3: grid outage (voltage below threshold) ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
  });
  const hass = makeHass({
    "sensor.pv": 500, "sensor.batt": -1200, "sensor.soc": 80,
    "sensor.grid": 0, "sensor.grid_v": 0, "sensor.load": 1700,
  });
  const state = api.deriveState(hass, cfg);
  assert("grid detected off",       state.gridOff);
  assert("not importing when off",  !state.gridImporting);
  const html = api.renderCard(hass, cfg);
  contains(html, "GRID OFF", "renders GRID OFF state");
  contains(html, "grid-alert", "applies grid-alert pulsing class");
}

console.log("\n=== Scenario 4: generator running, grid off ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    generator: {
      enabled: true,
      power_entity: "sensor.gen_power",
      status_entity: "binary_sensor.gen_on",
      fuel_level_entity: "sensor.gen_fuel",
      energy_today_entity: "sensor.gen_today",
    },
  });
  const hass = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 45,
    "sensor.grid": 0, "sensor.grid_v": 0, "sensor.load": 2400,
    "sensor.gen_power": 2500,
    "binary_sensor.gen_on": "on",
    "sensor.gen_fuel": 68,
    "sensor.gen_today": 4.2,
  });
  const state = api.deriveState(hass, cfg);
  assert("generator detected on", state.genOn);
  assert("grid off",              state.gridOff);
  const html = api.renderCard(hass, cfg);
  contains(html, "GENERATOR", "renders GENERATOR label");
  contains(html, "FUEL 68%",  "renders fuel level");
  contains(html, "GEN TODAY", "renders generator footer column");
}

console.log("\n=== Scenario 5: three-phase grid ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: {
      power_entity: "sensor.grid",
      three_phase: {
        enabled: true,
        phases: [
          { label: "L1", power_entity: "sensor.l1_p", voltage_entity: "sensor.l1_v", current_entity: "sensor.l1_a" },
          { label: "L2", power_entity: "sensor.l2_p", voltage_entity: "sensor.l2_v", current_entity: "sensor.l2_a" },
          { label: "L3", power_entity: "sensor.l3_p", voltage_entity: "sensor.l3_v", current_entity: "sensor.l3_a" },
        ],
      },
    },
    load: { power_entity: "sensor.load" },
    inverter: {},
  });
  const hass = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 60,
    "sensor.grid": 5000, "sensor.load": 5200,
    "sensor.l1_v": 230, "sensor.l1_a": 8.5, "sensor.l1_p": 1955,
    "sensor.l2_v": 231, "sensor.l2_a": 7.2, "sensor.l2_p": 1663,
    "sensor.l3_v": 229, "sensor.l3_a": 6.0, "sensor.l3_p": 1374,
  });
  const state = api.deriveState(hass, cfg);
  assert("grid online via 3-phase voltage detection", !state.gridOff);
  assert("3 phases derived",                          state.phases.length === 3);
  const html = api.renderCard(hass, cfg);
  contains(html, '<div class="pfc-phases"', "renders 3-phase detail panel");
  contains(html, "L1",         "renders L1 label");
  contains(html, "L2",         "renders L2 label");
  contains(html, "L3",         "renders L3 label");
}

console.log("\n=== Scenario 6: three load separators (pool, geyser, EV) ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool",   power_entity: "sensor.pool",   icon: "pool",         color: "#06b6d4", threshold_w: 5 },
      { name: "Geyser", power_entity: "sensor.geyser", icon: "water-boiler", color: "#ef4444", threshold_w: 50 },
      { name: "EV",     power_entity: "sensor.ev",     icon: "car-electric", color: "#a855f7", threshold_w: 100 },
    ],
  });
  const hass = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 1000, "sensor.grid_v": 230, "sensor.load": 1500,
    "sensor.pool": 850,    // on
    "sensor.geyser": 0,    // off
    "sensor.ev": 7200,     // on
  });
  const state = api.deriveState(hass, cfg);
  assert("3 separators derived", state.separators.length === 3);
  assert("pool detected on",     state.separators[0].on);
  assert("geyser detected off",  !state.separators[1].on);
  assert("EV detected on",       state.separators[2].on);
  const html = api.renderCard(hass, cfg);
  contains(html, '<div class="pfc-sep-node ', "renders separator nodes (new positioned style)");
  notContains(html, '<div class="pfc-seps"',  "old chip-row container removed");
  contains(html, "POOL",     "renders pool name");
  contains(html, "GEYSER",   "renders geyser name");
  contains(html, "EV",       "renders EV name");
  // Pool icon: 'pool' is in our animated set, so MDI fallback is NOT used.
  notContains(html, "mdi:pool", "pool uses animated SVG, not MDI fallback");
  // Geyser icon: 'water-boiler' is aliased to animated geyser, so also no MDI.
  notContains(html, "mdi:water-boiler", "water-boiler aliased to animated geyser");
  // EV icon: 'car-electric' aliased to animated ev.
  notContains(html, "mdi:car-electric", "car-electric aliased to animated ev");
  // Confirm the animated SVG markers are present (look for the EV lightning bolt path)
  contains(html, 'M40 12 L34 24', "ev lightning bolt animation rendered when on");
  // Confirm three separator nodes are positioned (at sep1/sep2/sep3 layout slots)
  const sepNodeMatches = html.match(/<div class="pfc-sep-node /g) || [];
  assert("renders exactly 3 separator nodes", sepNodeMatches.length === 3);
}

console.log("\n=== Scenario 7: missing optional entities — should not crash ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid" },
    load: { power_entity: "sensor.load" },
    inverter: {},
  });
  const hass = makeHass({
    "sensor.pv": "unknown",
    "sensor.batt": "unavailable",
    "sensor.soc": 50,
    "sensor.grid": 100,
    "sensor.load": 800,
  });
  // unknown/unavailable stay unknown for decisions; numeric fallback is finite
  const state = api.deriveState(hass, cfg);
  assert("pv numeric fallback stays finite", state.pv === 0);
  assert("pv marked unknown",                state.pvKnown === false);
  assert("unknown pv is not producing",      !state.solarOn);
  assert("batt numeric fallback stays finite", state.batt === 0);
  assert("batt marked unknown",              state.battKnown === false);
  const html = api.renderCard(hass, cfg);
  assert("renders without throwing on unknown states", html.length > 0);
  notContains(html, "NaN", "no NaN values in output");
  contains(html, ">—<", "unknown solar/battery values render as em dash");
}

console.log("\n=== Scenario 8: config normalization with invalid input ===");
{
  let threw = false;
  try {
    api.normalizeConfig(null);
  } catch (e) {
    threw = true;
  }
  assert("normalizeConfig throws on null", threw);

  // Empty config — should normalize but warn about missing entities, not throw
  let warning = false;
  const origWarn = console.warn;
  console.warn = () => { warning = true; };
  const cfg = api.normalizeConfig({ type: "custom:power-flow-card" });
  console.warn = origWarn;
  assert("empty config does not throw", !!cfg);
  assert("empty config warns about missing entities", warning);
  assert("battery defaults applied",     cfg.battery.capacity_kwh === 10);
  assert("min SOC default applied",      cfg.battery.min_soc_percent === 20);
  assert("voltage threshold default",    cfg.grid.voltage_threshold === 50);
  assert("3-phase disabled by default",  cfg.grid.three_phase.enabled === false);
  assert("no separators by default",     cfg.load_separators.length === 0);
  assert("generator disabled by default",cfg.generator.enabled === false);
}

console.log("\n=== Scenario 9: watched entity collection ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv", energy_today_entity: "sensor.pv_today" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    generator: { enabled: true, power_entity: "sensor.gen" },
    load_separators: [{ name: "Pool", power_entity: "sensor.pool" }],
  });
  const watched = api.collectWatchedEntities(cfg);
  assert("solar power watched", watched.has("sensor.pv"));
  assert("solar today watched", watched.has("sensor.pv_today"));
  assert("generator power watched", watched.has("sensor.gen"));
  assert("separator pool watched", watched.has("sensor.pool"));
  assert("non-configured entity not watched", !watched.has("sensor.random"));
}

console.log("\n=== Scenario 10a: solar disabled — battery + grid only setup ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { enabled: false },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
  });
  assert("solar.enabled is false", cfg.solar.enabled === false);
  const hass = makeHass({
    "sensor.batt": -800, "sensor.soc": 65,
    "sensor.grid": 1200, "sensor.grid_v": 230, "sensor.load": 2000,
  });
  const state = api.deriveState(hass, cfg);
  assert("pv forced to 0 when solar disabled",     state.pv === 0);
  assert("solarOn false when solar disabled",     !state.solarOn);
  const html = api.renderCard(hass, cfg);
  notContains(html, '<div class="pfc-arc"', "no solar arc rendered when solar disabled");
  notContains(html, "SOLAR",                "no SOLAR label when solar disabled");
  notContains(html, "PV TODAY",             "no PV TODAY footer cell when solar disabled");
  contains(html, "GRID",                    "still renders GRID");
  contains(html, "BATTERY",                 "still renders BATTERY");
  contains(html, "LOAD",                    "still renders LOAD");
  // Layout-shrink checks: aspect ratio and viewBox should both be the "short"
  // values, not the tall defaults.
  contains(html, "aspect-ratio:1/0.65",     "uses short aspect ratio when solar off");
  contains(html, "0 0 500 290",             "uses short flow viewBox when solar off");
  notContains(html, "aspect-ratio:1/1.05",  "does not use tall aspect ratio when solar off");
  notContains(html, "0 0 500 460",          "does not use tall viewBox when solar off");
  // Inverter should be at 30%, not 50%, in short layout
  contains(html, "top:30%",                 "inverter top in short layout is 30%");
}

console.log("\n=== Scenario 10c: solar enabled uses tall layout ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
  });
  const hass = makeHass({
    "sensor.pv": 2000, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 0, "sensor.grid_v": 230, "sensor.load": 800,
  });
  const html = api.renderCard(hass, cfg);
  contains(html, "aspect-ratio:1/1.05",  "uses tall aspect ratio when solar on (no regression)");
  contains(html, "0 0 500 460",          "uses tall flow viewBox when solar on (no regression)");
  contains(html, "top:50%",              "inverter top in tall layout is 50% (no regression)");
}

console.log("\n=== Scenario 10b: solar enabled but power_entity not set ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { enabled: true }, // enabled but no entity — should not crash
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
  });
  assert("solar.enabled defaults to true",        cfg.solar.enabled === true);
  const hass = makeHass({
    "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 500, "sensor.grid_v": 230, "sensor.load": 600,
  });
  const html = api.renderCard(hass, cfg);
  contains(html, "SOLAR",                          "renders SOLAR when enabled even without entity");
  assert("doesn't crash with missing solar entity", html.length > 0);
}

console.log("\n=== Scenario 11: user color overrides ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    colors: {
      solar:            "#ff00aa",   // bright pink — should appear in render
      battery_charging: "#00ffaa",
      grid_import:      "#aabbcc",
      load_low:         "#deadbe",
      generator:        "#ffffff",   // even though generator not enabled
    },
  });
  assert("colors block passed through normalizeConfig", cfg.colors && cfg.colors.solar === "#ff00aa");
  const hass = makeHass({
    "sensor.pv": 3000, "sensor.batt": 1000, "sensor.soc": 70,
    "sensor.grid": 200, "sensor.grid_v": 230, "sensor.load": 1500,
  });
  const html = api.renderCard(hass, cfg);
  contains(html, "#ff00aa", "user solar color appears in rendered output");
  contains(html, "#00ffaa", "user battery_charging color appears in rendered output");
  contains(html, "#aabbcc", "user grid_import color appears in rendered output");
  // Note: #fbbf24 is the default for both 'solar' AND 'battery_low_dis' AND
  // 'load_med' — we only overrode 'solar', so the other two still legitimately
  // produce that hex. So instead, check that the SOLAR section uses the new
  // color by looking for it in the solar panel SVG render.
  contains(html, `fill="#ff00aa"`,    "overridden solar color used as a fill attribute");
  contains(html, `stroke="#ff00aa"`,  "overridden solar color used as a stroke attribute");
}

console.log("\n=== Scenario 12: invalid color values silently ignored ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    colors: {
      solar: 42,            // not a string — should be ignored, default used
      battery_charging: "", // empty string — should be ignored
      idle: "  #336699  ",  // valid with whitespace — trimmed
      bogus_key: "#aaaaaa", // unknown key — silently dropped
    },
  });
  // Producing state so solar color is actually used
  const hass = makeHass({
    "sensor.pv": 3000, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 0, "sensor.grid_v": 230, "sensor.load": 1000,
  });
  const html = api.renderCard(hass, cfg);
  contains(html, "#fbbf24",   "default solar color still used when override is non-string");
  contains(html, "#336699",   "valid override with whitespace is applied");
  notContains(html, "#aaaaaa","unknown color key is not introduced into render");
}

console.log("\n=== Scenario 12a: 1 separator → only sep1 at top-right (tall) ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool", power_entity: "sensor.pool", icon: "pool", color: "#06b6d4", threshold_w: 5 },
    ],
  });
  const layout = api.computeLayout(cfg);
  assert("layout has sep1 slot",          !!layout.nodes.sep1);
  assert("layout has no sep2",            !layout.nodes.sep2);
  assert("layout has no sep3",            !layout.nodes.sep3);
  assert("layout has sep1 flow line",     !!layout.flow.loadToSep1);
  assert("layout has no below-load flow", !layout.flow.loadStem && !layout.flow.loadToSep2Straight);

  const hass = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 100, "sensor.grid_v": 230, "sensor.load": 800,
    "sensor.pool": 720,
  });
  const html = api.renderCard(hass, cfg);
  const sepNodeMatches = html.match(/<div class="pfc-sep-node /g) || [];
  assert("renders exactly 1 separator node", sepNodeMatches.length === 1);
  contains(html, "POOL", "pool label rendered");
}

console.log("\n=== Scenario 12b: 2 separators → sep1 + sep2 centered (straight line) ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool", power_entity: "sensor.pool", icon: "pool", color: "#06b6d4" },
      { name: "EV",   power_entity: "sensor.ev",   icon: "ev",   color: "#a855f7" },
    ],
  });
  const layout = api.computeLayout(cfg);
  assert("sep1 slot",                  !!layout.nodes.sep1);
  assert("sep2 slot",                  !!layout.nodes.sep2);
  assert("no sep3 slot",               !layout.nodes.sep3);
  assert("straight flow line",         !!layout.flow.loadToSep2Straight);
  assert("no tee/branch",              !layout.flow.loadStem);
  // sep2 should be centered under load (same left% as load)
  assert("sep2 centered under load",   layout.nodes.sep2.left === "84%");
}

console.log("\n=== Scenario 12c: 3 separators → sep1 + tee/branch with sep2/sep3 ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool", power_entity: "sensor.pool", icon: "pool",   color: "#06b6d4" },
      { name: "EV",   power_entity: "sensor.ev",   icon: "ev",     color: "#a855f7" },
      { name: "Geyser", power_entity: "sensor.geyser", icon: "geyser", color: "#ef4444" },
    ],
  });
  const layout = api.computeLayout(cfg);
  assert("all three sep slots",        !!layout.nodes.sep1 && !!layout.nodes.sep2 && !!layout.nodes.sep3);
  assert("tee/branch flow present",    !!layout.flow.loadStem && !!layout.flow.branchBar);
  assert("sep2 left of load center",   parseFloat(layout.nodes.sep2.left) < 84);
  assert("sep3 right of load center",  parseFloat(layout.nodes.sep3.left) > 84);
}

console.log("\n=== Scenario 12d: MDI fallback when icon not in animated set ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Robot", power_entity: "sensor.robot", icon: "robot-vacuum", color: "#06b6d4" },
    ],
  });
  const hass = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 0, "sensor.grid_v": 230, "sensor.load": 200,
    "sensor.robot": 80,
  });
  const html = api.renderCard(hass, cfg);
  contains(html, "mdi:robot-vacuum", "unknown icon falls back to ha-icon MDI");
  contains(html, "ROBOT",            "renders separator name");
}

console.log("\n=== Scenario 12e: icon aliases — water-boiler → geyser ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Geyser", power_entity: "sensor.geyser", icon: "water-boiler", color: "#ef4444" },
    ],
  });
  const hass = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 0, "sensor.grid_v": 230, "sensor.load": 200,
    "sensor.geyser": 2400,
  });
  const html = api.renderCard(hass, cfg);
  notContains(html, "mdi:water-boiler", "water-boiler aliased to animated geyser (no MDI fallback)");
  // Animated geyser has steam circles
  contains(html, 'cx="22" cy="6"', "geyser steam circle present (animated icon)");
}

console.log("\n=== Scenario 12f: separator off shows OFF, on shows power ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool", power_entity: "sensor.pool", icon: "pool", color: "#06b6d4", threshold_w: 5 },
    ],
  });
  // Off
  const hassOff = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 0, "sensor.grid_v": 230, "sensor.load": 100,
    "sensor.pool": 0,
  });
  const htmlOff = api.renderCard(hassOff, cfg);
  contains(htmlOff, ">OFF<",         "OFF label rendered when separator off");
  contains(htmlOff, "pfc-sep-node off", "off class applied");
  // On
  const hassOn = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 0, "sensor.grid_v": 230, "sensor.load": 800,
    "sensor.pool": 720,
  });
  const htmlOn = api.renderCard(hassOn, cfg);
  notContains(htmlOn, ">OFF<",       "OFF label gone when separator on");
  contains(htmlOn, "720 W",          "power value shown when on");
  contains(htmlOn, "pfc-sep-node on","on class applied");
}

console.log("\n=== Scenario 13: PowerFlowCard custom element lifecycle ===");
{
  const card = new api.PowerFlowCard();
  card.setConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
  });
  card.hass = makeHass({
    "sensor.pv": 2000, "sensor.batt": 500, "sensor.soc": 70,
    "sensor.grid": -100, "sensor.grid_v": 230, "sensor.load": 1400,
  });
  assert("card has size", card.getCardSize() >= 6);

  // Stub config
  const stub = api.PowerFlowCard.getStubConfig(null, [
    "sensor.solar_pv_power", "sensor.battery_power", "sensor.battery_soc",
    "sensor.grid_power", "sensor.grid_voltage", "sensor.load_power",
  ]);
  assert("stub config picks PV power",     stub.solar.power_entity === "sensor.solar_pv_power");
  assert("stub config picks battery power",stub.battery.power_entity === "sensor.battery_power");
}

console.log("\n=== Scenario 14: solar disabled + 3 separators — flow lines align with nodes ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { enabled: false },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool",   power_entity: "sensor.pool",   icon: "pool",   color: "#111111" },
      { name: "Geyser", power_entity: "sensor.geyser", icon: "geyser", color: "#222222" },
      { name: "EV",     power_entity: "sensor.ev",     icon: "ev",     color: "#333333" },
    ],
  });
  const layout = api.computeLayout(cfg);
  assert("left node at 72%",   layout.nodes.sep2.left === "72%");
  assert("center node at 84%", layout.nodes.sep1.left === "84%");
  assert("right node at 92%",  layout.nodes.sep3.left === "92%");
  assert("left drop x matches 72% of 500",   layout.flow.sep2Down.x1 === 360);
  assert("center drop x matches 84% of 500", layout.flow.sep1CenterDown.x1 === 420);
  assert("right drop x matches 92% of 500",  layout.flow.sep3Down.x1 === 460);

  const hass = makeHass({
    "sensor.batt": 0, "sensor.soc": 50, "sensor.grid": 100, "sensor.grid_v": 230, "sensor.load": 800,
    "sensor.pool": 700, "sensor.geyser": 2000, "sensor.ev": 3000,
  });
  const html = api.renderCard(hass, cfg);
  // Each separator's colour must appear on the drop under its own node.
  assert("pool flow drops at left node x",
    /data-flow="sep-left"[\s\S]*?x1="360"[\s\S]*?stroke="#111111"/.test(html));
  assert("geyser flow drops at center node x",
    /data-flow="sep-center"[\s\S]*?x1="420"[\s\S]*?stroke="#222222"/.test(html));
  assert("EV flow drops at right node x",
    /data-flow="sep-right"[\s\S]*?x1="460"[\s\S]*?stroke="#333333"/.test(html));
}

console.log("\n=== Scenario 15: unavailable grid voltage is not an outage ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
  });
  for (const v of ["unavailable", "unknown"]) {
    const hass = makeHass({
      "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
      "sensor.grid": 400, "sensor.grid_v": v, "sensor.load": 400,
    });
    const state = api.deriveState(hass, cfg);
    assert(`${v} voltage is not grid-off`, !state.gridOff);
    assert(`${v} voltage is unknown`,      !state.gridVKnown);
    const html = api.renderCard(hass, cfg);
    notContains(html, "GRID OFF", `${v} voltage does not render GRID OFF`);
    notContains(html, 'class="pfc-node grid-alert"', `${v} voltage does not pulse the outage alert`);
  }
  const realOutage = api.deriveState(makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 0, "sensor.grid_v": 0, "sensor.load": 400,
  }), cfg);
  assert("actual 0 V is still a grid outage", realOutage.gridOff);
}

console.log("\n=== Scenario 16: visual editor preserves phase labels and can remove last separator ===");
{
  const ed = new api.PowerFlowCardEditor();
  const cfg = {
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc" },
    grid: {
      power_entity: "sensor.grid",
      three_phase: {
        enabled: true,
        phases: [
          { label: "Phase A", power_entity: "sensor.l1_p", voltage_entity: "sensor.l1_v" },
          { label: "Phase B", power_entity: "sensor.l2_p", voltage_entity: "sensor.l2_v" },
          { label: "Phase C", power_entity: "sensor.l3_p", voltage_entity: "sensor.l3_v" },
        ],
      },
    },
    load: { power_entity: "sensor.load" },
    load_separators: [
      { name: "Pool", power_entity: "sensor.pool", icon: "pool", threshold_w: 5 },
    ],
  };
  ed._config = cfg;
  const form = ed._toFormData(cfg);
  const round = ed._fromFormData(form);
  assert("custom L1 label preserved", round.grid.three_phase.phases[0].label === "Phase A");
  assert("custom L2 label preserved", round.grid.three_phase.phases[1].label === "Phase B");
  assert("custom L3 label preserved", round.grid.three_phase.phases[2].label === "Phase C");

  form.separator_1 = { ...(form.separator_1 || {}), power_entity: "" };
  const cleared = ed._fromFormData(form);
  assert("clearing the last separator removes it",
    Array.isArray(cleared.load_separators) && cleared.load_separators.length === 0);
}

console.log("\n=== Scenario 17: icon picker mdi: prefix is not doubled ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Robot", power_entity: "sensor.robot", icon: "mdi:robot-vacuum", color: "#06b6d4" },
    ],
  });
  const hass = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 0, "sensor.grid_v": 230, "sensor.load": 200,
    "sensor.robot": 80,
  });
  const html = api.renderCard(hass, cfg);
  contains(html, 'icon="mdi:robot-vacuum"', "picker value renders a single mdi: prefix");
  notContains(html, "mdi:mdi:", "does not double the mdi: prefix");
  assert("mdi:pool still resolves to the animated pool icon", !!api.resolveAnimatedIcon("mdi:pool"));
}

console.log("\n=== Scenario 18: pool flow runs from the house to the pool ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool", power_entity: "sensor.pool", icon: "pool", color: "#06b6d4", threshold_w: 5 },
    ],
  });
  const hass = makeHass({
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 100, "sensor.grid_v": 230, "sensor.load": 800,
    "sensor.pool": 720,
  });
  const html = api.renderCard(hass, cfg);
  const poolGroup = html.split('data-flow="sep1"')[1] || "";
  contains(poolGroup, 'x1="420" y1="210" x2="420" y2="100"', "pool path is drawn from load up to the pool node");
  contains(poolGroup, "animation-direction:normal", "pool consumption animates house → pool");
  notContains(poolGroup.split("</g>")[0], "animation-direction:reverse", "pool flow is not reversed");
}

console.log("\n=== Scenario 19: pool off / noise / unavailable / switch off does not flow ===");
{
  const cfg = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool", power_entity: "sensor.pool", icon: "pool", color: "#06b6d4",
        threshold_w: 5, status_entity: "switch.pool" },
    ],
  });
  const base = {
    "sensor.pv": 0, "sensor.batt": 0, "sensor.soc": 50,
    "sensor.grid": 100, "sensor.grid_v": 230, "sensor.load": 800,
    "switch.pool": "on",
  };
  const cases = [
    ["zero", 0, "on"],
    ["standby noise", 3, "on"],
    ["at threshold", 5, "on"],
    ["unavailable", "unavailable", "on"],
    ["unknown", "unknown", "on"],
    ["switch off", 800, "off"],
    ["switch unavailable", 800, "unavailable"],
  ];
  for (const [label, power, sw] of cases) {
    const hass = makeHass({ ...base, "sensor.pool": power, "switch.pool": sw });
    const state = api.deriveState(hass, cfg);
    assert(`pool ${label} is off`, !state.separators[0].on);
    const html = api.renderCard(hass, cfg);
    const poolGroup = (html.split('data-flow="sep1"')[1] || "").split("</g>")[0];
    notContains(poolGroup, "pfc-flow-anim", `pool ${label} has no flow animation`);
  }
  const consumingNeg = api.deriveState(makeHass({ ...base, "sensor.pool": -720 }), cfg);
  assert("negative pool power still counts as consumption", consumingNeg.separators[0].on);

  // Neighbour on, pool off: pool branch must stay idle
  const cfg2 = api.normalizeConfig({
    type: "custom:power-flow-card",
    solar: { enabled: false },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool", power_entity: "sensor.pool", icon: "pool", color: "#111111", threshold_w: 5 },
      { name: "Geyser", power_entity: "sensor.geyser", icon: "geyser", color: "#222222", threshold_w: 50 },
    ],
  });
  const html2 = api.renderCard(makeHass({
    "sensor.batt": 0, "sensor.soc": 50, "sensor.grid": 100, "sensor.grid_v": 230, "sensor.load": 800,
    "sensor.pool": 0, "sensor.geyser": 2000,
  }), cfg2);
  const leftDrop = (html2.split('data-flow="sep-left"')[1] || "").split("</g>")[0];
  const leftBar = (html2.split('data-flow="sep-bar-left"')[1] || "").split("</g>")[0];
  notContains(leftDrop, "pfc-flow-anim", "pool drop stays idle when pool is off");
  notContains(leftBar, "pfc-flow-anim", "crossbar toward pool stays idle when pool is off");
}

console.log("\n=== Scenario 20: hass updates morph in place so animation nodes survive ===");
{
  const card = new api.PowerFlowCard();
  card.setConfig({
    type: "custom:power-flow-card",
    solar: { power_entity: "sensor.pv" },
    battery: { power_entity: "sensor.batt", soc_entity: "sensor.soc", capacity_kwh: 10, min_soc_percent: 20 },
    grid: { power_entity: "sensor.grid", voltage_entity: "sensor.grid_v" },
    load: { power_entity: "sensor.load" },
    inverter: {},
    load_separators: [
      { name: "Pool", power_entity: "sensor.pool", icon: "pool", color: "#06b6d4", threshold_w: 5 },
    ],
  });
  const hass1 = makeHass({
    "sensor.pv": 2000, "sensor.batt": 0, "sensor.soc": 70,
    "sensor.grid": 100, "sensor.grid_v": 230, "sensor.load": 1400,
    "sensor.pool": 720,
  });
  card.hass = hass1;
  card._render();
  const anim = card.querySelector(".pfc-flow-anim");
  assert("first render creates an animated flow line", !!anim);
  if (anim) anim._keepAlive = "alive";
  const hass2 = makeHass({
    "sensor.pv": 2100, "sensor.batt": 0, "sensor.soc": 70,
    "sensor.grid": 120, "sensor.grid_v": 230, "sensor.load": 1500,
    "sensor.pool": 730,
  });
  card.hass = hass2;
  card._render();
  const animAfter = card.querySelector(".pfc-flow-anim");
  assert("animated flow line is reused across hass updates", animAfter && animAfter._keepAlive === "alive");
  contains(card.innerHTML, "2.10 kW", "updated solar value is shown after in-place render");
}

console.log("\n=== Done ===");
if (process.exitCode) {
  console.log(`\nFAILURES detected.`);
} else {
  console.log(`\nAll checks passed.`);
}
