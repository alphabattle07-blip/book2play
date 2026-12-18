import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export interface UsageEntry {
  timestamp: string;
  kind: 'text_llm' | 'image_generation';
  provider: string;
  model: string;
  success: boolean;
  inputTokens?: number;
  outputTokens?: number;
  imagesGenerated?: number;
  estimatedCostUsd: number;
  cacheHit?: boolean;
  error?: string;
  context?: string;
}

export interface UsageLedger {
  totals: {
    textCalls: number;
    textEstimatedCostUsd: number;
    imageCalls: number;
    imageFailures: number;
    imageCacheHits: number;
    imageEstimatedCostUsd: number;
  };
  entries: UsageEntry[];
}

function getLedgerPath(): string {
  return path.join(env.outputDir, 'usage_ledger.json');
}

async function readLedger(): Promise<UsageLedger> {
  try {
    const raw = await fs.readFile(getLedgerPath(), 'utf-8');
    return JSON.parse(raw) as UsageLedger;
  } catch {
    return {
      totals: {
        textCalls: 0,
        textEstimatedCostUsd: 0,
        imageCalls: 0,
        imageFailures: 0,
        imageCacheHits: 0,
        imageEstimatedCostUsd: 0,
      },
      entries: [],
    };
  }
}

export async function recordUsage(entry: Omit<UsageEntry, 'timestamp'>): Promise<void> {
  const ledger = await readLedger();
  const fullEntry: UsageEntry = {
    timestamp: new Date().toISOString(),
    ...entry,
  };

  if (entry.kind === 'text_llm') {
    ledger.totals.textCalls += 1;
    ledger.totals.textEstimatedCostUsd = Number(
      (ledger.totals.textEstimatedCostUsd + entry.estimatedCostUsd).toFixed(6),
    );
  } else {
    if (entry.cacheHit) {
      ledger.totals.imageCacheHits += 1;
    } else {
      ledger.totals.imageCalls += 1;
      if (!entry.success) ledger.totals.imageFailures += 1;
      ledger.totals.imageEstimatedCostUsd = Number(
        (ledger.totals.imageEstimatedCostUsd + entry.estimatedCostUsd).toFixed(6),
      );
    }
  }

  ledger.entries.push(fullEntry);
  if (ledger.entries.length > 500) {
    ledger.entries = ledger.entries.slice(-500);
  }

  await fs.mkdir(env.outputDir, { recursive: true });
  await fs.writeFile(getLedgerPath(), JSON.stringify(ledger, null, 2), 'utf-8');
}

export async function getUsageSummary(): Promise<UsageLedger['totals']> {
  const ledger = await readLedger();
  return ledger.totals;
}
