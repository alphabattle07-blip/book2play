import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import {
  AuthenticatedRequest,
  requireAuth,
  signAuthToken,
} from '../middleware/authMiddleware.js';

export const authRouter = Router();

interface DbUserRow {
  id: string;
  name: string;
  email: string;
  password_hash?: string;
  daily_minutes_goal: number;
  selected_goals: string[];
  selected_categories: string[];
  created_at: string;
}

function serializeUser(row: DbUserRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    dailyMinutesGoal: Number(row.daily_minutes_goal ?? 10),
    selectedGoals: Array.isArray(row.selected_goals) ? row.selected_goals : [],
    selectedCategories: Array.isArray(row.selected_categories) ? row.selected_categories : [],
    createdAt: row.created_at,
  };
}

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Please enter a valid email address').toLowerCase(),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

const preferencesSchema = z.object({
  dailyMinutesGoal: z.number().int().min(1).max(120).optional(),
  selectedGoals: z.array(z.string()).max(20).optional(),
  selectedCategories: z.array(z.string()).max(20).optional(),
});

// Guard all auth routes if DATABASE_URL is missing
authRouter.use((_req, res, next) => {
  if (!isDatabaseConfigured()) {
    res.status(503).json({
      error:
        'Neon database is not configured yet. Add DATABASE_URL to server/.env and restart the server.',
    });
    return;
  }
  next();
});

/**
 * POST /api/auth/register
 */
authRouter.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    return;
  }

  const { name, email, password } = parsed.data;

  try {
    await ensureAuthSchema();
    const sql = getSql();

    const existing = (await sql`
      SELECT id FROM users WHERE email = ${email} LIMIT 1
    `) as Array<{ id: string }>;

    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists. Try signing in.' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const inserted = (await sql`
      INSERT INTO users (name, email, password_hash)
      VALUES (${name}, ${email}, ${passwordHash})
      RETURNING id, name, email, daily_minutes_goal, selected_goals, selected_categories, created_at
    `) as DbUserRow[];

    const userRow = inserted[0];
    const token = signAuthToken({ userId: userRow.id, email: userRow.email });

    res.status(201).json({
      token,
      user: serializeUser(userRow),
    });
  } catch (err) {
    console.error('[Auth Register Error]', err);
    res.status(500).json({ error: 'Could not create account. Please try again.' });
  }
});

/**
 * POST /api/auth/login
 */
authRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials.' });
    return;
  }

  const { email, password } = parsed.data;

  try {
    await ensureAuthSchema();
    const sql = getSql();

    const rows = (await sql`
      SELECT id, name, email, password_hash, daily_minutes_goal, selected_goals, selected_categories, created_at
      FROM users
      WHERE email = ${email}
      LIMIT 1
    `) as DbUserRow[];

    const userRow = rows[0];
    if (!userRow || !userRow.password_hash) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const valid = await bcrypt.compare(password, userRow.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signAuthToken({ userId: userRow.id, email: userRow.email });

    res.json({
      token,
      user: serializeUser(userRow),
    });
  } catch (err) {
    console.error('[Auth Login Error]', err);
    res.status(500).json({ error: 'Could not sign in right now. Please try again.' });
  }
});

/**
 * GET /api/auth/me
 */
authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await ensureAuthSchema();
    const sql = getSql();

    const rows = (await sql`
      SELECT id, name, email, daily_minutes_goal, selected_goals, selected_categories, created_at
      FROM users
      WHERE id = ${req.auth!.userId}
      LIMIT 1
    `) as DbUserRow[];

    const userRow = rows[0];
    if (!userRow) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    res.json({ user: serializeUser(userRow) });
  } catch (err) {
    console.error('[Auth Me Error]', err);
    res.status(500).json({ error: 'Failed to load account profile.' });
  }
});

/**
 * PATCH /api/auth/preferences
 */
authRouter.patch('/preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences payload.' });
    return;
  }

  try {
    await ensureAuthSchema();
    const sql = getSql();

    const currentRows = (await sql`
      SELECT id, name, email, daily_minutes_goal, selected_goals, selected_categories, created_at
      FROM users
      WHERE id = ${req.auth!.userId}
      LIMIT 1
    `) as DbUserRow[];

    const current = currentRows[0];
    if (!current) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const nextDaily = parsed.data.dailyMinutesGoal ?? current.daily_minutes_goal;
    const nextGoals = JSON.stringify(parsed.data.selectedGoals ?? current.selected_goals ?? []);
    const nextCategories = JSON.stringify(
      parsed.data.selectedCategories ?? current.selected_categories ?? [],
    );

    const updated = (await sql`
      UPDATE users
      SET
        daily_minutes_goal = ${nextDaily},
        selected_goals = ${nextGoals}::jsonb,
        selected_categories = ${nextCategories}::jsonb,
        updated_at = NOW()
      WHERE id = ${req.auth!.userId}
      RETURNING id, name, email, daily_minutes_goal, selected_goals, selected_categories, created_at
    `) as DbUserRow[];

    res.json({ user: serializeUser(updated[0]) });
  } catch (err) {
    console.error('[Auth Preferences Error]', err);
    res.status(500).json({ error: 'Failed to save preferences.' });
  }
});
