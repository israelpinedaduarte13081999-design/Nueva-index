export { formatFtIn, polygonArea, polygonPerimeter, edgesOf, pointOnEdge, bboxOf, rectanglePoints, splitPolygon } from "./src/geometry.js";
export { takeoffRoom, quantityFromSource, lineItemsForRoom, grandTotalAreas, exteriorPerimeterOfRooms } from "./src/takeoff.js";
export { normalizeProject, englishLabel } from "./src/model.js";
export {
  PLAN_PX,
  renderRoomCropSVG,
  renderFullPlanSVG,
  renderPlanInner,
  renderRoomMarkup,
  renderRoomPieces,
  renderEstimateHTML,
  projectWithTakeoff,
} from "./src/render.js";
