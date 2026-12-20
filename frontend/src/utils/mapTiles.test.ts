import { getMapTileConfig, setMapTileConfig, tileLayerMark, tilesForFrame, tileUrl } from './mapTiles';
import { MAP_WORLD_SPACE_BOUNDS } from './mapUtils';

const config = { url: 'https://t.example/{z}/{x}/{y}.png', maxZoom: 19 };

describe('tilesForFrame', () => {
  it('fills a 256 px frame showing the whole world with the zoom-0 tile', () => {
    expect(tilesForFrame(MAP_WORLD_SPACE_BOUNDS, 256, 256, config)).toEqual([
      { href: 'https://t.example/0/0/0.png', x: 0, y: 0, size: 256 },
    ]);
  });

  it('picks the zoom whose tiles show near 256 px, in tile order', () => {
    const tiles = tilesForFrame(MAP_WORLD_SPACE_BOUNDS, 512, 512, config);
    expect(tiles.map((t) => t.href)).toEqual([
      'https://t.example/1/0/0.png', 'https://t.example/1/1/0.png',
      'https://t.example/1/0/1.png', 'https://t.example/1/1/1.png',
    ]);
    expect(tiles[3]).toMatchObject({ x: 256, y: 256, size: 256 });
  });

  it('places a zoomed-in view: the north-east quarter of the world at zoom 2', () => {
    // Map-space [0, 0, 180, 180] in 512 px: tiles x 2..3, y 0..1 of zoom 2.
    const tiles = tilesForFrame([0, 0, 180, 180], 512, 512, config);
    expect(tiles.map((t) => t.href.replace('https://t.example/', ''))).toEqual([
      '2/2/0.png', '2/3/0.png', '2/2/1.png', '2/3/1.png',
    ]);
    expect(tiles[0]).toMatchObject({ x: 0, y: 0, size: 256 });
  });

  it('centres the world in a frame wider than it', () => {
    const [tile] = tilesForFrame(MAP_WORLD_SPACE_BOUNDS, 512, 256, config);
    expect(tile).toMatchObject({ x: 128, y: 0, size: 256 });
  });

  it('caps the zoom at maxZoom and draws nothing for an empty frame', () => {
    const tiles = tilesForFrame([0, 0, 0.001, 0.001], 256, 256, { ...config, maxZoom: 3 });
    expect(tiles[0].href).toContain('/3/');
    expect(tilesForFrame(MAP_WORLD_SPACE_BOUNDS, 0, 256, config)).toEqual([]);
  });
});

describe('tile config and mark', () => {
  afterEach(() => setMapTileConfig(null));

  it('is off until the app config sets a URL', () => {
    expect(getMapTileConfig()).toBeNull();
    setMapTileConfig({ ...config, attribution: '© Example' });
    expect(getMapTileConfig()?.url).toBe(config.url);
    setMapTileConfig({ ...config, url: '', attribution: '' });
    expect(getMapTileConfig()).toBeNull();
  });

  it('fills every placeholder in the template', () => {
    expect(tileUrl('https://{z}.t/{z}/{x}/{y}', 4, 5, 6)).toBe('https://4.t/4/5/6');
  });

  it('renders the tiles as SVG images that ignore the pointer', () => {
    const g = tileLayerMark([{ href: 'https://t.example/0/0/0.png', x: 0, y: 0, size: 256 }])();
    expect(g.getAttribute('pointer-events')).toBe('none');
    const image = g.querySelector('image')!;
    expect(image.getAttribute('href')).toBe('https://t.example/0/0/0.png');
    expect(image.getAttribute('width')).toBe('257');
  });
});
