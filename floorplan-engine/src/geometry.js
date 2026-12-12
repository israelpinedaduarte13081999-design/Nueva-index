/** Feet-and-inches label, e.g. 9' 3" or 13' 0". */
export function formatFtIn(feet) {
  const sign = feet < 0 ? "-" : "";
  let inches = Math.round(Math.abs(feet) * 12);
  const whole = Math.floor(inches / 12);
  const inch = inches % 12;
  return `${sign}${whole}' ${inch}"`;
}

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function polygonArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

export function polygonPerimeter(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    sum += distance(points[i], points[(i + 1) % points.length]);
  }
  return sum;
}

export function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function edgesOf(points) {
  const areaSign = signedArea(points);
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    const len = distance(a, b) || 1e-9;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    // rectanglePoints winds clockwise on a y-down screen and has a positive shoelace area.
    // The left normal of that winding points into the room, so it is flipped outward.
    const outward = areaSign >= 0 ? -1 : 1;
    return {
      index: i,
      a,
      b,
      length: len,
      ux,
      uy,
      nx: -uy * outward,
      ny: ux * outward,
    };
  });
}

export function signedArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function bboxOf(points, pad = 0) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  points.forEach((p) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  });
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
  };
}

export function centroid(points) {
  const area = signedArea(points);
  if (Math.abs(area) < 1e-8) {
    const box = bboxOf(points);
    return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const cross = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

export function pointOnEdge(edge, distanceFt) {
  const t = Math.max(0, Math.min(edge.length, distanceFt));
  return { x: edge.a.x + edge.ux * t, y: edge.a.y + edge.uy * t };
}

export function rectanglePoints(x, y, width, length) {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + length },
    { x, y: y + length },
  ];
}

export function edgeName(index) {
  return ["north", "east", "south", "west"][index] || `edge-${index}`;
}

function segmentEdgeHit(a, b, edge) {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = edge.b.x - edge.a.x;
  const sy = edge.b.y - edge.a.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qpx = edge.a.x - a.x;
  const qpy = edge.a.y - a.y;
  const t = (qpx * sy - qpy * sx) / den;
  const u = (qpx * ry - qpy * rx) / den;
  if (t < -0.001 || t > 1.001 || u < -0.001 || u > 1.001) return null;
  const tc = Math.max(0, Math.min(1, t));
  const uc = Math.max(0, Math.min(1, u));
  return {
    edge: edge.index,
    t: tc,
    u: uc,
    point: { x: a.x + rx * tc, y: a.y + ry * tc },
  };
}

function walkSplit(points, from, to) {
  const n = points.length;
  const pts = [{ x: from.point.x, y: from.point.y }];
  let k = (from.edge + 1) % n;
  let guard = 0;
  while (guard++ <= n + 1) {
    const vertex = points[k];
    const prev = pts[pts.length - 1];
    if (Math.hypot(vertex.x - prev.x, vertex.y - prev.y) > 0.02) pts.push({ x: vertex.x, y: vertex.y });
    if (k === to.edge) break;
    k = (k + 1) % n;
  }
  const end = { x: to.point.x, y: to.point.y };
  const prev = pts[pts.length - 1];
  if (Math.hypot(end.x - prev.x, end.y - prev.y) > 0.02) pts.push(end);
  if (pts.length >= 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.02) pts.pop();
  return pts.length >= 3 ? pts : null;
}

/** Split a room polygon with a segment that enters on one edge and leaves on another. */
export function splitPolygon(points, a, b) {
  if (!points || points.length < 3 || !a || !b) return null;
  if (distance(a, b) < 0.2) return null;
  const hits = [];
  edgesOf(points).forEach((edge) => {
    const hit = segmentEdgeHit(a, b, edge);
    if (hit) hits.push(hit);
  });
  hits.sort((p, q) => p.t - q.t);
  const pair = [];
  hits.forEach((hit) => {
    if (!pair.length) { pair.push(hit); return; }
    if (hit.edge === pair[0].edge) return;
    if (Math.abs(hit.t - pair[0].t) < 0.01) return;
    if (pair.length === 1) pair.push(hit);
  });
  if (pair.length < 2) return null;
  const left = walkSplit(points, pair[0], pair[1]);
  const right = walkSplit(points, pair[1], pair[0]);
  if (!left || !right) return null;
  if (polygonArea(left) < 1 || polygonArea(right) < 1) return null;
  return { a: left, b: right };
}
