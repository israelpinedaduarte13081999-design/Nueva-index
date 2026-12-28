import { edgesOf, rectanglePoints } from "./geometry.js";

const EDGE_INDEX = { north: 0, east: 1, south: 2, west: 3, n: 0, e: 1, s: 2, w: 3 };

/**
 * Normalize a project into drawable rooms.
 * Rectangles use x, y, width_ft, length_ft.
 * Non-rectangular rooms (the hallway) pass an absolute polygon in feet.
 */
export function normalizeProject(input) {
  const src = input || {};
  const wall = Number(src.wall_thickness_ft) > 0 ? Number(src.wall_thickness_ft) : 5 / 12;
  const rooms = (src.rooms || []).map((room, index) => normalizeRoom(room, index, src.height_ft));
  return {
    id: src.id || "plan",
    name: src.name || "Floor plan",
    address: src.address || "",
    sketch_title: src.sketch_title || "SKETCH1",
    level: src.level || "Main Level",
    wall_thickness_ft: wall,
    rooms,
    fixtures: (src.fixtures || []).map(normalizeFixture),
    walls: (src.walls || []).map(normalizeWall),
  };
}

export function normalizeRoom(room, index, defaultHeight) {
  const height = Number(room.height_ft) > 0 ? Number(room.height_ft) : Number(defaultHeight) > 0 ? Number(defaultHeight) : 8;
  const points = roomPoints(room);
  const edges = edgesOf(points);
  return {
    id: room.id || `room-${index + 1}`,
    name: room.name == null ? `Room ${index + 1}` : String(room.name).replace(/\s+/g, " ").trim(),
    included: room.included !== false,
    height_ft: height,
    flooring_angle: Number(room.flooring_angle) || 0,
    x: Number(room.x) || points[0]?.x || 0,
    y: Number(room.y) || points[0]?.y || 0,
    width_ft: Number(room.width_ft) || 0,
    length_ft: Number(room.length_ft) || 0,
    points,
    openings: (room.openings || []).map((op, n) => normalizeOpening(op, edges, n)),
    line_items: room.line_items || [],
  };
}

function roomPoints(room) {
  const ring = Array.isArray(room.vertices) && room.vertices.length >= 3
    ? room.vertices
    : Array.isArray(room.polygon) && room.polygon.length >= 3
      ? room.polygon
      : null;
  if (ring) return ring.map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }));
  const x = Number(room.x) || 0;
  const y = Number(room.y) || 0;
  const widthRaw = Number(room.width_ft) > 0 ? Number(room.width_ft) : Number(room.width);
  const lengthRaw = Number(room.length_ft) > 0 ? Number(room.length_ft) : Number(room.length) > 0 ? Number(room.length) : Number(room.height);
  const width = widthRaw > 0 ? widthRaw : 10;
  const length = lengthRaw > 0 ? lengthRaw : 10;
  return rectanglePoints(x, y, width, length);
}

function normalizeOpening(op, edges, index) {
  const edgeIndex = resolveEdge(op, edges.length);
  const edge = edges[edgeIndex] || edges[0];
  const width = Math.max(0.25, Number(op.width_ft) || 2.5);
  const maxOffset = Math.max(0, (edge?.length || width) - width);
  let offset = Number(op.offset_ft);
  if (!Number.isFinite(offset)) offset = Math.max(0, ((edge?.length || 0) - width) / 2);
  offset = Math.min(Math.max(0, offset), maxOffset);
  const kind = op.kind === "window" || op.kind === "missing_wall" ? op.kind : "door";
  const styles = ["standard", "bifold", "sliding", "pocket", "french"];
  return {
    id: op.id || `opening-${index + 1}`,
    kind,
    style: styles.includes(op.style) ? op.style : "standard",
    edge: edgeIndex,
    offset_ft: offset,
    width_ft: Math.min(width, edge?.length || width),
    height_ft: Number(op.height_ft) > 0 ? Number(op.height_ft) : kind === "window" ? 3 : 80 / 12,
    swing: op.swing === "out" ? "out" : "in",
    hinge: op.hinge === "end" ? "end" : "start",
    opens_into: op.opens_into || (kind === "missing_wall" ? "ADJACENT" : "EXTERIOR"),
  };
}

function resolveEdge(op, count) {
  if (Number.isInteger(op.edge) && op.edge >= 0 && op.edge < count) return op.edge;
  const named = EDGE_INDEX[String(op.wall || op.edge || "").toLowerCase()];
  if (named != null && named < count) return named;
  return 0;
}

function normalizeWall(item, index) {
  return {
    id: item.id || `wall-${index + 1}`,
    x1: Number(item.x1) || 0,
    y1: Number(item.y1) || 0,
    x2: Number(item.x2) || 0,
    y2: Number(item.y2) || 0,
  };
}

function normalizeFixture(item, index) {
  return {
    id: item.id || `fixture-${index + 1}`,
    name: item.name == null ? "Cabinet" : String(item.name).replace(/\s+/g, " ").trim(),
    x: Number(item.x) || 0,
    y: Number(item.y) || 0,
    width_ft: Number(item.width_ft) > 0 ? Number(item.width_ft) : 1.5,
    length_ft: Number(item.length_ft) > 0 ? Number(item.length_ft) : 2,
  };
}

export function englishLabel(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}
