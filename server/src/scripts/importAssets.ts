import { runFullAssetImport } from '../illustrations/assetImporter.js';

async function main() {
  console.log('=== Book2Play Unified Multi-Source Illustration Importer ===');
  const { catalogue, stats } = await runFullAssetImport();

  console.log('');
  console.log('Ingestion Complete:');
  console.log(`  Levni Folio imported:       ${stats.levniImported} (excluded ${stats.levniExcludedPixel} pixel-* props, rejected ${stats.levniRejected})`);
  console.log(`  Open Peeps imported:        ${stats.openPeepsImported}`);
  console.log(`  Kitbitz imported:           ${stats.kitbitzImported} (rejected ${stats.kitbitzRejected})`);
  console.log(`  CocoMaterial imported:      ${stats.cocomaterialImported}`);
  console.log(`  Modular Characters:         ${stats.modularCharactersImported}`);
  console.log(`  TOTAL APPROVED ASSETS:      ${stats.totalApproved}`);
  console.log('');
  console.log('By Source:', catalogue.totals.bySource);
  console.log('By Category:', catalogue.totals.byCategory);
}

main().catch((err) => {
  console.error('Asset import failed:', err);
  process.exit(1);
});
