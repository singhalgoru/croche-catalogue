import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sharedRoots = [
  'src/components/CartDrawer.tsx',
  'src/components/ProductModal.tsx',
  'src/components/Header.tsx',
  'src/hooks/useCart.ts',
];
const sharedFiles = new Set([
  '.github/workflows/deploy.yml', 'scripts/checkout-browser-fingerprint.mjs',
  'package.json', 'package-lock.json', 'playwright.config.ts', 'vite.config.ts',
  'index.html', 'e2e/mockSupabase.ts', 'src/App.tsx', 'src/main.tsx',
  'src/components/admin/PaymentGateways.tsx', 'src/components/admin/PaymentSettings.tsx',
]);
const options = { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowJs: true, resolveJsonModule: true, jsx: ts.JsxEmit.ReactJSX };

export function collectCheckoutInputs(provider, files) {
  if (!['cashfree', 'easebuzz'].includes(provider)) throw new Error('Unsupported checkout provider.');
  const tracked = new Set(files);
  const selected = new Set();
  const other = provider === 'cashfree' ? 'EasebuzzCheckout.tsx' : 'CashfreeCheckout.tsx';
  const visit = file => {
    if (selected.has(file)) return;
    if (!tracked.has(file)) throw new Error(`Missing tracked checkout dependency: ${file}`);
    selected.add(file);
    if (['src/App.tsx', 'src/components/admin/PaymentGateways.tsx',
      'src/components/admin/PaymentSettings.tsx'].includes(file)) return;
    if (!/\.[cm]?[jt]sx?$/.test(file)) return;
    const absolute = resolve(root, file);
    const text = readFileSync(absolute, 'utf8');
    for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) {
      if (!fileName.startsWith('.')) continue;
      const target = ts.resolveModuleName(fileName, absolute, options, ts.sys).resolvedModule?.resolvedFileName
        ?? resolve(dirname(absolute), fileName);
      const path = relative(root, target).split(sep).join('/');
      if (path.startsWith('../') || path.startsWith('node_modules/') || path.endsWith(`/${other}`)) continue;
      if (tracked.has(path)) visit(path);
      else if (!path.endsWith('.css')) throw new Error(`Unresolved checkout dependency: ${file} -> ${fileName}`);
    }
  };
  for (const file of [...sharedRoots, 'src/main.tsx']) visit(file);
  for (const file of files) {
    if (file.toLowerCase().startsWith(`supabase/functions/${provider}-`) && file.endsWith('.ts')) visit(file);
  }
  for (const file of files) {
    const lower = file.toLowerCase();
    if (sharedFiles.has(file) || /^tsconfig.*\.json$/.test(file) || /^src\/.*\.css$/.test(file) || file.startsWith('public/images/payments/')
      || /^supabase\/migrations\/.*(checkout|gateway)\.sql$/.test(lower)
      || /^supabase\/functions\/_shared\/.*(checkout|gateway).*\.ts$/.test(lower)
      || lower.startsWith(`supabase/functions/${provider}-`)
      || lower.startsWith(`supabase/functions/_shared/${provider}`)
      || (/^supabase\/migrations\/.*\.sql$/.test(lower) && lower.includes(provider))
      || (lower.startsWith('supabase/tests/') && lower.includes(provider))
      || lower.startsWith(`src/components/${provider}`)
      || lower.startsWith(`src/components/admin/${provider}`)
      || lower.startsWith(`src/services/${provider}`)
      || lower === `e2e/${provider}-live-checkout.spec.ts`) visit(file);
  }
  for (const file of sharedFiles) {
    if (!tracked.has(file)) throw new Error(`Missing tracked checkout input: ${file}`);
  }
  if (!selected.has(`e2e/${provider}-live-checkout.spec.ts`)) throw new Error(`Missing ${provider} browser test.`);
  return [...selected].sort();
}

export function fingerprintCheckoutInputs(files, read = file => readFileSync(resolve(root, file))) {
  const hash = createHash('sha256');
  for (const file of files) {
    const contents = read(file);
    hash.update(`${file}\0${contents.length}\0`);
    hash.update(contents);
  }
  return hash.digest('hex');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root }).toString('utf8').split('\0').filter(Boolean);
  for (const provider of ['cashfree', 'easebuzz']) {
    console.log(`${provider}=${fingerprintCheckoutInputs(collectCheckoutInputs(provider, files))}`);
  }
}
