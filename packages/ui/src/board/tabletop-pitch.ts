import type { Graphics } from "@pixi/graphics";
import type { TerrainSkin } from "./terrain-skins";
import { pitchWideZoneColumns } from "./pitch-layout";

/** Static, deterministic tabletop paint. It is redrawn only when skin or dimensions change. */
export function drawTabletopPitch(g: Graphics, rows: number, columns: number, cs: number, skin: TerrainSkin) {
  const width = columns * cs;
  const height = rows * cs;
  g.clear();
  g.beginFill(skin.fieldColor);
  g.drawRect(0, 0, width, height);
  g.endFill();

  // Mown lanes and darker edges give the playing surface depth without altering hitboxes.
  for (let row = 1; row < rows - 1; row++) {
    g.beginFill(row % 4 < 2 ? 0xffffff : 0x000000, 0.065);
    g.drawRect(0, row * cs, width, cs);
    g.endFill();
  }
  for (let col = 0; col < columns; col++) {
    const edgeDistance = Math.min(col, columns - 1 - col);
    if (edgeDistance >= 2) continue;
    g.beginFill(0x000000, edgeDistance === 0 ? .09 : .035);
    g.drawRect(col * cs, cs, cs, Math.max(0, height - 2 * cs));
    g.endFill();
  }
  // Group same-color flecks into two batches; stable across replays and animation frames.
  for (const [color, alpha, offset] of [[0xffffff, .12, 0], [0x182319, .14, 1]]) {
    g.beginFill(color, alpha);
    for (let row = 1; row < rows - 1; row++) {
      for (let col = 0; col < columns; col++) {
        const seed = (row * 101 + col * 37 + offset * 17) % 97;
        for (let j = 0; j < 3; j++) {
          const x = (col + ((seed * 7 + j * 23) % 83 + 8) / 100) * cs;
          const y = (row + ((seed * 3 + j * 19) % 83 + 8) / 100) * cs;
          g.drawEllipse(x, y, Math.max(.45, cs * .047), Math.max(.45, cs * .023));
        }
      }
    }
    g.endFill();
  }

  // Painted end zones, with a quiet alternating pattern and bold touch lines.
  for (const [y, color] of [[0, skin.endzoneTeamAColor], [height - cs, skin.endzoneTeamBColor]]) {
    g.beginFill(color);
    g.drawRect(0, y, width, cs);
    g.endFill();
    g.beginFill(skin.endzoneSecondaryColor, .10);
    for (let col = 0; col < columns; col += 2) g.drawRect(col * cs, y, cs, cs);
    g.endFill();
  }

  if (skin.id === "goat") {
    const gold = skin.centerLineColor;
    // A mirrored paper-cut goat, swept horns and tasselled lanterns.
    const cx = width / 2, cy = height / 2;
    g.lineStyle(cs * .05, gold, .54);
    g.beginFill(0x951d25, .48);
    g.drawCircle(cx, cy, cs * 2.45);
    g.endFill();
    g.drawCircle(cx, cy, cs * 2.29);
    for (const sign of [-1, 1]) {
      const x = (n: number) => cx + sign * n * cs;
      const y = (n: number) => cy + n * cs;
      g.lineStyle(0);
      g.beginFill(0xffda87, .65);
      for (const path of [
        [[0,-.8],[.44,-.7],[.78,-.34],[.39,.7],[.18,1],[0,1.67]],
        [[.13,-.77],[.55,-1.4],[1.33,-1.68],[1.99,-.92],[1.32,-1.28],[.92,-1.12],[.57,-.54]],
        [[.67,-.39],[1.63,-.54],[1.18,-.04],[.7,.04]],
        [[.2,.96],[.42,.84],[.28,1.47],[0,1.95]],
      ]) g.drawPolygon(path.flatMap(([dx,dy]) => [x(dx), y(dy)]));
      g.endFill();
      g.beginFill(0x571221,.95);
      g.drawPolygon([x(.16),y(.15),x(.56),y(.06),x(.37),y(.24)]);
      g.drawPolygon([cx,y(.75),x(.19),y(.69),cx,y(.91)]);
      g.endFill();
      for (const top of [true,false]) {
        const lx = x(columns/2 - 1.5), ly = top ? cs*1.7 : height-cs*1.7;
        g.lineStyle(cs*.035,gold,.85);
        g.moveTo(lx,ly-cs*.84); g.lineTo(lx,ly+cs*.84);
        g.beginFill(0xc32928,.86); g.drawEllipse(lx,ly,cs*.46,cs*.55); g.endFill();
        g.drawEllipse(lx,ly,cs*.22,cs*.55);
      }
    }
  }

  // Grid remains visible in every cell, including both end zones.
  g.lineStyle(Math.max(.5, cs * .022), skin.gridColor, skin.gridAlpha);
  for (let col = 1; col < columns; col++) {
    g.moveTo(col * cs, 0); g.lineTo(col * cs, height);
  }
  for (let row = 1; row < rows; row++) {
    g.moveTo(0, row * cs); g.lineTo(width, row * cs);
  }

  g.lineStyle(Math.max(1, cs * .055), skin.lineColor, .9);
  g.drawRect(0, 0, width, height);
  for (const y of [cs, height - cs]) {
    g.moveTo(0, y); g.lineTo(width, y);
  }
  for (const col of pitchWideZoneColumns(columns)) {
    g.moveTo(col * cs, 0); g.lineTo(col * cs, height);
  }
  // Midfield medallion and center line: understated so legal moves remain dominant.
  g.lineStyle(Math.max(.8, cs * .035), skin.centerLineColor, .35);
  g.drawCircle(width / 2, height / 2, cs * 1.15);
  g.lineStyle(Math.max(1, cs * .08), skin.centerLineColor, .95);
  g.moveTo(0, height / 2); g.lineTo(width, height / 2);
}

/** A miniature-sized leather football (not a large disc that obscures a figurine). */
export function drawTabletopBall(g: Graphics, x: number, y: number, cs: number, carried: boolean) {
  const rx = cs * (carried ? .14 : .22);
  const ry = rx * .64;
  g.lineStyle(0);
  g.beginFill(0x000000, .35);
  g.drawEllipse(x + 1, y + 2, rx + 1, ry + 1);
  g.endFill();
  g.lineStyle(Math.max(.8, cs * .035), 0xf4db9c, 1);
  g.beginFill(0x77431f);
  g.drawEllipse(x, y, rx, ry);
  g.endFill();
  g.lineStyle(Math.max(.7, cs * .025), 0xfff1d0, 1);
  g.moveTo(x - rx * .55, y); g.lineTo(x + rx * .55, y);
  for (const offset of [-.3, 0, .3]) {
    g.moveTo(x + rx * offset, y - ry * .35);
    g.lineTo(x + rx * offset, y + ry * .35);
  }
}
