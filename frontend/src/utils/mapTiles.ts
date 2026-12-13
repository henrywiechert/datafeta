// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Optional raster tiles under maps (XYZ / Web Mercator, 256 px).
 *
 * Off unless the server sets MAP_TILE_URL (`appConfig.mapTiles`). Map space
 * (x = longitude, y = Mercator y of the latitude, both in degrees; see
 * mapUtils) is linear in tile coordinates, so a tile's place in the frame is
 * exact without d3-geo: tile x = (x + 180) / 360 · 2^z, tile y = (180 − y) / 360 · 2^z.
 */
import type { MapTileConfig } from '../services/api/appConfigApi';
import { MAP_WORLD_SPACE_BOUNDS, type MapSpaceBounds } from './mapUtils';

export type { MapTileConfig };

let tileConfig: MapTileConfig | null = null;

/** Set from the app config once it has loaded (AppConfigProvider). */
export function setMapTileConfig(config: MapTileConfig | null): void {
  tileConfig = config && config.url ? config : null;
}

export function getMapTileConfig(): MapTileConfig | null {
  return tileConfig;
}

export const MAP_TILE_SIZE = 256;
/** Upper bound on tiles per frame (a huge cell at a fractional zoom). */
const MAX_TILES_PER_FRAME = 400;

/** One tile placed in the frame, in px (the frame's top-left is 0, 0). */
export interface PlacedTile {
  href: string;
  x: number;
  y: number;
  size: number;
}

export function tileUrl(template: string, z: number, x: number, y: number): string {
  return template.replace(/\{z\}/g, String(z)).replace(/\{x\}/g, String(x)).replace(/\{y\}/g, String(y));
}

/**
 * Tiles covering a frame that shows the map-space region `space` in
 * `width` × `height` px. The region is cut to the world and fitted into the
 * frame centred at one scale, as the projection's domain fit does (the two only
 * differ from the full frame when the frame is wider than the world).
 */
export function tilesForFrame(
  space: MapSpaceBounds,
  width: number,
  height: number,
  config: Pick<MapTileConfig, 'url' | 'maxZoom'>,
): PlacedTile[] {
  const [wx0, wy0, wx1, wy1] = MAP_WORLD_SPACE_BOUNDS;
  const x0 = Math.max(wx0, space[0]);
  const y0 = Math.max(wy0, space[1]);
  const x1 = Math.min(wx1, space[2]);
  const y1 = Math.min(wy1, space[3]);
  if (!(width > 0) || !(height > 0) || !(x1 > x0) || !(y1 > y0)) return [];

  const scale = Math.min(width / (x1 - x0), height / (y1 - y0)); // px per map-space degree
  const offsetX = (width - scale * (x1 - x0)) / 2;
  const offsetY = (height - scale * (y1 - y0)) / 2;

  // The zoom whose tiles show closest to their own 256 px.
  const worldPx = 360 * scale;
  const z = Math.max(0, Math.min(config.maxZoom, Math.round(Math.log2(worldPx / MAP_TILE_SIZE))));
  const n = 2 ** z;
  const tileSpan = 360 / n; // map-space degrees per tile
  const size = tileSpan * scale;

  const first = (v: number) => Math.max(0, Math.floor(v));
  const last = (v: number) => Math.min(n - 1, Math.ceil(v) - 1);
  const ix0 = first(((x0 + 180) / 360) * n);
  const ix1 = last(((x1 + 180) / 360) * n);
  const iy0 = first(((180 - y1) / 360) * n);
  const iy1 = last(((180 - y0) / 360) * n);
  if ((ix1 - ix0 + 1) * (iy1 - iy0 + 1) > MAX_TILES_PER_FRAME) return [];

  const tiles: PlacedTile[] = [];
  for (let ty = iy0; ty <= iy1; ty++) {
    for (let tx = ix0; tx <= ix1; tx++) {
      tiles.push({
        href: tileUrl(config.url, z, tx, ty),
        x: offsetX + (tx * tileSpan - 180 - x0) * scale,
        y: offsetY + (y1 - (180 - ty * tileSpan)) * scale,
        size,
      });
    }
  }
  return tiles;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * A Plot render-function mark drawing the tiles as SVG images. Each tile is
 * drawn half a pixel larger on every side, so anti-aliased edges do not show
 * seams between neighbours.
 */
export function tileLayerMark(tiles: PlacedTile[]): () => SVGGElement {
  return () => {
    const g = document.createElementNS(SVG_NS, 'g') as SVGGElement;
    g.setAttribute('aria-label', 'map tiles');
    g.setAttribute('pointer-events', 'none');
    for (const tile of tiles) {
      const image = document.createElementNS(SVG_NS, 'image');
      image.setAttribute('href', tile.href);
      image.setAttribute('x', String(tile.x - 0.5));
      image.setAttribute('y', String(tile.y - 0.5));
      image.setAttribute('width', String(tile.size + 1));
      image.setAttribute('height', String(tile.size + 1));
      image.setAttribute('preserveAspectRatio', 'none');
      g.appendChild(image);
    }
    return g;
  };
}
