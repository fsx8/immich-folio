#!/usr/bin/env node
/**
 * Mock Immich server for /explore end-to-end verification (#945 fork).
 *
 * Speaks just enough of the Immich API for immich-folio: /server/ping,
 * /albums?shared=true, /albums/:id, /search/metadata (paged, withExif),
 * /assets/:id, /assets/:id/thumbnail, /assets/:id/video/playback,
 * /assets/:id/original.
 *
 * Two subpage albums with 2 photos each in different cities, one standalone
 * album, three locations total — enough for markers, the sheet, album
 * overlays and the lightbox. 1×1 PNGs as assets so screenshots show the
 * real pipeline (thumbnails, blur placeholders, lightbox previews).
 *
 * Usage: node scripts/mock-immich.mjs   (listens on 127.0.0.1:8899)
 */

import http from 'node:http';

const PORT = 8899;

/** A solid-colour 1×1 PNG (decode: zlib is overkill; this is a fixed blob). */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const asset = (id, city, country, lat, lng) => ({
  id,
  type: 'IMAGE',
  thumbhash: null,
  exifInfo: {
    description: `${city} impression`,
    city,
    country,
    latitude: lat,
    longitude: lng,
  },
  isEdited: false,
  isFavorite: false,
  isArchived: false,
});

const assets = [
  asset('11111111-1111-4111-8111-aaaa11111111', 'Gdańsk', 'Poland', 54.39, 18.65),
  asset('11111111-1111-4111-8111-aaaa11111112', 'Gdańsk', 'Poland', 54.4, 18.66),
  asset('22222222-2222-4222-8222-bbbb22222221', 'Hamburg', 'Germany', 53.55, 9.99),
  asset('22222222-2222-4222-8222-bbbb22222222', 'Hamburg', 'Germany', 53.56, 10.0),
  asset('33333333-3333-4333-8333-cccc33333331', 'Innsbruck', 'Austria', 47.27, 11.39),
];

const byAlbum = {
  '11111111-1111-4111-8111-111111111111': [
    '11111111-1111-4111-8111-aaaa11111111',
    '11111111-1111-4111-8111-aaaa11111112',
  ],
  '22222222-2222-4222-8222-222222222222': [
    '22222222-2222-4222-8222-bbbb22222221',
    '22222222-2222-4222-8222-bbbb22222222',
  ],
  '33333333-3333-4333-8333-333333333333': ['33333333-3333-4333-8333-cccc33333331'],
};

const albums = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    albumName: 'Ostsee',
    description: 'Baltic coast',
    albumThumbnailAssetId: '11111111-1111-4111-8111-aaaa11111111',
    assetCount: 2,
    startDate: '2025-07-01T00:00:00.000Z',
    endDate: '2025-07-10T00:00:00.000Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    albumName: 'Hafen',
    description: 'Harbour lights',
    albumThumbnailAssetId: '22222222-2222-4222-8222-bbbb22222221',
    assetCount: 2,
    startDate: '2025-08-01T00:00:00.000Z',
    endDate: '2025-08-05T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    albumName: 'Alpen',
    description: 'Mountain light',
    albumThumbnailAssetId: '33333333-3333-4333-8333-cccc33333331',
    assetCount: 1,
    startDate: '2025-09-01T00:00:00.000Z',
    endDate: '2025-09-02T00:00:00.000Z',
  },
];

const assetIds = new Set(assets.map((a) => a.id));

/** The fixture asset, or null for an unknown id — no unrelated fallback. */
function assetPayload(id) {
  return assets.find((a) => a.id === id) ?? null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  // IMMICH_API_URL is <base>/api: strip the prefix so handlers match on the
  // Immich-native paths.
  const path = url.pathname.replace(/^\/api/, '') || '/';
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, { 'Content-Type': type });
    res.end(body);
  };

  if (path === '/server/ping') return send(200, JSON.stringify({ res: 'pong' }));

  if (path === '/albums' && url.searchParams.get('shared') === 'true')
    return send(200, JSON.stringify(albums));

  const albumMatch = /^\/albums\/([\w-]+)$/.exec(path);
  if (albumMatch) {
    const album = albums.find((a) => a.id === albumMatch[1]);
    if (!album) return send(404, JSON.stringify({ error: 'not found' }));
    const ids = byAlbum[album.id] ?? [];
    return send(
      200,
      JSON.stringify({
        ...album,
        assets: ids.map(assetPayload).filter(Boolean),
      }),
    );
  }

  if (path === '/search/metadata') {
    // Paged metadata search: the request body carries albumIds, page, size.
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let parsed = {};
      try {
        parsed = JSON.parse(body || '{}');
      } catch {
        /* ignore */
      }
      const albumId = parsed.albumIds?.[0];
      const ids = byAlbum[albumId] ?? [];
      const size = Number(parsed.size) || 1000;
      const page = Number(parsed.page) || 1;
      const start = (page - 1) * size;
      const items = ids
        .slice(start, start + size)
        .map(assetPayload)
        .filter(Boolean);
      // nextPage is a string page number while more pages exist, null on the
      // last — fetchAlbumAssets() follows it, so a premature null would
      // silently truncate the album for any client paging below the full
      // size.
      const hasNext = start + size < ids.length;
      return send(
        200,
        JSON.stringify({
          assets: { items, nextPage: hasNext ? String(page + 1) : null },
          total: items.length,
        }),
      );
    });
    return undefined;
  }

  const assetMatch = /^\/assets\/([\w-]+)$/.exec(path);
  if (assetMatch) {
    const payload = assetPayload(assetMatch[1]);
    if (!payload) return send(404, JSON.stringify({ error: 'not found' }));
    return send(200, JSON.stringify(payload));
  }

  // Thumbnails, previews, originals: a real (tiny) PNG so Image, blur
  // placeholders and the lightbox render the actual pipeline. Unknown asset
  // ids 404 — a stale id falling back to some fixture's image hides exactly
  // the error a mock run is meant to surface.
  if (/^\/assets\/[\w-]+\/(thumbnail|original|video\/playback)$/.test(path)) {
    const imageId = /^\/assets\/([\w-]+)\//.exec(path)?.[1];
    if (!assetIds.has(imageId)) return send(404, JSON.stringify({ error: 'not found' }));
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
    return res.end(PNG_1PX);
  }

  return send(404, JSON.stringify({ error: `unhandled ${path}` }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock-immich] listening on http://127.0.0.1:${PORT}`);
  console.log(`[mock-immich] albums: ${albums.map((a) => a.albumName).join(', ')}`);
});
