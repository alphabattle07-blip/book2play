import { Router } from 'express';
import { loadCatalogue } from '../illustrations/assetCatalogue.js';
import { resolveVisualRequest } from '../illustrations/assetResolver.js';
import { searchUnifiedCatalogue } from '../illustrations/assetSearch.js';
import { MODULAR_CHARACTER_PROFILES } from '../illustrations/characterProfiles.js';
import { LICENCE_REGISTRY } from '../illustrations/licenceRegistry.js';
import { NormalizedCategory } from '../illustrations/types.js';
import { getUsageSummary } from '../illustrations/usageTracker.js';

export const illustrationRouter = Router();

illustrationRouter.get('/catalogue/stats', async (_req, res) => {
  const catalogue = await loadCatalogue();
  return res.json({
    version: catalogue.version,
    generatedAt: catalogue.generatedAt,
    totals: catalogue.totals,
    licences: LICENCE_REGISTRY,
    modularCharacters: MODULAR_CHARACTER_PROFILES.map((c) => ({
      characterId: c.characterId,
      assetId: c.assetId,
      name: c.name,
      role: c.role,
      poses: c.availablePoses,
      expressions: c.availableExpressions,
    })),
  });
});

illustrationRouter.get('/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const category =
    typeof req.query.category === 'string' ? (req.query.category as NormalizedCategory) : undefined;
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 10;

  if (!q.trim()) {
    return res.status(400).json({ error: 'Query parameter "q" is required.' });
  }

  const matches = await searchUnifiedCatalogue({ query: q, category, limit });
  return res.json({
    query: q,
    count: matches.length,
    matches: matches.map((m) => ({
      id: m.asset.id,
      name: m.asset.name,
      source: m.asset.source,
      category: m.asset.category,
      description: m.asset.description,
      license: m.asset.license,
      attribution: m.asset.attribution,
      score: m.score,
      matchedTerms: m.matchedTerms,
    })),
  });
});

illustrationRouter.post('/resolve', async (req, res) => {
  const { description, category, role, characterName, pose, expression } = req.body || {};
  if (!description) {
    return res.status(400).json({ error: 'Field "description" is required.' });
  }
  const outcome = await resolveVisualRequest({
    description,
    category,
    role,
    characterName,
    pose,
    expression,
  });
  return res.json(outcome);
});

illustrationRouter.get('/usage', async (_req, res) => {
  const totals = await getUsageSummary();
  return res.json({ usage: totals });
});
