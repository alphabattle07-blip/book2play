import { Router } from 'express';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { env } from '../config/env.js';
import { AuthenticatedRequest, optionalAuth } from '../middleware/authMiddleware.js';
import {
  canUserAccessAsset,
  getAssetById,
  markAssetStatus,
} from '../services/assetRegistryService.js';
import {
  createPlaybackUrlForAsset,
  resolveLocalObjectPath,
  verifyObjectExists,
} from '../services/storageService.js';

export const mediaRouter = Router();

const MIME_BY_FORMAT: Record<string, string> = {
  mp4: 'video/mp4',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  json: 'application/json',
};

/**
 * GET /api/media/assets/:assetId/url
 * Renews a secure signed playback URL (or verified backend stream URL) on demand
 * without re-running generation or mutating DB state.
 */
mediaRouter.get('/assets/:assetId/url', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const asset = await getAssetById(String(req.params.assetId));
    if (!asset || asset.status !== 'READY') {
      res.status(404).json({ error: 'Media asset not found or not ready.' });
      return;
    }

    if (!canUserAccessAsset(asset, req.auth?.userId)) {
      res.status(403).json({
        error: 'Access denied. This media asset belongs to a private user upload.',
      });
      return;
    }

    const exists = await verifyObjectExists(
      asset.storageKey,
      asset.storageProvider,
      asset.storageBucket,
      1,
    );
    if (!exists.exists) {
      await markAssetStatus(asset.id, 'MISSING');
      res.status(404).json({ error: 'Media object missing from storage and marked for repair.' });
      return;
    }

    const playbackUrl = await createPlaybackUrlForAsset({
      assetId: asset.id,
      storageKey: asset.storageKey,
      provider: asset.storageProvider,
      bucket: asset.storageBucket,
    });

    res.json({
      assetId: asset.id,
      playbackUrl,
      expiresInSeconds: env.signedUrlTtlSeconds,
      supportsRangeRequests: true,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to renew media playback URL.' });
  }
});

/**
 * HEAD /api/media/assets/:assetId
 * Fast metadata probe for iOS AVPlayer / Android ExoPlayer seeking without downloading bytes.
 */
mediaRouter.head('/assets/:assetId', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const asset = await getAssetById(String(req.params.assetId));
    if (!asset || asset.status !== 'READY') {
      res.status(404).end();
      return;
    }
    if (!canUserAccessAsset(asset, req.auth?.userId)) {
      res.status(403).end();
      return;
    }

    if (asset.storageProvider === 'supabase') {
      const signedUrl = await createPlaybackUrlForAsset({
        assetId: asset.id,
        storageKey: asset.storageKey,
        provider: 'supabase',
        bucket: asset.storageBucket,
      });
      res.redirect(302, signedUrl);
      return;
    }

    const filePath = resolveLocalObjectPath(asset.storageKey);
    const stat = await fsPromises.stat(filePath).catch(() => null);
    if (!stat || !stat.isFile() || stat.size === 0) {
      await markAssetStatus(asset.id, 'MISSING');
      res.status(404).end();
      return;
    }

    const contentType = MIME_BY_FORMAT[asset.fileFormat.toLowerCase()] || 'application/octet-stream';
    const etag = `"${asset.id}-${stat.size}"`;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', stat.size);
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', stat.mtime.toUTCString());
    res.setHeader(
      'Cache-Control',
      asset.accessScope === 'SHARED_REUSABLE'
        ? 'public, max-age=86400, immutable'
        : 'private, max-age=3600',
    );
    res.status(200).end();
  } catch {
    res.status(500).end();
  }
});

/**
 * GET /api/media/assets/:assetId
 *
 * Efficient, permission-checked media delivery:
 * - Zero DB writes on normal playback.
 * - Full HTTP Range support (206 Partial Content / 416) for instant MP4 seeking without full download.
 * - ETag / 304 Not Modified and scoped Cache-Control headers.
 * - Enforces PRIVATE_OWNER_ONLY access control at the backend level (403 Forbidden).
 */
mediaRouter.get('/assets/:assetId', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const asset = await getAssetById(String(req.params.assetId));
    if (!asset || asset.status !== 'READY') {
      res.status(404).json({ error: 'Media asset not found or not ready.' });
      return;
    }

    if (!canUserAccessAsset(asset, req.auth?.userId)) {
      res.status(403).json({
        error: 'Access denied. This media asset belongs to a private user upload.',
      });
      return;
    }

    if (asset.storageProvider === 'supabase') {
      const signedUrl = await createPlaybackUrlForAsset({
        assetId: asset.id,
        storageKey: asset.storageKey,
        provider: 'supabase',
        bucket: asset.storageBucket,
      });
      res.redirect(302, signedUrl);
      return;
    }

    const filePath = resolveLocalObjectPath(asset.storageKey);
    let stat: fs.Stats;
    try {
      stat = await fsPromises.stat(filePath);
      if (!stat.isFile() || stat.size === 0) {
        throw new Error('empty');
      }
    } catch {
      await markAssetStatus(asset.id, 'MISSING');
      res.status(404).json({ error: 'Media object missing from storage.' });
      return;
    }

    const contentType = MIME_BY_FORMAT[asset.fileFormat.toLowerCase()] || 'application/octet-stream';
    const totalSize = stat.size;
    const etag = `"${asset.id}-${totalSize}"`;
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', stat.mtime.toUTCString());
    res.setHeader(
      'Cache-Control',
      asset.accessScope === 'SHARED_REUSABLE'
        ? 'public, max-age=86400, immutable'
        : 'private, max-age=3600',
    );

    if (!rangeHeader && req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }

    if (rangeHeader) {
      const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;

      if (start >= totalSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', end - start + 1);
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', totalSize);
    fs.createReadStream(filePath).pipe(res);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to deliver media asset.' });
  }
});
