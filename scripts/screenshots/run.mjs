// npm run screenshots [-- name ...] [--no-build] [--keep]
//
// Retakes the README screenshots in a separate Obsidian and writes them to media/. See docs/SCREENSHOTS.md.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { launch, PORT, quit } from './obsidian.mjs';
import { installHelpers, SHOTS } from './shots.mjs';
import { prepareVault, REPO } from './vault.mjs';

const args = process.argv.slice(2);
const names = args.filter(arg => !arg.startsWith('--'));
// "2-right-pane" is also "right-pane".
const named = (shot, name) => shot.name === name || shot.name.replace(/^\d+-/, '') === name;
const unknown = names.filter(name => !SHOTS.some(shot => named(shot, name)));
if (unknown.length) {
  console.error(`Unknown shots: ${unknown.join(', ')}. Shots: ${SHOTS.map(shot => shot.name).join(', ')}.`);
  process.exit(1);
}
const chosen = names.length ? SHOTS.filter(shot => names.some(name => named(shot, name))) : SHOTS;

if (!args.includes('--no-build')) {
  const build = spawnSync('npm run build', { cwd: REPO, stdio: 'inherit', shell: true });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

// The store reads the working tree's catalogue rather than the published one, so a shot needs no connection and has
// the extensions of the commit it is made for.
const index = readFileSync(join(REPO, 'extensions', 'index.json'));
const server = createServer((request, response) => {
  response.writeHead(request.url === '/index.json' ? 200 : 404, { 'Content-Type': 'application/json' });
  response.end(request.url === '/index.json' ? index : undefined);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

const media = join(REPO, 'media');
mkdirSync(media, { recursive: true });
const vault = prepareVault(`http://127.0.0.1:${server.address().port}/`);
console.log(`Demo vault: ${vault}`);

const { page, child } = await launch(vault);
let failed = true;
try {
  await installHelpers(page);
  for (const shot of chosen) {
    process.stdout.write(`${shot.name}… `);
    writeFileSync(join(media, `${shot.name}.png`), await shot.run(page));
    console.log('saved');
  }
  failed = false;
} finally {
  server.close();
  if (failed && args.includes('--keep')) {
    console.error(`The instance is left open (--keep); its DevTools are on port ${PORT}.`);
    page.close();
  } else {
    await quit(page, child);
  }
}
