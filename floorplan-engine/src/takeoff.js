import { edgesOf, polygonArea, polygonPerimeter, round2 } from "./geometry.js";
import { normalizeProject } from "./model.js";

/**
 * Xactimate-style interior takeoff from the room polygon and its openings.
 *
 * sf_floor / sf_ceiling = polygon area
 * sy_flooring = sf_floor / 9
 * lf_ceil_perimeter = polygon perimeter
 * lf_floor_perimeter = ceiling perimeter minus openings that reach the floor
 *   (doors and missing walls). Windows stay in the floor perimeter.
 * sf_walls = perimeter * ceiling height minus every opening's width * height
 */
export function takeoffRoom(room) {
  const height = Number(room.height_ft) > 0 ? Number(room.height_ft) : 8;
  const points = room.points || [];
  const sfFloor = polygonArea(points);
  const lfCeil = polygonPerimeter(points);
  let floorDeduct = 0;
  let openingSf = 0;
  (room.openings || []).forEach((op) => {
    const width = Number(op.width_ft) || 0;
    const opHeight = Number(op.height_ft) > 0 ? Number(op.height_ft) : 80 / 12;
    openingSf += width * opHeight;
    if (reachesFloor(op)) floorDeduct += width;
  });
  const sfWalls = lfCeil * height - openingSf;
  const lfFloor = Math.max(0, lfCeil - floorDeduct);
  const metrics = {
    height_ft: height,
    sf_floor: round2(sfFloor),
    sf_ceiling: round2(sfFloor),
    sy_flooring: round2(sfFloor / 9),
    lf_ceil_perimeter: round2(lfCeil),
    lf_floor_perimeter: round2(lfFloor),
    sf_walls: round2(sfWalls),
    sf_walls_and_ceiling: round2(sfWalls + sfFloor),
  };
  metrics.raw = { sf_floor: sfFloor, lf_ceil: lfCeil, lf_floor: lfFloor, sf_walls: sfWalls };
  return metrics;
}

export function reachesFloor(opening) {
  const kind = String(opening.kind || "door");
  if (kind === "window") return false;
  if (opening.reaches_floor === false) return false;
  return true;
}

/** Quantity a catalog line should pull from a room. */
export function quantityFromSource(metrics, source, fallback) {
  const key = String(source || "");
  if (!key) return Number(fallback) || 0;
  if (key === "sy_flooring" || key === "sy") return metrics.sy_flooring;
  if (key === "sf_floor" || key === "sf") return metrics.sf_floor;
  if (key === "sf_ceiling") return metrics.sf_ceiling;
  if (key === "sf_walls") return metrics.sf_walls;
  if (key === "sf_walls_and_ceiling") return metrics.sf_walls_and_ceiling;
  if (key === "lf_floor_perimeter" || key === "lf") return metrics.lf_floor_perimeter;
  if (key === "lf_ceil_perimeter") return metrics.lf_ceil_perimeter;
  return Number(fallback) || 0;
}

function overlapSpan(edge, other) {
  const tA = (other.a.x - edge.a.x) * edge.ux + (other.a.y - edge.a.y) * edge.uy;
  const tB = (other.b.x - edge.a.x) * edge.ux + (other.b.y - edge.a.y) * edge.uy;
  const lo = Math.max(Math.min(tA, tB), 0);
  const hi = Math.min(Math.max(tA, tB), edge.length);
  return hi - lo > 0.2 ? [lo, hi] : null;
}

function facingGap(edge, other, thickFt) {
  if (Math.abs(edge.ux * other.uy - edge.uy * other.ux) > 0.08) return null;
  if (edge.nx * other.nx + edge.ny * other.ny > -0.85) return null;
  const gap = (other.a.x - edge.a.x) * edge.nx + (other.a.y - edge.a.y) * edge.ny;
  if (gap < -0.05 || gap > thickFt + 0.18) return null;
  return overlapSpan(edge, other);
}

function coveredLength(spans) {
  const sorted = spans.slice().sort((a, b) => a[0] - b[0]);
  let length = 0;
  let end = -1;
  sorted.forEach(([lo, hi]) => {
    if (lo > end) {
      length += hi - lo;
      end = hi;
    } else if (hi > end) {
      length += hi - end;
      end = hi;
    }
  });
  return length;
}

/** Outline of the included rooms. Shared and abutted walls are not counted twice. */
export function exteriorPerimeterOfRooms(rooms, wallThicknessFt) {
  const thick = Math.max(Number(wallThicknessFt) || 0, 5 / 12);
  const included = (rooms || []).filter((room) => room && room.included !== false && (room.points || []).length >= 3);
  let total = 0;
  included.forEach((room) => {
    edgesOf(room.points).forEach((edge) => {
      const spans = [];
      included.forEach((other) => {
        if (other.id === room.id) return;
        edgesOf(other.points).forEach((oe) => {
          const span = facingGap(edge, oe, thick);
          if (span) spans.push(span);
        });
      });
      total += Math.max(0, edge.length - coveredLength(spans));
    });
  });
  return round2(total);
}

function roofTotals(source) {
  const roof = source && typeof source === "object" ? source.roof || source.cover || source.cubierta || null : null;
  if (!roof || typeof roof !== "object") {
    return { surface_area: 0, squares: 0, perimeter_lf: 0, ridge_lf: 0, hip_lf: 0 };
  }
  const surface = Number(roof.surface_area_sf ?? roof.surfaceArea ?? roof.sf) || 0;
  const squares = roof.squares != null && roof.squares !== "" ? Number(roof.squares) || 0 : surface > 0 ? surface / 100 : 0;
  return {
    surface_area: round2(surface),
    squares: round2(squares),
    perimeter_lf: round2(Number(roof.perimeter_lf ?? roof.total_perimeter_length) || 0),
    ridge_lf: round2(Number(roof.ridge_lf ?? roof.total_ridge_length) || 0),
    hip_lf: round2(Number(roof.hip_lf ?? roof.total_hip_length) || 0),
  };
}

/**
 * Sum of Room Variables for included rooms only.
 * Exterior wall area stays 0: the plan measures interior faces.
 * Exterior perimeter is the outline of those rooms.
 */
export function grandTotalAreas(projectInput) {
  const project = normalizeProject(projectInput);
  const rooms = project.rooms.filter((room) => room.included !== false).map((room) => ({ ...room, metrics: takeoffRoom(room) }));
  const sum = (key) => round2(rooms.reduce((acc, room) => acc + (Number(room.metrics[key]) || 0), 0));
  const sfFloor = sum("sf_floor");
  const sfWalls = sum("sf_walls");
  const sfCeiling = sum("sf_ceiling");
  const roof = roofTotals(projectInput);
  return {
    sf_walls: sfWalls,
    sf_ceiling: sfCeiling,
    sf_walls_and_ceiling: round2(sfWalls + sfCeiling),
    sf_floor: sfFloor,
    sy_flooring: round2(sfFloor / 9),
    lf_floor_perimeter: sum("lf_floor_perimeter"),
    sf_long_wall: 0,
    sf_short_wall: 0,
    lf_ceil_perimeter: sum("lf_ceil_perimeter"),
    floor_area: sfFloor,
    total_area: sfFloor,
    interior_wall_area: sfWalls,
    exterior_wall_area: 0,
    exterior_perimeter: exteriorPerimeterOfRooms(rooms, project.wall_thickness_ft),
    roof_surface: roof.surface_area,
    roof_squares: roof.squares,
    roof_perimeter: roof.perimeter_lf,
    roof_ridge: roof.ridge_lf,
    roof_hip: roof.hip_lf,
  };
}

export function lineItemsForRoom(room, metrics) {
  return (room.line_items || []).map((item) => {
    const qty = quantityFromSource(metrics, item.qty_source, item.qty);
    const price = Number(item.unit_price) || 0;
    return {
      description: item.description || "",
      qty: round2(qty),
      unit: item.unit || "EA",
      unit_price: price,
      total: round2(qty * price),
    };
  });
}
