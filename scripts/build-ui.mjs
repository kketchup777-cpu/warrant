/**
 * Bundles Warrant's two Custom UI resources with @forge/bridge inlined (Forge Custom UI cannot
 * resolve bare module specifiers at runtime). The map page also bundles the pure linter from
 * src/core so the import panel lints as you type, with no network call.
 *
 *   build/map    jira:projectPage  (src/ui/map.js)
 *   build/panel  jira:issuePanel   (src/ui/panel.js)
 *
 * With --demo it also writes demo/ for offline review: the same entry points with `@forge/bridge`
 * aliased to review/demo-bridge.js, plus the review console. demo/ is never a manifest resource, and
 * the deployed bundles are checked to contain no shim and no external URL.
 */
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const ui = join(repoRoot, 'src', 'ui');
const review = join(repoRoot, 'review');
const demo = process.argv.includes('--demo');

const ENTRIES = [
  { name: 'map', entry: 'map.js', title: 'Warrant safety case', heading: 'Warrant: live GSN safety case for this project', loading: 'Reading the evidence from Jira…',
    description: 'A GSN safety case evaluated live against Jira evidence: verdict, weakest-link path, defeaters and a gsn2x linter.' },
  { name: 'panel', entry: 'panel.js', title: 'Warrant', heading: 'Warrant: this issue in the safety case', loading: 'Checking this issue against the safety case…',
    description: 'The role of this Jira issue in a GSN safety case: the claims it supports or undermines, review baseline and ASIL D independence.' },
];

const demoAlias = {
  name: 'warrant-demo-bridge',
  setup(b) {
    b.onResolve({ filter: /^@forge\/bridge$/ }, () => ({ path: join(review, 'demo-bridge.js') }));
  },
};

function html({ title, heading, loading, description }, script) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <link rel="stylesheet" href="warrant.css" />
  </head>
  <body>
    <div id="root"><h1 class="sr-only">${heading}</h1><p class="loading" role="status">${loading}</p></div>
    <script type="module" src="${script}"></script>
  </body>
</html>
`;
}

async function bundle(entry, outfile, { shim }) {
  await build({
    entryPoints: [join(ui, entry)],
    outfile,
    bundle: true,
    format: 'esm',
    target: ['es2020'],
    platform: 'browser',
    minify: false,
    sourcemap: false,
    legalComments: 'none',
    logLevel: 'warning',
    plugins: shim ? [demoAlias] : [],
  });
}

/** The deployed bundle must not contain the review shim or reach any other origin. */
function assertDeployable(file) {
  const code = readFileSync(file, 'utf8');
  if (code.includes('/__resolver/')) throw new Error(`${file} contains the demo shim`);
  const urls = code.match(/https?:\/\/[^\s'"`)]+/g) || [];
  const external = urls.filter((u) => !u.includes('${') && !/^https?:\/\/(www\.w3\.org|developer\.atlassian\.com|go\.atlassian\.com|iframe-resizer\.com)\//.test(u));
  if (external.length) throw new Error(`${file} references external URLs: ${[...new Set(external)].slice(0, 5).join(', ')}`);
}

async function main() {
  for (const e of ENTRIES) {
    const out = join(repoRoot, 'build', e.name);
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    await bundle(e.entry, join(out, 'app.js'), { shim: false });
    assertDeployable(join(out, 'app.js'));
    cpSync(join(ui, 'warrant.css'), join(out, 'warrant.css'));
    cpSync(join(ui, 'icon.svg'), join(out, 'icon.svg'));
    writeFileSync(join(out, 'index.html'), html(e, 'app.js'));
    console.log(`build/${e.name}/app.js  ${(readFileSync(join(out, 'app.js')).length / 1024).toFixed(1)} KB (bridge bundled)`);
  }
  if (!demo) return;
  const out = join(repoRoot, 'demo');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const e of ENTRIES) {
    await bundle(e.entry, join(out, `${e.name}.js`), { shim: true });
    if (!readFileSync(join(out, `${e.name}.js`), 'utf8').includes('/__resolver/')) throw new Error(`demo/${e.name}.js did not resolve @forge/bridge to the demo shim`);
    writeFileSync(join(out, `${e.name}.html`), html({ ...e, title: `${e.title} (offline review)` }, `${e.name}.js`));
  }
  cpSync(join(ui, 'warrant.css'), join(out, 'warrant.css'));
  cpSync(join(ui, 'icon.svg'), join(out, 'icon.svg'));
  cpSync(join(review, 'index.html'), join(out, 'index.html'));
  cpSync(join(review, 'console.js'), join(out, 'console.js'));
  cpSync(join(review, 'console.css'), join(out, 'console.css'));
  console.log('demo/  map.html, panel.html, index.html (bridge → demo shim)');
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
