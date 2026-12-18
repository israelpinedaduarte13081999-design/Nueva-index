import { readFileSync } from "node:fs";
import { grandTotalAreas, projectWithTakeoff, renderFullPlanSVG, renderRoomCropSVG } from "../index.js";

const expected = {
  "sitting-room": { sf_floor: 105.91, sy_flooring: 11.77, lf_ceil_perimeter: 42, lf_floor_perimeter: 34.67, sf_walls: 287.11, sf_ceiling: 105.91 },
  bathroom: { sf_floor: 49.1, sy_flooring: 5.46, lf_ceil_perimeter: 28.5, lf_floor_perimeter: 26.67, sf_walls: 215.78, sf_ceiling: 49.1 },
  hallway: { sf_floor: 144.49, sy_flooring: 16.05, lf_ceil_perimeter: 82.7, lf_floor_perimeter: 66.78, sf_walls: 555.48, sf_ceiling: 144.49 },
  bedroom: { sf_floor: 156, sy_flooring: 17.33, lf_ceil_perimeter: 50, lf_floor_perimeter: 45, sf_walls: 358.17, sf_ceiling: 156 },
  "bathroom-2": { sf_floor: 40, sy_flooring: 4.44, lf_ceil_perimeter: 26, lf_floor_perimeter: 23, sf_walls: 188, sf_ceiling: 40 },
};

const project = JSON.parse(readFileSync(new URL("./110-sagebrush.json", import.meta.url), "utf8"));
const ready = projectWithTakeoff(project);
let failed = 0;

ready.rooms.forEach((room) => {
  const want = expected[room.id];
  if (!want) return;
  Object.keys(want).forEach((key) => {
    const got = room.metrics[key];
    if (Math.abs(got - want[key]) > 0.001) {
      failed += 1;
      console.error(`${room.id} ${key}: got ${got} expected ${want[key]}`);
    }
  });
  const floorItem = room.line_items_resolved.find((item) => item.unit === "SF" && /floor prep|mortar bed/i.test(item.description));
  if (floorItem && Math.abs(floorItem.qty - want.sf_floor) > 0.001) {
    failed += 1;
    console.error(`${room.id} floor qty ${floorItem.qty}`);
  }
  const trim = room.line_items_resolved.find((item) => item.unit === "LF");
  if (trim && Math.abs(trim.qty - want.lf_floor_perimeter) > 0.001) {
    failed += 1;
    console.error(`${room.id} trim qty ${trim.qty}`);
  }
  const crop = renderRoomCropSVG(project, room.id);
  if (!crop.includes("<svg") || !crop.includes(room.name)) {
    failed += 1;
    console.error(`${room.id} crop missing`);
  }
  if (!crop.includes('fill="#ffffff"') || !crop.includes('stroke="#000000"') || !crop.includes('stroke-linejoin="miter"')) {
    failed += 1;
    console.error(`${room.id} wall stroke missing`);
  }
});

const full = renderFullPlanSVG(project);
["SITTING ROOM", "BATHROOM", "HALLWAY", "BEDROOM", "CLOSET", "BASEMENT ENTRY", "SKETCH1 - Main Level"].forEach((label) => {
  if (!full.includes(label)) {
    failed += 1;
    console.error(`full plan missing ${label}`);
  }
});

const excluded = ready.rooms.filter((room) => !room.included).map((room) => room.id);
if (excluded.join(",") !== "basement-entry,closet") {
  failed += 1;
  console.error("excluded rooms", excluded);
}

const areas = grandTotalAreas(project);
const areaExpect = {
  sf_floor: 495.5,
  sf_ceiling: 495.5,
  sf_walls: 1604.54,
  sf_walls_and_ceiling: 2100.04,
  sy_flooring: 55.06,
  lf_floor_perimeter: 196.12,
  lf_ceil_perimeter: 229.2,
  floor_area: 495.5,
  total_area: 495.5,
  interior_wall_area: 1604.54,
  exterior_wall_area: 0,
  sf_long_wall: 0,
  sf_short_wall: 0,
  roof_surface: 0,
  roof_squares: 0,
  roof_perimeter: 0,
  roof_ridge: 0,
  roof_hip: 0,
};
Object.keys(areaExpect).forEach((key) => {
  if (Math.abs(areas[key] - areaExpect[key]) > 0.001) {
    failed += 1;
    console.error(`grand ${key}: got ${areas[key]} expected ${areaExpect[key]}`);
  }
});
if (!(areas.exterior_perimeter > 0)) {
  failed += 1;
  console.error("exterior perimeter missing", areas.exterior_perimeter);
}
const pair = grandTotalAreas({
  wall_thickness_ft: 5 / 12,
  rooms: [
    { id: "a", included: true, x: 0, y: 0, width_ft: 10, length_ft: 10 },
    { id: "b", included: true, x: 10 + 5 / 12, y: 0, width_ft: 10, length_ft: 10 },
    { id: "skip", included: false, x: 100, y: 100, width_ft: 8, length_ft: 8 },
  ],
});
if (Math.abs(pair.sf_floor - 200) > 0.001 || Math.abs(pair.exterior_perimeter - 60) > 0.05) {
  failed += 1;
  console.error("paired rooms", pair.sf_floor, pair.exterior_perimeter);
}
if (pair.sf_walls_and_ceiling !== Math.round((pair.sf_walls + pair.sf_ceiling) * 100) / 100) {
  failed += 1;
  console.error("walls and ceiling", pair);
}

if (failed) {
  console.error(`${failed} checks failed`);
  process.exit(1);
}
console.log("110 Sagebrush takeoff matches the estimate PDF.");
ready.rooms.filter((room) => expected[room.id]).forEach((room) => {
  const m = room.metrics;
  console.log(
    `${room.name.padEnd(16)} floor ${m.sf_floor.toFixed(2)} SF  ${m.sy_flooring.toFixed(2)} SY  ` +
      `perim ${m.lf_floor_perimeter.toFixed(2)} LF  walls ${m.sf_walls.toFixed(2)} SF`
  );
});
