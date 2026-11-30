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
