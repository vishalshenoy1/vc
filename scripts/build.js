import { mkdir, copyFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const dist = 'dist';
await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, 'src'), { recursive: true });
await copyFile('index.html', join(dist, 'index.html'));
await copyFile('src/main.js', join(dist, 'src/main.js'));
await copyFile('src/styles.css', join(dist, 'src/styles.css'));
await copyFile('src/utils.js', join(dist, 'src/utils.js'));
await mkdir(dirname(join(dist, '.nojekyll')), { recursive: true });
await copyFile('.gitkeep', join(dist, '.nojekyll')).catch(async () => {
  const { writeFile } = await import('node:fs/promises');
  await writeFile(join(dist, '.nojekyll'), '');
});
console.log('Static app copied to dist/.');
