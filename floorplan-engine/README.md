# floorplan-engine

Librería de planos 2D en SVG para estimados de restauración. El ejemplo `examples/110-sagebrush.json` reproduce las medidas del estimado de 110 Sagebrush Rd.

## Archivos

| Archivo | Rol |
| --- | --- |
| `index.js` | API pública |
| `src/model.js` | Proyecto, cuartos, puertas, `included`, polígono o rectángulo |
| `src/takeoff.js` | SF Floor, SY, LF Floor Perimeter, SF Walls, SF Ceiling y QTY de partidas |
| `src/geometry.js` | Área, perímetro, cotas en pies y pulgadas |
| `src/render.js` | `renderRoomCropSVG`, `renderFullPlanSVG`, HTML de impresión |
| `examples/110-sagebrush.json` | Planta con las medidas del PDF |
| `examples/verify.js` | Comprueba SF/LF contra el estimado |
| `editor.html` | Formulario y vista previa en vivo |

## Modelo

Cada cuarto tiene `x`, `y`, `width_ft`, `length_ft` y `height_ft` (8 ft si se omite). Un pasillo irregular usa `polygon`. `included: false` se dibuja en la planta y no genera página de partidas. Las etiquetas del plano salen en inglés.

Puertas y ventanas viven en `openings` (`kind`: `door`, `window`, `missing_wall`) con muro, offset, ancho y arco.

## Takeoff

El perímetro del piso descuenta puertas y missing walls. Las ventanas no. El área de muros es perímetro por altura menos cada abertura. Las partidas con `qty_source` `sf_floor` o `lf_floor_perimeter` toman esa cantidad.

## Uso

```js
import { renderRoomCropSVG, renderFullPlanSVG, projectWithTakeoff } from "./index.js";

const metrics = projectWithTakeoff(plan);
const crop = renderRoomCropSVG(plan, "bedroom");
const sketch = renderFullPlanSVG(plan);
```

`node examples/verify.js` confirma el ejemplo. El editor se abre en `/floorplan-engine/editor.html`.
