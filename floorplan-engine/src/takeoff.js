import { polygonArea, polygonPerimeter, round2 } from "./geometry.js";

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
