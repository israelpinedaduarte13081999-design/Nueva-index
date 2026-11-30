import { projectWithTakeoff, renderEstimateHTML, renderFullPlanSVG, renderRoomCropSVG } from "./index.js";

const blank = () => ({
  id: "plan",
  name: "Floor plan",
  sketch_title: "SKETCH1",
  level: "Main Level",
  height_ft: 8,
  wall_thickness_ft: 0.333333,
  rooms: [],
  fixtures: [],
});

let plan = blank();
let selected = "";
let syncing = false;

function engineReady() {
  return typeof window.qbAddArea === "function";
}

function paint() {
  const crop = document.getElementById("floorplan-crop");
  const full = document.getElementById("floorplan-full");
  const metrics = document.getElementById("floorplan-metrics");
  const list = document.getElementById("floorplan-rooms");
  if (!crop || !full || !list) return;
  const ready = projectWithTakeoff(plan);
  if (!ready.rooms.some((room) => room.id === selected)) selected = ready.rooms[0]?.id || "";
  const current = ready.rooms.find((room) => room.id === selected);
  crop.innerHTML = current ? renderRoomCropSVG(plan, current.id) : "";
  full.innerHTML = ready.rooms.length ? renderFullPlanSVG(plan) : "";
  metrics.innerHTML = current
    ? `${current.metrics.sf_floor.toFixed(2)} SF Floor · ${current.metrics.lf_floor_perimeter.toFixed(2)} LF Floor Perimeter`
    : "No rooms yet";
  list.innerHTML = ready.rooms.map((room) =>
    `<button type="button" data-room="${room.id}" class="${room.id === selected ? "is-on" : ""}">${room.name} · ${room.included ? room.metrics.sf_floor.toFixed(2) + " SF" : "Plan only"}</button>`
  ).join("");
  const form = document.getElementById("floorplan-form");
  if (!form || (document.activeElement && form.contains(document.activeElement))) return;
  const source = plan.rooms.find((room) => room.id === selected);
  if (!source) {
    form.innerHTML = "";
    return;
  }
  const rect = !source.polygon;
  form.innerHTML =
    `<label>Name<input name="name" value="${escapeAttr(source.name || "")}"></label>` +
    `<label>In the estimate<select name="included"><option value="true"${source.included !== false ? " selected" : ""}>Yes</option><option value="false"${source.included === false ? " selected" : ""}>No</option></select></label>` +
    (rect
      ? `<label>Width ft<input name="width_ft" type="number" step="0.01" value="${source.width_ft || 10}"></label>` +
        `<label>Length ft<input name="length_ft" type="number" step="0.01" value="${source.length_ft || 10}"></label>`
      : `<p>Custom outline. Width and length stay on the polygon.</p>`) +
    `<label>Ceiling ft<input name="height_ft" type="number" step="0.01" value="${source.height_ft || 8}"></label>` +
    `<button type="button" id="floorplan-add-door">Add door</button>`;
}

function escapeAttr(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function readForm() {
  const form = document.getElementById("floorplan-form");
  const source = plan.rooms.find((room) => room.id === selected);
  if (!form || !source) return;
  const data = new FormData(form);
  source.name = String(data.get("name") || source.name || "ROOM").toUpperCase();
  source.included = data.get("included") !== "false";
  source.height_ft = Number(data.get("height_ft")) || 8;
  if (!source.polygon) {
    source.width_ft = Number(data.get("width_ft")) || 1;
    source.length_ft = Number(data.get("length_ft")) || 1;
  }
}

function esPiso(row) {
  if (row.dataset.measureKey === "sf_floor") return true;
  const unit = String(row.querySelector(".select-unidad")?.value || "").toUpperCase();
  const desc = String(row.querySelector(".item-desc, .description")?.value || "").toLowerCase();
  return unit === "SF" && /floor|flooring|piso|carpet|tile/.test(desc);
}

function esMoldura(row) {
  if (row.dataset.measureKey === "lf_floor_perimeter") return true;
  const unit = String(row.querySelector(".select-unidad")?.value || "").toUpperCase();
  const desc = String(row.querySelector(".item-desc, .description")?.value || "").toLowerCase();
  return unit === "LF" && /trim|baseboard|quarter|mold|moldura|casing/.test(desc);
}

function ponerCantidad(row, qty) {
  const input = row.querySelector(".input-cantidad, .quantity");
  if (input) input.value = Number(qty || 0).toFixed(2);
  if (typeof window.qbUpdate === "function") window.qbUpdate();
}

function filaMedida(area, match, key, label, qty, unit) {
  const rows = [...area.querySelectorAll("tbody tr.fila-trabajo")];
  let row = rows.find(match);
  if (!row && typeof window.qbAddRow === "function") {
    window.qbAddRow(area, ["", label, qty, 0, unit, 0]);
    row = area.querySelector("tbody tr.fila-trabajo:last-child");
  }
  if (!row) return;
  row.dataset.measureKey = key;
  ponerCantidad(row, qty);
}

function sincronizarCantidades(intento) {
  if (!engineReady()) return;
  if (window.isLoadingEstimate) {
    if ((intento || 0) < 40) setTimeout(() => sincronizarCantidades((intento || 0) + 1), 50);
    return;
  }
  if (syncing) return;
  syncing = true;
  try {
    const ready = projectWithTakeoff(plan);
    ready.rooms.filter((room) => room.included).forEach((room) => {
      let area = document.querySelector(`#areas .area[data-room-id="${CSS.escape(room.id)}"]`);
      if (!area) {
        window.qbAddArea({
          title: room.name,
          titleEn: room.name,
          reference: room.name,
          roomId: room.id,
          qbDesdePlano: true,
          rows: [],
        });
        area = document.querySelector("#areas .area:last-child");
        if (area) area.dataset.roomId = room.id;
      }
      if (!area) return;
      const title = area.querySelector(".area-title");
      const nombre = room.name == null ? "" : String(room.name);
      if (title && document.activeElement !== title) title.value = nombre;
      area.dataset.titleEn = nombre;
      area.dataset.titleEs = nombre;
      area.dataset.roomId = room.id;
      area.dataset.qbDesdePlano = "1";
      filaMedida(area, esPiso, "sf_floor", "Flooring", room.metrics.sf_floor, "SF");
      filaMedida(area, esMoldura, "lf_floor_perimeter", "Quarter round", room.metrics.lf_floor_perimeter, "LF");
    });
  } finally {
    syncing = false;
  }
}

function cargar(data) {
  const next = data && typeof data === "object" ? data : blank();
  plan = {
    ...blank(),
    ...next,
    rooms: Array.isArray(next.rooms) ? next.rooms : [],
    fixtures: Array.isArray(next.fixtures) ? next.fixtures : [],
  };
  selected = plan.rooms[0]?.id || "";
  paint();
  setTimeout(() => sincronizarCantidades(), 0);
}

function reset() {
  cargar(blank());
}

window.qbFloorplanActual = () => JSON.parse(JSON.stringify(plan));
window.qbFloorplanCargar = (data) => cargar(data);
window.qbFloorplanReset = () => reset();
window.qbFloorplanHtmlPdf = () => {
  const ready = projectWithTakeoff(plan);
  if (!ready.rooms.length) return "";
  const money = (n) => Number(n || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const rooms = ready.rooms.filter((room) => room.included).map((room) => {
    const area = document.querySelector(`#areas .area[data-room-id="${CSS.escape(room.id)}"]`);
    const rows = area ? [...area.querySelectorAll("tbody tr.fila-trabajo")].map((row) => {
      const desc = row.querySelector(".item-desc, .description")?.value || "";
      const qty = Number(row.querySelector(".input-cantidad, .quantity")?.value) || 0;
      const unit = row.querySelector(".select-unidad")?.value || "";
      const price = Number(row.querySelector(".price")?.value) || 0;
      const taxPct = Number(row.querySelector(".tax")?.value) || 0;
      const ext = qty * price;
      const tax = ext * taxPct / 100;
      const conOp = (document.getElementById("select-tipo-contratista")?.value || "general") !== "sub";
      const op = conOp ? ext * 0.2 : 0;
      const rcv = ext + tax + op;
      return `<tr><td>${escapeAttr(desc)}</td><td style="text-align:right">${escapeAttr(String(qty))}</td><td>${escapeAttr(unit)}</td><td style="text-align:right">${money(price)}</td><td style="text-align:right">${money(tax)}</td><td style="text-align:right">${money(op)}</td><td style="text-align:right">${money(rcv)}</td><td style="text-align:right">${money(0)}</td><td style="text-align:right">${money(rcv)}</td></tr>`;
    }).join("") : "";
    const m = room.metrics;
    return `<section style="break-before:page;page-break-before:always;break-inside:avoid;page-break-inside:avoid;font-family:Arial,sans-serif">` +
      `<h2>${escapeAttr(room.name)}</h2>` +
      renderRoomCropSVG(plan, room.id) +
      `<p>${m.sf_floor.toFixed(2)} SF Floor · ${m.sy_flooring.toFixed(2)} SY Flooring · ${m.lf_floor_perimeter.toFixed(2)} LF Floor Perimeter · ${m.sf_walls.toFixed(2)} SF Walls · ${m.sf_ceiling.toFixed(2)} SF Ceiling</p>` +
      `<table style="width:100%;border-collapse:collapse;font-size:9pt"><thead><tr><th>Description</th><th>QTY</th><th>Unit</th><th>Unit Price</th><th>Tax</th><th>O&amp;P</th><th>RCV</th><th>Deprec.</th><th>ACV</th></tr></thead><tbody>${rows}</tbody></table>` +
      `</section>`;
  }).join("");
  const sub = Number(String(document.getElementById("val-subtotal-base")?.textContent || "").replace(/[^0-9.-]/g, "")) || 0;
  const grand = Number(String(document.getElementById("val-total-general")?.textContent || "").replace(/[^0-9.-]/g, "")) || 0;
  const conOp = (document.getElementById("select-tipo-contratista")?.value || "general") !== "sub";
  const recap = `<section style="break-inside:avoid;page-break-inside:avoid;margin-top:16px;font-family:Arial,sans-serif">` +
    `<h2>Summary</h2><p>Overhead (10%) ${money(conOp ? sub * 0.1 : 0)}<br>Profit (10%) ${money(conOp ? sub * 0.1 : 0)}<br><strong>Grand Total ${money(grand || (conOp ? sub * 1.2 : sub))}</strong></p>` +
    `<h2>SKETCH1 - Main Level</h2>${renderFullPlanSVG(plan)}</section>`;
  return rooms + recap;
};
window.QuantixFloorplan = { renderRoomCropSVG, renderFullPlanSVG, renderEstimateHTML, projectWithTakeoff };

document.getElementById("floorplan-rooms")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-room]");
  if (!button) return;
  readForm();
  selected = button.dataset.room;
  paint();
});

document.getElementById("floorplan-form")?.addEventListener("input", () => {
  readForm();
  paint();
  sincronizarCantidades();
});

document.getElementById("floorplan-add-room")?.addEventListener("click", () => {
  const id = `room-${Date.now()}`;
  plan.rooms.push({
    id,
    name: "NEW ROOM",
    included: true,
    x: 0,
    y: plan.rooms.length * 12,
    width_ft: 10,
    length_ft: 10,
    height_ft: 8,
    openings: [],
  });
  selected = id;
  paint();
  sincronizarCantidades();
});

document.getElementById("floorplan-form")?.addEventListener("click", (event) => {
  if (event.target.id !== "floorplan-add-door") return;
  const source = plan.rooms.find((room) => room.id === selected);
  if (!source || source.polygon) return;
  source.openings = source.openings || [];
  source.openings.push({ kind: "door", wall: "south", offset_ft: 1, width_ft: 2.5, height_ft: 6.6666666667, swing: "in", hinge: "start", opens_into: "EXTERIOR" });
  paint();
  sincronizarCantidades();
});

document.getElementById("floorplan-example")?.addEventListener("click", async () => {
  const response = await fetch("/floorplan-engine/examples/110-sagebrush.json");
  if (!response.ok) return;
  const example = await response.json();
  example.rooms = (example.rooms || []).map((room) => ({ ...room, line_items: [] }));
  cargar(example);
  sincronizarCantidades();
});

if (window.__qbSketchPendiente) cargar(window.__qbSketchPendiente);
else paint();
