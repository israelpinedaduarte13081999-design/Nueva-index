import { grandTotalAreas, normalizeProject, partitionPlan, takeoffRoom } from "../index.js";

let failed = 0;
function check(name, ok, detail) {
  if (ok) return;
  failed += 1;
  console.error(name, detail || "");
}

const room = {
  id: "room-1",
  points: [
    { x: 0, y: 0 },
    { x: 16, y: 0 },
    { x: 16, y: 12 },
    { x: 0, y: 12 },
  ],
};

const started = Date.now();
const closet = partitionPlan([room], [], [
  { x1: 12, y1: 0, x2: 12, y2: 3 },
  { x1: 12, y1: 3, x2: 16, y2: 3 },
]);
check("closet finishes", Date.now() - started < 500, Date.now() - started);
const closetAreas = closet.rooms.map((item) => Math.round(takeoffRoom({ points: item.points, height_ft: 8, openings: [] }).sf_floor * 100) / 100).sort((a, b) => a - b);
check("closet changed", closet.changed);
check("closet faces", closet.rooms.length === 2, closet.rooms.length);
check("closet 12", closetAreas[0] === 12, closetAreas);
check("room 180", closetAreas[1] === 180, closetAreas);
check("closet keeps parent", closet.rooms.some((item) => item.sourceId === "room-1" && Math.abs(takeoffRoom({ points: item.points, openings: [] }).sf_floor - 180) < 0.01));
const closetPlan = {
  rooms: closet.rooms.map((item, index) => ({
    id: item.sourceId || `new-${index}`,
    included: true,
    polygon: item.points,
    height_ft: 8,
    openings: [],
  })),
};
const closetGrand = grandTotalAreas(closetPlan);
check("grand 192", closetGrand.sf_floor === 192, closetGrand.sf_floor);

const split = partitionPlan([room], [], [{ x1: 8, y1: 0, x2: 8, y2: 12 }]);
const splitAreas = split.rooms.map((item) => takeoffRoom({ points: item.points, openings: [] }).sf_floor).sort((a, b) => a - b);
check("split two", split.rooms.length === 2, split.rooms.length);
check("split halves", splitAreas[0] === 96 && splitAreas[1] === 96, splitAreas);

const outside = partitionPlan([room], [], [
  { x1: 4, y1: 12, x2: 4, y2: 16 },
  { x1: 4, y1: 16, x2: 10, y2: 16 },
  { x1: 10, y1: 16, x2: 10, y2: 12 },
]);
check("outside faces", outside.rooms.length === 2, outside.rooms.map((item) => takeoffRoom({ points: item.points, openings: [] }).sf_floor));
const outsideAreas = outside.rooms.map((item) => takeoffRoom({ points: item.points, openings: [] }).sf_floor).sort((a, b) => a - b);
check("outside keeps 192", outsideAreas[1] === 192, outsideAreas);
check("outside adds 24", outsideAreas[0] === 24, outsideAreas);

const legacy = normalizeProject({ rooms: [{ id: "old", x: 2, y: 3, width: 16, height: 12 }] });
check("legacy vertices", legacy.rooms[0].points.length === 4, legacy.rooms[0].points);
check("legacy area", takeoffRoom(legacy.rooms[0]).sf_floor === 192, takeoffRoom(legacy.rooms[0]).sf_floor);

const fromVertices = normalizeProject({
  rooms: [{ id: "poly", vertices: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], height_ft: 8 }],
});
check("vertices area", takeoffRoom(fromVertices.rooms[0]).sf_floor === 12, takeoffRoom(fromVertices.rooms[0]).sf_floor);

const saved = JSON.parse(JSON.stringify({
  rooms: closet.rooms.map((item, index) => ({
    id: item.sourceId || `new-${index}`,
    name: item.sourceId ? "Room 1" : "Room 2",
    included: true,
    height_ft: 8,
    vertices: item.points,
    polygon: item.points,
    openings: [],
  })),
}));
const reloaded = normalizeProject(saved);
const reloadAreas = reloaded.rooms.map((item) => takeoffRoom(item).sf_floor).sort((a, b) => a - b);
check("reload closet", reloadAreas[0] === 12 && reloadAreas[1] === 180, reloadAreas);
check("reload grand", grandTotalAreas(saved).sf_floor === 192, grandTotalAreas(saved).sf_floor);
check("reload vertices", reloaded.rooms.every((item) => item.points.length >= 4), reloaded.rooms.map((item) => item.points.length));

if (failed) {
  console.error(failed + " checks failed");
  process.exit(1);
}
console.log("partition ok", { closet: closetAreas, split: splitAreas, outside: outsideAreas, grand: closetGrand.sf_floor });
