import { polygonArea, signedArea } from "./geometry.js";

const EPS = 0.02;

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function keyOf(p) {
  return `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
}

function clonePoint(p) {
  return { x: p.x, y: p.y };
}

function projectOnSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return { point: clonePoint(a), t: 0, d: dist(p, a) };
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const point = { x: a.x + dx * t, y: a.y + dy * t };
  return { point, t, d: dist(p, point) };
}

function segmentHits(a, b) {
  const rx = a.x2 - a.x1;
  const ry = a.y2 - a.y1;
  const sx = b.x2 - b.x1;
  const sy = b.y2 - b.y1;
  const den = rx * sy - ry * sx;
  const hits = [];
  const consider = (p) => {
    if (!hits.some((hit) => dist(hit, p) <= EPS)) hits.push(p);
  };
  if (Math.abs(den) < 1e-10) {
    [{ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }].forEach((p) => {
      const hit = projectOnSegment(p, { x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 });
      if (hit.d <= EPS) consider(hit.point);
    });
    [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }].forEach((p) => {
      const hit = projectOnSegment(p, { x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 });
      if (hit.d <= EPS) consider(hit.point);
    });
    return hits;
  }
  const qpx = b.x1 - a.x1;
  const qpy = b.y1 - a.y1;
  const t = (qpx * sy - qpy * sx) / den;
  const u = (qpx * ry - qpy * rx) / den;
  if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
    consider({ x: a.x1 + rx * Math.max(0, Math.min(1, t)), y: a.y1 + ry * Math.max(0, Math.min(1, t)) });
  }
  return hits;
}

function splitSegments(segments) {
  let current = segments
    .map((seg) => ({ x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2 }))
    .filter((seg) => dist({ x: seg.x1, y: seg.y1 }, { x: seg.x2, y: seg.y2 }) > EPS);
  for (let pass = 0; pass < 24; pass += 1) {
    const cuts = current.map(() => []);
    for (let i = 0; i < current.length; i += 1) {
      for (let j = i + 1; j < current.length; j += 1) {
        segmentHits(current[i], current[j]).forEach((p) => {
          cuts[i].push(p);
          cuts[j].push(p);
        });
      }
    }
    let changed = false;
    const next = [];
    current.forEach((seg, index) => {
      const a = { x: seg.x1, y: seg.y1 };
      const b = { x: seg.x2, y: seg.y2 };
      const points = [a];
      cuts[index].forEach((p) => {
        const hit = projectOnSegment(p, a, b);
        if (hit.d > EPS || hit.t <= 0.001 || hit.t >= 0.999) return;
        if (!points.some((q) => dist(q, hit.point) <= EPS)) points.push(hit.point);
      });
      points.push(b);
      points.sort((p, q) => projectOnSegment(p, a, b).t - projectOnSegment(q, a, b).t);
      if (points.length > 2) changed = true;
      for (let i = 1; i < points.length; i += 1) {
        if (dist(points[i - 1], points[i]) > EPS) {
          next.push({ x1: points[i - 1].x, y1: points[i - 1].y, x2: points[i].x, y2: points[i].y });
        }
      }
    });
    current = next;
    if (!changed) break;
  }
  return current;
}

function clockwise(points) {
  const ring = points.map(clonePoint);
  if (signedArea(ring) < 0) ring.reverse();
  return ring;
}

function centroid(points) {
  let x = 0;
  let y = 0;
  points.forEach((p) => { x += p.x; y += p.y; });
  return { x: x / points.length, y: y / points.length };
}

function inside(points, p) {
  let c = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (((a.y > p.y) !== (b.y > p.y)) && p.x < ((b.x - a.x) * (p.y - a.y)) / ((b.y - a.y) || 1e-9) + a.x) c = !c;
  }
  return c;
}

function facesFromSegments(segments) {
  const split = splitSegments(segments);
  const points = new Map();
  const outgoing = new Map();
  const remember = (p) => {
    const key = keyOf(p);
    if (!points.has(key)) points.set(key, { x: p.x, y: p.y });
    if (!outgoing.has(key)) outgoing.set(key, []);
    return key;
  };
  const addDir = (from, to) => {
    const list = outgoing.get(from);
    if (list.some((item) => item.to === to)) return;
    const a = points.get(from);
    const b = points.get(to);
    list.push({ to, angle: Math.atan2(b.y - a.y, b.x - a.x) });
  };
  split.forEach((seg) => {
    const a = remember({ x: seg.x1, y: seg.y1 });
    const b = remember({ x: seg.x2, y: seg.y2 });
    if (a === b) return;
    addDir(a, b);
    addDir(b, a);
  });
  outgoing.forEach((list) => list.sort((p, q) => p.angle - q.angle));
  const used = new Set();
  const faces = [];
  const limit = Math.max(8, split.length * 4 + 4);
  outgoing.forEach((list, start) => {
    list.forEach((edge) => {
      const startId = `${start}>${edge.to}`;
      if (used.has(startId)) return;
      const ring = [];
      let from = start;
      let to = edge.to;
      let guard = 0;
      let closed = false;
      while (guard++ < limit) {
        const id = `${from}>${to}`;
        if (used.has(id) && ring.length) break;
        used.add(id);
        ring.push(clonePoint(points.get(from)));
        const options = outgoing.get(to) || [];
        const back = options.findIndex((item) => item.to === from);
        if (back < 0 || !options.length) break;
        const next = options[(back - 1 + options.length) % options.length];
        from = to;
        to = next.to;
        if (from === start && to === edge.to) {
          closed = true;
          break;
        }
      }
      if (!closed || ring.length < 3) return;
      const clean = [];
      ring.forEach((p) => {
        if (!clean.length || dist(clean[clean.length - 1], p) > EPS) clean.push(p);
      });
      if (clean.length >= 3 && dist(clean[0], clean[clean.length - 1]) <= EPS) clean.pop();
      if (clean.length < 3 || polygonArea(clean) < 1) return;
      if (signedArea(clean) <= 0) return;
      faces.push(clockwise(clean));
    });
  });
  const unique = [];
  faces.forEach((face) => {
    const area = polygonArea(face);
    const c = centroid(face);
    if (unique.some((other) => Math.abs(polygonArea(other) - area) < 0.05 && dist(centroid(other), c) < 0.05)) return;
    unique.push(face);
  });
  return unique;
}

function roomSegments(points) {
  const segs = [];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  }
  return segs;
}

function edgeCovered(faceEdges, seg) {
  const mid = { x: (seg.x1 + seg.x2) / 2, y: (seg.y1 + seg.y2) / 2 };
  return faceEdges.some((edge) => projectOnSegment(mid, edge.a, edge.b).d <= 0.08);
}

/**
 * Close rooms from wall strokes.
 * Room polygons are the measured interior faces. A shared wall is the same edge,
 * so floor areas of a split add back to the original room.
 */
export function partitionPlan(rooms, walls, strokes) {
  const sourceRooms = (rooms || []).map((room) => ({
    sourceId: room.id,
    points: (room.points || []).map(clonePoint),
  })).filter((room) => room.points.length >= 3);
  const strokeSegs = (strokes || [])
    .map((seg) => ({ x1: Number(seg.x1) || 0, y1: Number(seg.y1) || 0, x2: Number(seg.x2) || 0, y2: Number(seg.y2) || 0 }))
    .filter((seg) => dist({ x: seg.x1, y: seg.y1 }, { x: seg.x2, y: seg.y2 }) > 0.15);
  if (!strokeSegs.length) return { changed: false, rooms: sourceRooms, walls: walls || [] };
  const segments = [];
  sourceRooms.forEach((room) => segments.push(...roomSegments(room.points)));
  (walls || []).forEach((wall) => segments.push({ x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 }));
  segments.push(...strokeSegs);
  const faces = facesFromSegments(segments);
  if (!faces.length) return { changed: false, rooms: sourceRooms, walls: walls || [] };

  const claimed = new Set();
  const out = [];
  let split = false;
  sourceRooms.forEach((room) => {
    const owned = faces
      .map((face, index) => ({ face, index }))
      .filter((item) => !claimed.has(item.index) && inside(room.points, centroid(item.face)));
    if (!owned.length) {
      out.push({ sourceId: room.sourceId, points: room.points, fresh: false });
      return;
    }
    owned.sort((a, b) => polygonArea(b.face) - polygonArea(a.face));
    owned.forEach((item, order) => {
      claimed.add(item.index);
      out.push({
        sourceId: order === 0 ? room.sourceId : "",
        points: item.face,
        fresh: order !== 0,
        parentId: room.sourceId,
      });
    });
    if (owned.length > 1) split = true;
  });
  faces.forEach((face, index) => {
    if (claimed.has(index)) return;
    claimed.add(index);
    out.push({ sourceId: "", points: face, fresh: true, parentId: "" });
    split = true;
  });

  const faceEdges = [];
  out.forEach((room) => {
    for (let i = 0; i < room.points.length; i += 1) {
      faceEdges.push({ a: room.points[i], b: room.points[(i + 1) % room.points.length] });
    }
  });
  const leftover = [];
  (walls || []).concat(strokeSegs).forEach((wall) => {
    const seg = { x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 };
    if (!edgeCovered(faceEdges, seg)) leftover.push({ id: wall.id, x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2 });
  });

  const before = sourceRooms.map((room) => `${room.sourceId}:${room.points.length}:${polygonArea(room.points).toFixed(2)}`).join("|");
  const after = out.map((room) => `${room.sourceId}:${room.points.length}:${polygonArea(room.points).toFixed(2)}`).join("|");
  const changed = split || before !== after || leftover.length !== (walls || []).length;
  return { changed, rooms: out, walls: leftover };
}

export function insertJunctions(points, anchors) {
  const ring = (points || []).map(clonePoint);
  (anchors || []).forEach((anchor) => {
    let best = null;
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const hit = projectOnSegment(anchor, a, b);
      if (hit.d > 0.08 || hit.t <= 0.02 || hit.t >= 0.98) continue;
      if (!best || hit.d < best.d) best = { index: i, point: hit.point, d: hit.d };
    }
    if (best) ring.splice(best.index + 1, 0, best.point);
  });
  return ring;
}
