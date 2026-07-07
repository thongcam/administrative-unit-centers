import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const ZIP_CACHE_DIR = path.join(ROOT, 'data');

const REPO = 'thanglequoc/vietnamese-provinces-database';
const API_URL = `https://api.github.com/repos/${REPO}/contents/json`;

async function findZipUrl() {
  const res = await fetch(API_URL, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'administrative-unit-centers' },
  });
  if (!res.ok) {
    throw new Error(`GitHub API request failed: ${res.status} ${res.statusText}`);
  }
  const entries = await res.json();
  const zipEntry = entries
    .filter((e) => e.type === 'file' && /^vn_provinces_wards_geojson_.*\.zip$/.test(e.name))
    .sort((a, b) => (a.name < b.name ? 1 : -1))[0];
  if (!zipEntry) {
    throw new Error('Could not find vn_provinces_wards_geojson_*.zip in repo json/ directory');
  }
  return { name: zipEntry.name, url: zipEntry.download_url };
}

async function downloadZip(url, destPath) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Download failed: ${res.status} ${res.statusText}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buffer);
}

async function main() {
  fs.mkdirSync(ZIP_CACHE_DIR, { recursive: true });

  console.log('Resolving latest GeoJSON archive from GitHub...');
  const { name, url } = await findZipUrl();
  const zipPath = path.join(ZIP_CACHE_DIR, name);

  if (fs.existsSync(zipPath)) {
    console.log(`Archive already downloaded: ${name}`);
  } else {
    console.log(`Downloading ${name} ...`);
    await downloadZip(url, zipPath);
    console.log('Download complete.');
  }

  if (fs.existsSync(RAW_DIR) && fs.readdirSync(RAW_DIR).length > 0) {
    console.log('data/raw already populated, skipping extraction.');
    return;
  }

  console.log('Extracting archive to data/raw ...');
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const zip = new AdmZip(zipPath);
  zip.extractAllTo(RAW_DIR, true);
  console.log('Extraction complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
