import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const here = import.meta.dirname;
const LIMIT = 50 * 1024;
const run = (cmd, args) => execFileSync(cmd, args, { cwd: here, stdio: ['ignore', 'pipe', 'inherit'] }).toString();
const version = (cmd) => run(cmd, ['--version']).trim().split('\n')[0];
const installedVersion = (cmd) => { try { return version(cmd).split(' ')[1]; } catch { return undefined; } };

const wasmBindgenVersions = {
  'lab/Cargo.lock': readFileSync(join(here, 'Cargo.lock'), 'utf8').match(/name = "wasm-bindgen"\r?\nversion = "([^"]+)"/)?.[1],
  'mise.toml': readFileSync(join(here, '..', 'mise.toml'), 'utf8').match(/"github:wasm-bindgen\/wasm-bindgen" = "([^"]+)"/)?.[1],
  'the installed CLI': installedVersion('wasm-bindgen'),
};
if (new Set(Object.values(wasmBindgenVersions)).size !== 1 || Object.values(wasmBindgenVersions).includes(undefined)) {
  const found = Object.entries(wasmBindgenVersions).map(([where, v]) => `${where}: ${v ?? 'not found'}`).join(', ');
  throw new Error(`wasm-bindgen refuses a module built by another version, so the crate in lab/Cargo.lock, the CLI pinned in mise.toml and the installed CLI must match (${found})`);
}

const privatePaths = [[homedir(), '/home'], [join(here, '..'), '/repo']];
const remap = privatePaths.map(([from, to]) => `--remap-path-prefix=${from}=${to}`).join(' ');
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'map-lab-wasm'], { cwd: here, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, RUSTFLAGS: `${process.env.RUSTFLAGS ?? ''} ${remap}`.trim() } });
const built = readFileSync(join(here, 'target', 'wasm32-unknown-unknown', 'release', 'map_lab_wasm.wasm'));
if (!built.includes(Buffer.from('\x0ftarget_features', 'latin1'))) throw new Error('the built .wasm has no target_features section, so wasm-bindgen would write larger glue: keep strip = "debuginfo" in lab/Cargo.toml, not true');
const out = join(here, 'target', 'web');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
run('wasm-bindgen', ['--target', 'web', '--out-dir', out, join(here, 'target', 'wasm32-unknown-unknown', 'release', 'map_lab_wasm.wasm')]);
const gluePath = join(out, 'map_lab_wasm.js');
const documented = readFileSync(gluePath, 'utf8');
const glue = documented.replace(/^[ \t]*\/\*[\s\S]*?\*\/\n/gm, '');
if (glue.includes('/*') || glue.includes('*/')) throw new Error('the glue has a comment this build does not know how to remove');
writeFileSync(gluePath, glue);
const wasmPath = join(out, 'map_lab_wasm_bg.wasm');
run('wasm-opt', ['-Oz', '--strip-debug', '--strip-producers', '--enable-bulk-memory', '--enable-nontrapping-float-to-int', '--enable-sign-ext', '--enable-mutable-globals', '--enable-reference-types', '--enable-multivalue', wasmPath, '-o', wasmPath]);

for (const [from] of privatePaths) {
  for (const p of [wasmPath, gluePath]) if (readFileSync(p).includes(from)) throw new Error(`${p} names ${from}: the published module must name no folder of the machine that built it`);
}

const files = { wasm: wasmPath, glue: gluePath };
const sizes = {};
let total = 0;
for (const [k, p] of Object.entries(files)) {
  const b = readFileSync(p);
  sizes[k] = { bytes: b.byteLength, gzipped: gzipSync(b).byteLength };
  total += sizes[k].gzipped;
}
console.log(`wasm ${sizes.wasm.bytes} B (${sizes.wasm.gzipped} gz) + glue ${sizes.glue.bytes} B (${sizes.glue.gzipped} gz) = ${total} B gzipped of ${LIMIT}; headroom ${LIMIT - total} B`);
console.log('(the page module adds to this; build.mjs prints it, and the site checks everything the page loads against its own budget)');
writeFileSync(
  join(here, 'sizes.json'),
  JSON.stringify(
    {
      measuredWith: { rustc: version('rustc'), wasmBindgen: version('wasm-bindgen'), wasmOpt: version('wasm-opt'), node: process.version, gzip: 'node:zlib gzipSync, default level' },
      limitBytes: LIMIT,
      counted: 'the .wasm and its wasm-bindgen glue with its doc comments removed, each gzipped, summed; the page module adds to it',
      glueDocComments: { bytes: documented.length - glue.length, gzipped: gzipSync(documented).byteLength - gzipSync(glue).byteLength },
      ...sizes,
      totalGzipped: total,
      headroom: LIMIT - total,
    },
    null,
    2,
  ) + '\n',
);
if (total > LIMIT) {
  console.error(`over the limit by ${total - LIMIT} B`);
  process.exit(1);
}
