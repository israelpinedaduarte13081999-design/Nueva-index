import { bboxOf, centroid, edgesOf, formatFtIn, pointOnEdge } from "./geometry.js";
import { lineItemsForRoom, takeoffRoom } from "./takeoff.js";
import { normalizeProject } from "./model.js";

export const PLAN_PX = 22;
const PX = PLAN_PX;

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function n(num) {
  return Math.round(num * 100) / 100;
}

function svgOpen(view, widthPx) {
  const heightPx = widthPx * (view.height / view.width);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(view.minX)} ${n(view.minY)} ${n(view.width)} ${n(view.height)}" ` +
    `width="${n(widthPx)}" height="${n(heightPx)}" role="img" ` +
    `style="display:block;max-width:100%;height:auto;background:#fff;font-family:Arial,Helvetica,sans-serif;">`
  );
}

function text(x, y, label, size, anchor, weight) {
  return (
    `<text x="${n(x)}" y="${n(y)}" fill="#1a1a1a" font-family="Arial, Helvetica, sans-serif" ` +
    `font-size="${size}" font-weight="${weight || 400}" text-anchor="${anchor || "middle"}" ` +
    `dominant-baseline="middle" style="font-family:Arial,Helvetica,sans-serif;">${esc(label)}</text>`
  );
}

function line(a, b, width, color) {
  return (
    `<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" ` +
    `stroke="${color || "#111"}" stroke-width="${width}" stroke-linecap="square" fill="none"/>`
  );
}

const WALL_INCHES = 5 / 12;

function wallPx(project) {
  const specified = Number(project.wall_thickness_ft) > 0 ? Number(project.wall_thickness_ft) : WALL_INCHES;
  return Math.max(specified, WALL_INCHES) * PX;
}

function lineIntersect(p, d, q, e) {
  const det = d.x * e.y - d.y * e.x;
  if (Math.abs(det) < 1e-8) return null;
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / det;
  return { x: p.x + d.x * t, y: p.y + d.y * t };
}

function overlapAlong(edge, other) {
  const tA = (other.a.x - edge.a.x) * edge.ux + (other.a.y - edge.a.y) * edge.uy;
  const tB = (other.b.x - edge.a.x) * edge.ux + (other.b.y - edge.a.y) * edge.uy;
  return Math.min(Math.max(tA, tB), edge.length) - Math.max(Math.min(tA, tB), 0);
}

function facingGap(edge, other, thickFt) {
  if (Math.abs(edge.ux * other.uy - edge.uy * other.ux) > 0.08) return null;
  if (edge.nx * other.nx + edge.ny * other.ny > -0.85) return null;
  const gap = (other.a.x - edge.a.x) * edge.nx + (other.a.y - edge.a.y) * edge.ny;
  if (gap < -0.05 || gap > thickFt + 0.18) return null;
  if (overlapAlong(edge, other) <= 0.35) return null;
  return gap;
}

function annotateEdges(project, room) {
  const thickFt = wallPx(project) / PX;
  const edges = edgesOf(room.points);
  edges.forEach((edge) => {
    const hits = [];
    project.rooms.forEach((other) => {
      if (other.id === room.id) return;
      let gap = null;
      edgesOf(other.points).forEach((oe) => {
        const found = facingGap(edge, oe, thickFt);
        if (found != null && (gap == null || found < gap)) gap = found;
      });
      if (gap != null) hits.push({ id: other.id, gap });
    });
    edge.shared = hits.some((hit) => hit.gap <= 0.2);
    edge.abutted = !edge.shared && hits.length > 0;
    edge.owned = hits.every((hit) => String(hit.id) >= String(room.id));
  });
  return edges;
}

function faceOffset(edge, thick, face) {
  if (edge.shared) return face === "inner" ? -thick / 2 : thick / 2;
  return face === "inner" ? 0 : thick;
}

function cornerJoin(prev, edge, face, thick) {
  const vertex = toPx(edge.a);
  const p1 = {
    x: vertex.x + prev.nx * faceOffset(prev, thick, face),
    y: vertex.y + prev.ny * faceOffset(prev, thick, face),
  };
  const p2 = {
    x: vertex.x + edge.nx * faceOffset(edge, thick, face),
    y: vertex.y + edge.ny * faceOffset(edge, thick, face),
  };
  const hit = lineIntersect(p1, { x: prev.ux, y: prev.uy }, p2, { x: edge.ux, y: edge.uy });
  if (!hit || Math.hypot(hit.x - vertex.x, hit.y - vertex.y) > thick * 3.4) return p2;
  return hit;
}

function wallPolygon(points) {
  const d = points.map((p, i) => `${i ? "L" : "M"} ${n(p.x)} ${n(p.y)}`).join(" ") + " Z";
  return (
    `<path d="${d}" fill="#ffffff" stroke="#000000" stroke-width="1.6" ` +
    `stroke-linejoin="miter" stroke-miterlimit="2" stroke-linecap="butt" pointer-events="none"/>`
  );
}

function toPx(p) {
  return { x: p.x * PX, y: p.y * PX };
}

/**
 * Crop SVG of one room: double-line walls, door swings, name, dimension strings.
 * viewBox hugs that room plus a margin for the dimension text.
 */
export function renderRoomCropSVG(projectInput, roomId) {
  const project = normalizeProject(projectInput);
  const room = project.rooms.find((item) => item.id === roomId);
  if (!room) return "";
  const body = drawRoom(project, room, { dimensions: true, label: true });
  const box = roomView(project, room, 2.6);
  return `${svgOpen(box, Math.min(520, box.width))}${body}</svg>`;
}

/** Full connected plan, including rooms flagged included:false. */
export function renderFullPlanSVG(projectInput) {
  const project = normalizeProject(projectInput);
  const floors = [];
  const bodies = [];
  project.rooms.forEach((room) => {
    const built = buildRoom(project, room, { dimensions: true, label: true, muted: !room.included, plan: true });
    floors.push(built.fill);
    bodies.push(built.body);
  });
  const parts = [floors.join(""), bodies.join("")];
  parts.push(drawFixtures(project.fixtures));
  (project.walls || []).forEach((wall) => parts.push(drawLooseWall(project, wall)));
  const all = [];
  project.rooms.forEach((room) => room.points.forEach((p) => all.push(p)));
  (project.walls || []).forEach((wall) => {
    all.push({ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
  });
  if (!all.length) all.push({ x: 0, y: 0 }, { x: 12, y: 12 });
  const box = pxBox(bboxOf(all, 2.4));
  const title = `${project.sketch_title} - ${project.level}`;
  const titleY = box.minY + 22;
  return (
    `${svgOpen(box, Math.min(760, box.width))}` +
    `${text(box.minX + box.width / 2, titleY, title, 16, "middle", 700)}` +
    parts.join("") +
    `</svg>`
  );
}

export function projectWithTakeoff(projectInput) {
  const project = normalizeProject(projectInput);
  project.rooms = project.rooms.map((room) => {
    const metrics = takeoffRoom(room);
    return { ...room, metrics, line_items_resolved: lineItemsForRoom(room, metrics) };
  });
  return project;
}

function drawRoom(project, room, opts) {
  const built = buildRoom(project, room, opts);
  return built.fill + built.body;
}

function buildRoom(project, room, opts) {
  const edges = annotateEdges(project, room);
  const thick = wallPx(project);
  const parts = [];
  const poly = room.points.map((p) => `${n(p.x * PX)},${n(p.y * PX)}`).join(" ");
  const fillColor = opts.muted ? "#f3f4f6" : "#ffffff";
  const fill = `<polygon data-room="${esc(room.id)}" points="${poly}" fill="${fillColor}" stroke="none"/>`;
  const skipWall = (edge) => opts.plan && (edge.shared || edge.abutted) && !edge.owned;
  edges.forEach((edge) => {
    if (skipWall(edge)) return;
    parts.push(drawEdge(room, edges, edge, thick, openingsOn(room, edge.index)));
  });
  if (opts.label && String(room.name || "").trim()) {
    const c = centroid(room.points);
    const lines = wrapLabel(room.name, 16);
    lines.forEach((label, i) => {
      const y = c.y * PX + (i - (lines.length - 1) / 2) * 14;
      const w = Math.max(36, label.length * 7.4);
      parts.push(
        `<rect data-label="${esc(room.id)}" x="${n(c.x * PX - w / 2)}" y="${n(y - 11)}" width="${n(w)}" height="20" fill="#ffffff" fill-opacity="0"/>`
      );
      parts.push(
        `<text data-label="${esc(room.id)}" x="${n(c.x * PX)}" y="${n(y)}" fill="#1a1a1a" ` +
        `font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="700" text-anchor="middle" ` +
        `dominant-baseline="middle" style="cursor:text">${esc(label)}</text>`
      );
      parts.push(
        `<line x1="${n(c.x * PX - w / 2)}" y1="${n(y + 8)}" x2="${n(c.x * PX + w / 2)}" y2="${n(y + 8)}" stroke="#1a1a1a" stroke-width="0.8"/>`
      );
    });
  }
  if (room.flooring_angle) {
    const c = centroid(room.points);
    const ang = Number(room.flooring_angle) || 0;
    parts.push(
      `<g transform="translate(${n(c.x * PX)} ${n(c.y * PX + 18)}) rotate(${n(ang)})" stroke="#6f8f78" fill="none" stroke-width="1">` +
        `<line x1="-16" y1="0" x2="16" y2="0"/><polyline points="10,-4 16,0 10,4"/>` +
      `</g>`
    );
  }
  if (opts.dimensions) {
    edges.forEach((edge) => {
      if (edge.length < 1.4) return;
      if (skipWall(edge)) return;
      parts.push(drawDimension(edge, edge.shared ? thick * 0.5 : thick));
    });
  }
  return { fill, body: parts.join("") };
}

function openingsOn(room, edgeIndex) {
  return (room.openings || []).filter((op) => op.edge === edgeIndex);
}

function drawEdge(room, edges, edge, thick, openings) {
  const index = edges.indexOf(edge);
  const prev = edges[(index - 1 + edges.length) % edges.length];
  const next = edges[(index + 1) % edges.length];
  const startIn = cornerJoin(prev, edge, "inner", thick);
  const startOut = cornerJoin(prev, edge, "outer", thick);
  const endIn = cornerJoin(edge, next, "inner", thick);
  const endOut = cornerJoin(edge, next, "outer", thick);
  const cuts = openings
    .filter((op) => op.kind !== "window")
    .map((op) => ({
      start: Math.max(0, op.offset_ft / edge.length),
      end: Math.min(1, (op.offset_ft + op.width_ft) / edge.length),
      op,
    }))
    .filter((gap) => gap.end - gap.start > 0.01)
    .sort((a, b) => a.start - b.start);
  const parts = [];
  let cursor = 0;
  const facePoint = (t, face) => {
    const p = toPx(pointOnEdge(edge, Math.max(0, Math.min(1, t)) * edge.length));
    const dist = faceOffset(edge, thick, face);
    return { x: p.x + edge.nx * dist, y: p.y + edge.ny * dist };
  };
  const pushSpan = (t0, t1) => {
    if (t1 - t0 < 0.008) return;
    const inner0 = t0 <= 0.001 ? startIn : facePoint(t0, "inner");
    const outer0 = t0 <= 0.001 ? startOut : facePoint(t0, "outer");
    const inner1 = t1 >= 0.999 ? endIn : facePoint(t1, "inner");
    const outer1 = t1 >= 0.999 ? endOut : facePoint(t1, "outer");
    parts.push(wallPolygon([inner0, inner1, outer1, outer0]));
  };
  cuts.forEach((gap) => {
    pushSpan(cursor, gap.start);
    parts.push(drawOpening(room, edge, gap.op, thick));
    cursor = gap.end;
  });
  pushSpan(cursor, 1);
  openings.filter((op) => op.kind === "window").forEach((op) => {
    parts.push(drawOpening(room, edge, op, thick));
  });
  return parts.join("");
}

function shift(p, edge, thick) {
  return { x: p.x + edge.nx * thick, y: p.y + edge.ny * thick };
}

function drawOpening(room, edge, op, thick) {
  const a = toPx(pointOnEdge(edge, op.offset_ft));
  const b = toPx(pointOnEdge(edge, op.offset_ft + op.width_ft));
  const parts = [
    `<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="#000000" stroke-opacity="0" stroke-width="16" pointer-events="stroke"/>`
  ];
  if (op.kind === "missing_wall") {
    parts.push("");
  } else if (op.kind === "window") {
    const near = edge.shared ? -thick * 0.28 : thick * 0.3;
    const far = edge.shared ? thick * 0.28 : thick * 0.7;
    const g1 = shift(a, edge, near);
    const g2 = shift(b, edge, near);
    const g3 = shift(a, edge, far);
    const g4 = shift(b, edge, far);
    parts.push(line(g1, g2, 0.9, "#000000"));
    parts.push(line(g3, g4, 0.9, "#000000"));
    parts.push(line(g1, g3, 0.9, "#000000"));
    parts.push(line(g2, g4, 0.9, "#000000"));
  } else {
    parts.push(drawDoor(edge, op, a, b));
  }
  return `<g data-opening="${esc(op.id || "")}" data-room="${esc(room.id)}">${parts.join("")}</g>`;
}

function drawDoor(edge, op, a, b) {
  const style = op.style || "standard";
  if (style === "sliding") {
    const s1 = shift(a, edge, -6);
    const s2 = shift(b, edge, -6);
    const t1 = shift(a, edge, -11);
    const t2 = shift(b, edge, -11);
    return line(s1, s2, 1.15, "#000000") + line(t1, t2, 1.15, "#000000");
  }
  if (style === "pocket") {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const into = { x: mid.x - edge.ux * 14, y: mid.y - edge.uy * 14 };
    return line(mid, into, 1.15, "#000000");
  }
  if (style === "bifold") {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const fold = shift(mid, edge, -10);
    return line(a, fold, 1.15, "#000000") + line(fold, b, 1.15, "#000000");
  }
  if (style === "french") {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return arcDoor(edge, op, a, mid) + arcDoor(edge, { ...op, hinge: "end" }, mid, b);
  }
  return arcDoor(edge, op, a, b);
}

function arcDoor(edge, op, a, b) {
  const hinge = op.hinge === "end" ? b : a;
  const jamb = op.hinge === "end" ? a : b;
  const dir = op.swing === "out" ? 1 : -1;
  const radius = Math.hypot(jamb.x - hinge.x, jamb.y - hinge.y) || 1;
  const open = {
    x: hinge.x + edge.nx * dir * radius,
    y: hinge.y + edge.ny * dir * radius,
  };
  const sweep = sweepFlag(hinge, jamb, open);
  return (
    line(hinge, open, 1.25, "#000000") +
    `<path d="M ${n(jamb.x)} ${n(jamb.y)} A ${n(radius)} ${n(radius)} 0 0 ${sweep} ${n(open.x)} ${n(open.y)}" fill="none" stroke="#000000" stroke-width="1.25"/>`
  );
}

function sweepFlag(hinge, from, to) {
  const a1 = Math.atan2(from.y - hinge.y, from.x - hinge.x);
  const a2 = Math.atan2(to.y - hinge.y, to.x - hinge.x);
  let delta = a2 - a1;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta >= 0 ? 1 : 0;
}

function drawDimension(edge, thick) {
  const mid = pointOnEdge(edge, edge.length / 2);
  const origin = toPx(mid);
  const dist = thick + 28;
  const pos = { x: origin.x + edge.nx * dist, y: origin.y + edge.ny * dist };
  const a = shift(toPx(edge.a), edge, thick + 4);
  const b = shift(toPx(edge.b), edge, thick + 4);
  const dimA = shift(toPx(edge.a), edge, dist);
  const dimB = shift(toPx(edge.b), edge, dist);
  const angle = (Math.atan2(edge.uy, edge.ux) * 180) / Math.PI;
  const readable = angle > 90 || angle < -90 ? angle + 180 : angle;
  return (
    line(a, dimA, 0.7, "#444") +
    line(b, dimB, 0.7, "#444") +
    line(dimA, dimB, 0.7, "#444") +
    `<g transform="translate(${n(pos.x)} ${n(pos.y)}) rotate(${n(readable)})">` +
    `<rect x="-22" y="-7" width="44" height="14" fill="#fff"/>` +
    `${text(0, 0, formatFtIn(edge.length), 10, "middle", 400)}` +
    `</g>`
  );
}

function drawLooseWall(project, wall) {
  const a = { x: wall.x1, y: wall.y1 };
  const b = { x: wall.x2, y: wall.y2 };
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
  const edge = {
    index: 0,
    a,
    b,
    length: len,
    ux: (b.x - a.x) / len,
    uy: (b.y - a.y) / len,
    nx: -(b.y - a.y) / len,
    ny: (b.x - a.x) / len,
  };
  const thick = wallPx(project);
  const pa = toPx(a);
  const pb = toPx(b);
  const nx = edge.nx;
  const ny = edge.ny;
  const half = thick / 2;
  const quad = [
    { x: pa.x + nx * half, y: pa.y + ny * half },
    { x: pb.x + nx * half, y: pb.y + ny * half },
    { x: pb.x - nx * half, y: pb.y - ny * half },
    { x: pa.x - nx * half, y: pa.y - ny * half },
  ];
  return (
    `<g data-wall="${esc(wall.id || "")}">` +
    `<line x1="${n(pa.x)}" y1="${n(pa.y)}" x2="${n(pb.x)}" y2="${n(pb.y)}" stroke="#000000" stroke-opacity="0" stroke-width="16" pointer-events="stroke"/>` +
    wallPolygon(quad) +
    (len >= 1 ? drawDimension(edge, half) : "") +
    `</g>`
  );
}

function drawFixtures(fixtures) {
  const list = fixtures || [];
  const bases = list.filter((fixture) => fixture.blockType !== "upper_cabinet");
  const uppers = list.filter((fixture) => fixture.blockType === "upper_cabinet");
  return bases.concat(uppers).map(drawFixture).join("");
}

function drawFixture(fixture) {
  const x = fixture.x * PX;
  const y = fixture.y * PX;
  const w = fixture.width_ft * PX;
  const h = fixture.length_ft * PX;
  const upper = fixture.blockType === "upper_cabinet";
  const name = String(fixture.name || "").trim();
  let label = "";
  if (name) {
    const tw = Math.max(28, name.length * 5.4);
    label =
      `<rect data-label="${esc(fixture.id || "")}" x="${n(x + w / 2 - tw / 2)}" y="${n(y + h / 2 - 8)}" width="${n(tw)}" height="16" fill="#ffffff" fill-opacity="0"/>` +
      `<text data-label="${esc(fixture.id || "")}" x="${n(x + w / 2)}" y="${n(y + h / 2)}" fill="#1a1a1a" ` +
      `font-family="Arial, Helvetica, sans-serif" font-size="8" font-weight="600" text-anchor="middle" ` +
      `dominant-baseline="middle" style="cursor:text">${esc(name)}</text>`;
  }
  const fill = upper ? "#ffffff" : "#fff";
  const fillOpacity = upper ? "0" : "1";
  const dash = upper ? ` stroke-dasharray="5 3"` : "";
  return (
    `<g data-fixture="${esc(fixture.id || "")}">` +
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}" fill-opacity="${fillOpacity}" stroke="#1b7f3a" stroke-width="1.4"${dash} pointer-events="all"/>` +
    label +
    `</g>`
  );
}

export function renderRoomPieces(projectInput, roomId) {
  const project = projectWithTakeoff(projectInput);
  const room = project.rooms.find((item) => item.id === roomId);
  if (!room) return null;
  return buildRoom(project, room, { dimensions: true, label: true, muted: !room.included, plan: true });
}

export function renderRoomMarkup(projectInput, roomId) {
  const pieces = renderRoomPieces(projectInput, roomId);
  return pieces ? pieces.fill + pieces.body : "";
}

export function renderPlanInner(projectInput) {
  const project = normalizeProject(projectInput);
  const floors = [];
  const bodies = [];
  project.rooms.forEach((room) => {
    const built = buildRoom(project, room, { dimensions: true, label: true, muted: !room.included, plan: true });
    floors.push(`<g data-room-floor="${esc(room.id)}">${built.fill}</g>`);
    bodies.push(`<g data-room-group="${esc(room.id)}">${built.body}</g>`);
  });
  const parts = [floors.join(""), bodies.join("")];
  parts.push(drawFixtures(project.fixtures));
  (project.walls || []).forEach((wall) => parts.push(drawLooseWall(project, wall)));
  const all = [];
  project.rooms.forEach((room) => room.points.forEach((p) => all.push(p)));
  (project.walls || []).forEach((wall) => {
    all.push({ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
  });
  project.fixtures.forEach((fixture) => {
    all.push({ x: fixture.x, y: fixture.y });
    all.push({ x: fixture.x + fixture.width_ft, y: fixture.y + fixture.length_ft });
  });
  const view = all.length
    ? pxBox(bboxOf(all, 3.2))
    : { minX: -40, minY: -40, maxX: 900, maxY: 560, width: 940, height: 600 };
  return { markup: parts.join(""), view, project };
}

function roomView(project, room, marginFt) {
  const thick = project.wall_thickness_ft;
  return pxBox(bboxOf(room.points, marginFt + thick));
}

function pxBox(footBox) {
  return {
    minX: footBox.minX * PX,
    minY: footBox.minY * PX,
    maxX: footBox.maxX * PX,
    maxY: footBox.maxY * PX,
    width: footBox.width * PX,
    height: footBox.height * PX,
  };
}

function wrapLabel(name, max) {
  const words = String(name).split(" ");
  const lines = [];
  let current = "";
  words.forEach((word) => {
    const next = current ? `${current} ${word}` : word;
    if (next.length > max && current) {
      lines.push(current);
      current = word;
    } else current = next;
  });
  if (current) lines.push(current);
  return lines;
}

const PRINT_CSS = `
@page { size: Letter; margin: 0.45in; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #1a1a1a; font-family: Arial, Helvetica, sans-serif; font-size: 11px; }
h1 { font-size: 16px; margin: 0 0 4px; }
h2 { font-size: 13px; margin: 0 0 6px; letter-spacing: 0.04em; }
.muted { color: #555; margin: 0 0 10px; }
.sheet { break-inside: avoid; page-break-inside: avoid; }
.room-sheet { break-before: page; page-break-before: always; break-inside: avoid; page-break-inside: avoid; }
.plan-end { break-before: page; page-break-before: always; }
.metrics { width: 100%; border-collapse: collapse; margin: 8px 0 12px; }
.metrics td { padding: 2px 10px 2px 0; vertical-align: top; }
.items { width: 100%; border-collapse: collapse; }
.items th, .items td { border-bottom: 1px solid #ccc; padding: 4px 6px; text-align: left; }
.items th { font-size: 10px; letter-spacing: 0.04em; }
.items td.num, .items th.num { text-align: right; }
svg { overflow: visible; }
`;

/** Letter HTML ready for WeasyPrint or the browser print dialog. */
export function renderEstimateHTML(projectInput) {
  const project = projectWithTakeoff(projectInput);
  const rooms = project.rooms.filter((room) => room.included);
  const money = (n) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  const roomHtml = rooms
    .map((room) => {
      const m = room.metrics;
      const rows = room.line_items_resolved
        .map(
          (item) =>
            `<tr><td>${esc(item.description)}</td><td class="num">${item.qty.toFixed(2)}</td>` +
            `<td>${esc(item.unit)}</td><td class="num">${money(item.unit_price)}</td>` +
            `<td class="num">${money(item.total)}</td></tr>`
        )
        .join("");
      return (
        `<section class="sheet room-sheet">` +
        `<h2>${esc(room.name)}</h2>` +
        `<p class="muted">Height: ${formatFtIn(room.height_ft).replace(" 0\"", "'")}</p>` +
        renderRoomCropSVG(projectInput, room.id) +
        `<table class="metrics"><tr>` +
        `<td>${m.sf_walls.toFixed(2)} SF Walls<br>${m.sf_walls_and_ceiling.toFixed(2)} SF Walls &amp; Ceiling<br>` +
        `${m.sy_flooring.toFixed(2)} SY Flooring<br>${m.lf_ceil_perimeter.toFixed(2)} LF Ceil. Perimeter</td>` +
        `<td>${m.sf_ceiling.toFixed(2)} SF Ceiling<br>${m.sf_floor.toFixed(2)} SF Floor<br>` +
        `${m.lf_floor_perimeter.toFixed(2)} LF Floor Perimeter</td>` +
        `</tr></table>` +
        `<table class="items"><thead><tr><th>Description</th><th class="num">QTY</th><th>Unit</th>` +
        `<th class="num">Unit Price</th><th class="num">Total</th></tr></thead><tbody>${rows}</tbody></table>` +
        `</section>`
      );
    })
    .join("");
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(project.name)}</title>` +
    `<style>${PRINT_CSS}</style></head><body>` +
    `<section class="sheet"><h1>${esc(project.name)}</h1>` +
    `<p class="muted">${esc(project.address)}</p>` +
    `<p class="muted">Included rooms are priced below. Rooms marked excluded stay on the plan only.</p>` +
    `</section>` +
    roomHtml +
    `<section class="sheet plan-end"><h2>${esc(project.sketch_title)} - ${esc(project.level)}</h2>` +
    renderFullPlanSVG(projectInput) +
    `</section></body></html>`
  );
}
