import {spawnSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';

const cases = JSON.parse(await readFile('reference/fixtures/visual-cases.json', 'utf8'));
const limit = 0.02;
const magick = process.env.MAGICK_PATH || 'magick';
const results = cases.map(({name, w, h}) => {
  const shot = 'screenshots/' + name + '.png';
  const base = 'reference/' + shot;
  for (const file of [base, shot]) {
    const size = spawnSync(magick, ['identify', '-format', '%wx%h', file], {encoding: 'utf8'});
    if (size.status !== 0 || size.stdout !== w + 'x' + h) {
      throw new Error('Unexpected image dimensions for ' + file, {cause: size.error || size.stderr});
    }
  }
  const comparison = spawnSync(magick, ['compare', '-metric', 'RMSE', base, shot, 'null:'], {encoding: 'utf8'});
  const rmse = Number(comparison.stderr?.match(/\(([^)]+)\)/)?.[1]);
  if (![0, 1].includes(comparison.status) || !Number.isFinite(rmse)) {
    throw new Error('Image comparison failed for ' + name, {cause: comparison.error || comparison.stderr});
  }
  return {name, width: w, height: h, rmse};
});
await writeFile('benchmarks/visual-parity.json', JSON.stringify({limit, results}, null, 2) + '\n');
for (const item of results) console.log(item.name, item.rmse);
if (results.some(item => item.rmse > limit)) throw new Error('Visual RMSE threshold exceeded.');
