import { execFileSync } from 'node:child_process';
const here = import.meta.dirname;
const step = (name, cmd, args) => {
  console.log(`\n== ${name}`);
  execFileSync(cmd, args, { cwd: here, stdio: 'inherit' });
};
console.log('\n== golden hashes change only with a reason');
for (const c of execFileSync('git', ['log', '--format=%H', '--', 'golden-hashes.txt'], { cwd: here }).toString().split('\n').filter(Boolean)) {
  const message = execFileSync('git', ['log', '-1', '--format=%B', c], { cwd: here }).toString();
  if (!/golden/i.test(message)) throw new Error(`commit ${c} changes lab/golden-hashes.txt, so published maps or levels, and its message gives no reason: say what changed in the golden hashes and why`);
}
step('cargo test', 'cargo', ['test', '--release', '--workspace']);
step('WebAssembly size', 'node', ['measure-size.mjs']);
step('WebAssembly matches native', 'node', ['check-wasm.mjs', '20', '--data']);
step('measurement data regenerates', 'node', ['measure.mjs', '--check']);
console.log('\nall checks passed');
