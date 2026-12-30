import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const targetPath = join(process.cwd(), 'dist', 't', '[token].html');
const privacyMeta =
  '<meta name="referrer" content="no-referrer"/><meta name="robots" content="noindex, nofollow"/>';

if (!existsSync(targetPath)) {
  throw new Error(`Expected exported shared-trip HTML at ${targetPath}`);
}

let html = readFileSync(targetPath, 'utf8');
const hasReferrer = /<meta[^>]*name="referrer"[^>]*content="no-referrer"/i.test(html);
const hasRobots = /<meta[^>]*name="robots"[^>]*content="noindex,\s*nofollow"/i.test(html);

if (!hasReferrer || !hasRobots) {
  const headIndex = html.indexOf('<head>');
  if (headIndex === -1) {
    throw new Error(`Could not locate <head> in ${targetPath}`);
  }
  const insertAt = headIndex + '<head>'.length;
  const tagsToInsert = [
    hasReferrer ? '' : '<meta name="referrer" content="no-referrer"/>',
    hasRobots ? '' : '<meta name="robots" content="noindex, nofollow"/>',
  ].join('');
  html = `${html.slice(0, insertAt)}${tagsToInsert}${html.slice(insertAt)}`;
  writeFileSync(targetPath, html, 'utf8');
}

const verified = readFileSync(targetPath, 'utf8');
if (
  !/<meta[^>]*name="referrer"[^>]*content="no-referrer"/i.test(verified) ||
  !/<meta[^>]*name="robots"[^>]*content="noindex,\s*nofollow"/i.test(verified)
) {
  throw new Error(`Failed to inject ${privacyMeta} into ${targetPath}`);
}

console.log(`Verified static privacy meta tags in ${targetPath}`);
