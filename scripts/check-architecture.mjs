// Run from the repository root after installing frontend dependencies.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';

const ts = createRequire(new URL('../frontend/package.json', import.meta.url))('typescript');
const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\0').filter(file => file && existsSync(file));
const files = listed.filter(file => /\.(?:[cm]?[jt]s|tsx|jsx)$/.test(file) && !/\.d\.[cm]?ts$/.test(file));
const json = new Set(listed.filter(file => file.endsWith('.json')));
const sdk = JSON.parse(readFileSync('packages/client/package.json', 'utf8'));
const sdkEntry = join('packages/client', sdk.exports['.'].import);
const graph = new Map(files.map(file => [file, new Set()]));
const edges = [];
const errors = [];

const isTest = file => file.includes('/__tests__/') || /\.test\.[cm]?[jt]sx?$/.test(file);

function imports(source) {
  return new Set(ts.preProcessFile(source, true, true).importedFiles.map(ref => ref.fileName));
}

// Node 18 SDK modules read JSON with new URL('./file.json', import.meta.url).
function jsonUrls(file, source) {
  const refs = [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  function visit(node) {
    if (ts.isNewExpression(node) && node.expression.getText(tree) === 'URL') {
      const [path, base] = node.arguments ?? [];
      if (path && ts.isStringLiteralLike(path) && /\.json(?:[?#]|$)/.test(path.text) && base?.getText(tree) === 'import.meta.url') {
        refs.push(path.text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return refs;
}

for (const file of files) {
  const source = readFileSync(file, 'utf8');
  const emitted = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.Preserve, verbatimModuleSyntax: true,
    },
  }).outputText;
  const runtime = imports(emitted);
  // The test harness can exercise the HTTP and package boundaries in one process.
  const test = isTest(file);
  const browser = !test && /^frontend\/(?:src|protocol)\//.test(file);
  const refs = new Set([...imports(source), ...jsonUrls(file, source)]);
  for (const ref of refs) {
    if (browser && runtime.has(ref) && (isBuiltin(ref) || ref === '@vercel/blob')) {
      errors.push(`browser imports a server dependency: ${file} -> ${ref}`);
    }
    const pathname = ref.split(/[?#]/, 1)[0];
    const viteRoot = file.startsWith('frontend/') && pathname.startsWith('/');
    if (pathname !== sdk.name && !pathname.startsWith('.') && !viteRoot) continue;
    const target = pathname === sdk.name ? sdkEntry : join(viteRoot ? 'frontend' : dirname(file), pathname);
    // Prefer the runtime file when an ESM module also ships a declaration.
    const resolved = graph.has(target) || json.has(target) ? target : ts.resolveModuleName(resolve(target), resolve(file), {
      moduleResolution: ts.ModuleResolutionKind.Bundler, allowJs: true,
    }, ts.sys).resolvedModule?.resolvedFileName;
    const dependency = resolved && relative(process.cwd(), resolved);
    if (!graph.has(dependency) && !json.has(dependency)) continue; // CSS and generated package files are checked by their builds
    const asset = json.has(dependency) || /[?&](?:raw|url)(?:&|$)/.test(ref);
    const kind = asset ? 'data' : runtime.has(ref) ? 'runtime' : 'type';
    edges.push([file, kind, dependency]);
    if (kind === 'runtime') graph.get(file).add(dependency);

    if (test) continue;
    if (browser && (isTest(dependency) || !/^frontend\/(?:src|protocol)\//.test(dependency))) {
      errors.push(`browser imports a module outside production src or protocol: ${file} -> ${dependency}`);
    }
    if (file.startsWith('frontend/protocol/') && dependency.startsWith('frontend/src/')) {
      errors.push(`shared protocol imports the application: ${file} -> ${dependency}`);
    }
    if (file.startsWith('frontend/src/lib/') && /^frontend\/src\/(?:hooks|components|pages)\//.test(dependency)) {
      errors.push(`library imports a UI module: ${file} -> ${dependency}`);
    }
  }
}

const done = new Set();
const path = new Set();
function visit(file) {
  if (path.has(file)) {
    const stack = [...path];
    errors.push(`runtime cycle: ${stack.slice(stack.indexOf(file)).concat(file).join(' -> ')}`);
    return;
  }
  if (done.has(file)) return;
  path.add(file);
  for (const dependency of graph.get(file)) visit(dependency);
  path.delete(file);
  done.add(file);
}
for (const file of files) visit(file);

// An empty or partial scan must not pass simply because it saw no violations.
for (const entry of ['frontend/src/main.tsx', 'frontend/api/agent.ts', 'wrapper/accountability.mjs', 'packages/client/index.mjs']) {
  if (!graph.has(entry)) errors.push(`missing architecture entry: ${entry}`);
}
if (!graph.get('frontend/src/main.tsx')?.has('frontend/src/App.tsx')) errors.push('missing application entry edge');

if (process.argv.includes('--edges')) {
  for (const edge of edges) console.log(edge.join('\t'));
}
const counts = ['runtime', 'type', 'data'].map(kind => `${edges.filter(edge => edge[1] === kind).length} ${kind} edges`);
console.log(`${files.length} JS/TS modules, ${counts.join(', ')}`);
for (const error of errors) console.error(error);
if (errors.length) process.exitCode = 1;
