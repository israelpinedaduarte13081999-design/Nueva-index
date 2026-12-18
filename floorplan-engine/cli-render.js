import { readFileSync } from "node:fs";
import { grandTotalAreas, projectWithTakeoff, renderFullPlanSVG, renderRoomCropSVG } from "./index.js";

const plan = JSON.parse(readFileSync(0, "utf8"));
const ready = projectWithTakeoff(plan);
const rooms = ready.rooms
  .filter((room) => room.included)
  .map((room) => ({
    id: room.id,
    name: room.name,
    metrics: room.metrics,
    svg: renderRoomCropSVG(plan, room.id),
  }));
process.stdout.write(JSON.stringify({
  rooms,
  areas: grandTotalAreas(plan),
  full: rooms.length || ready.rooms.length ? renderFullPlanSVG(plan) : "",
}));
