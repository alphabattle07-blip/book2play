import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export interface AuthJwtPayload {
  userId: string;
  email: string;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthJwtPayload;
}

export function signAuthToken(payload: AuthJwtPayload): string {
  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as AuthJwtPayload;
    if (!decoded?.userId) {
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }
    req.auth = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
  }
}

/**
 * Attaches `req.auth` if a valid Bearer JWT is present, or leaves it undefined
 * for guest / public-domain requests without rejecting the request.
 */
export function optionalAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    try {
      const decoded = jwt.verify(token, env.jwtSecret) as AuthJwtPayload;
      if (decoded?.userId) {
        req.auth = decoded;
      }
    } catch {
      // Ignore expired/invalid token in optional mode
    }
  }
  next();
}
