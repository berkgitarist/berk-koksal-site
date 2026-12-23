import { readdir, readFile, access } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Select only single-article pages. Archive pages and all other site areas are excluded. */
export async function collectReflectionHtml(outDir) {
  const result = [];
  for (const [prefix, language] of [['writings', 'en'], ['tr/writings', 'tr']]) {
    const base = join(outDir, ...prefix.split('/'));
    async function visit(directory) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await visit(path);
        else if (entry.isFile() && entry.name === 'index.html' && directory !== base) {
          const content = await readFile(path, 'utf8');
          // Future non-article archive pages are excluded; the marker is added to article templates only.
          if (!/<div\b[^>]*\bdata-pagefind-body(?:\s|=|>)/i.test(content)) continue;
          if (!/\bdata-pagefind-filter\s*=/.test(content)) throw new Error(`Missing Pagefind filters: ${path}`);
          const lang = /<html\b[^>]*\blang=["']([^"']+)["']/i.exec(content)?.[1];
          if (lang !== language) throw new Error(`Wrong article language: ${path}`);
          const url = '/' + relative(outDir, directory).split(sep).join('/') + '/';
          result.push({ url, content, language });
        }
      }
    }
    await visit(base);
  }
  return result.sort((a, b) => a.url.localeCompare(b.url));
}

/** Dependency injection is used by the integration tests; production passes the real Pagefind API. */
export async function writeReflectionIndex(outDir, pagefind, logger = console) {
  const pages = await collectReflectionHtml(outDir);
  const counts = { en: 0, tr: 0 };
  for (const page of pages) counts[page.language]++;
  if (!counts.en || !counts.tr) throw new Error('Pagefind requires published article pages in both languages. Check the templates.');
  let index;
  try {
    const created = await pagefind.createIndex();
    if (created.errors?.length || !created.index) throw new Error(`Pagefind init failed: ${created.errors?.join('; ') ?? 'no index'}`);
    index = created.index;
    for (const page of pages) {
      const added = await index.addHTMLFile({ url: page.url, content: page.content });
      if (added.errors?.length || !added.file) throw new Error(`Pagefind: ${page.url}: ${added.errors?.join('; ') || 'no indexed file'}`);
    }
    const written = await index.writeFiles({ outputPath: join(outDir, 'pagefind') });
    if (written.errors?.length) throw new Error(`Pagefind write failed: ${written.errors.join('; ')}`);
    await access(join(outDir, 'pagefind', 'pagefind.js'));
    await access(join(outDir, 'pagefind', 'pagefind-entry.json'));
    logger.info(`Reflection search index: ${counts.en} EN + ${counts.tr} TR = ${pages.length} article pages.`);
    return counts;
  } finally {
    try { if (index) await index.deleteIndex(); }
    finally { await pagefind.close(); }
  }
}

/** @returns {import('astro').AstroIntegration} */
export default function reflectionPagefind() {
  return {
    name: 'reflection-pagefind',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const pagefind = await import('pagefind');
        await writeReflectionIndex(fileURLToPath(dir), pagefind, logger);
      },
    },
  };
}
