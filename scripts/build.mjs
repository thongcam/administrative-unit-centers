import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import polylabel from '@mapbox/polylabel';
import area from '@turf/area';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import mapshaper from 'mapshaper';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GEOJSON_ROOT = path.join(ROOT, 'data', 'raw', 'geojson');
const WEB_DATA_DIR = path.join(ROOT, 'web', 'data');
const WARDS_OUT_DIR = path.join(WEB_DATA_DIR, 'wards');
const WEB_DOWNLOADS_DIR = path.join(ROOT, 'web', 'downloads');
const EXPORT_JSON_PATH = path.join(ROOT, 'visual-centers.json');
const EXPORT_CSV_PATH = path.join(ROOT, 'visual-centers.csv');

// Wide enough to cover mainland Vietnam plus the Hoàng Sa (Paracel) and
// Trường Sa (Spratly) island wards, which extend further east.
const VN_BBOX = { minLng: 100, maxLng: 118, minLat: 6, maxLat: 24 };

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

// Returns the polygon (array of linear rings) with the largest area from a MultiPolygon geometry.
function largestPolygonOf(geometry) {
  const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
  let best = null;
  let bestArea = -Infinity;
  for (const coords of polygons) {
    const feature = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: coords } };
    const a = area(feature);
    if (a > bestArea) {
      bestArea = a;
      best = coords;
    }
  }
  return best;
}

function computeVisualCenter(geometry) {
  const largest = largestPolygonOf(geometry);
  const [lng, lat] = polylabel(largest, 0.0001);
  return [lng, lat];
}

function bboxOfGeometry(geometry) {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  const walk = (coords) => {
    if (typeof coords[0] === 'number') {
      const [lng, lat] = coords;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      return;
    }
    coords.forEach(walk);
  };
  walk(geometry.coordinates);
  return { minLng, minLat, maxLng, maxLat };
}

function isValidVietnamCoord([lng, lat]) {
  return (
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= VN_BBOX.minLng &&
    lng <= VN_BBOX.maxLng &&
    lat >= VN_BBOX.minLat &&
    lat <= VN_BBOX.maxLat
  );
}

function csvField(value) {
  const str = value == null ? '' : String(value);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

const CSV_COLUMNS = [
  'province_code',
  'province_name',
  'province_full_name',
  'ward_code',
  'ward_name',
  'ward_name_en',
  'ward_full_name',
  'area_km2',
  'visual_center_lng',
  'visual_center_lat',
];

function buildCsv(provincesExport) {
  const rows = [CSV_COLUMNS.join(',')];
  for (const province of provincesExport) {
    for (const ward of province.wards) {
      const [lng, lat] = ward.visualCenter;
      rows.push(
        [
          province.code,
          province.name,
          province.fullName,
          ward.code,
          ward.name,
          ward.nameEn,
          ward.fullName,
          ward.areaKm2,
          lng,
          lat,
        ]
          .map(csvField)
          .join(',')
      );
    }
  }
  // Leading BOM so Excel opens the UTF-8 Vietnamese text correctly.
  return '﻿' + rows.join('\r\n') + '\r\n';
}

async function simplifyFeatureCollection(featureCollection, percentage) {
  const input = { 'in.geojson': JSON.stringify(featureCollection) };
  const output = await mapshaper.applyCommands(
    `-i in.geojson -simplify ${percentage}% keep-shapes -clean -o out.geojson`,
    input
  );
  return JSON.parse(output['out.geojson'].toString('utf8'));
}

// Builds a province's exterior outline by dissolving its full-resolution ward
// polygons, rather than trusting the upstream province-level file: that file
// is missing the Hoàng Sa and Trường Sa "đặc khu" (special zone) island wards
// entirely, which would otherwise silently drop Vietnam's claimed Paracel and
// Spratly territory from the always-visible province layer. Dissolving from
// ward geometry keeps exclaves (as separate MultiPolygon parts) while merging
// away shared internal ward borders.
async function dissolveWardsToProvinceOutline(wardBoundaryFeatures, provinceCode) {
  const fc = {
    type: 'FeatureCollection',
    features: wardBoundaryFeatures.map((f) => ({
      type: 'Feature',
      properties: { provinceCode },
      geometry: f.geometry,
    })),
  };
  const input = { 'in.geojson': JSON.stringify(fc) };
  const output = await mapshaper.applyCommands('-i in.geojson -dissolve provinceCode -o out.geojson', input);
  const result = JSON.parse(output['out.geojson'].toString('utf8'));
  return result.features[0].geometry;
}

async function main() {
  fs.mkdirSync(WEB_DATA_DIR, { recursive: true });
  fs.mkdirSync(WARDS_OUT_DIR, { recursive: true });

  const provinceDirs = fs
    .readdirSync(GEOJSON_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const provincesExport = [];
  const centerFeatures = [];
  const provinceOutlineFeatures = [];
  let inPolygonFailures = 0;
  let outlineCoverageFailures = 0;
  let totalWards = 0;

  for (const dirName of provinceDirs) {
    const match = dirName.match(/^(\d+)_(.+)$/);
    if (!match) {
      console.warn(`Skipping unexpected province folder: ${dirName}`);
      continue;
    }
    const [, provinceCode, provinceSlug] = match;
    const provinceDir = path.join(GEOJSON_ROOT, dirName);
    const provinceGeojsonPath = path.join(provinceDir, `${dirName}.geojson`);
    const provinceFc = readJson(provinceGeojsonPath);
    const provinceFeature = provinceFc.features[0];
    const provinceProps = provinceFeature.properties;

    const wardsDir = path.join(provinceDir, 'wards');
    const wardFiles = fs.existsSync(wardsDir)
      ? fs.readdirSync(wardsDir).filter((f) => f.endsWith('.geojson')).sort()
      : [];

    const wardsExport = [];
    const wardBoundaryFeatures = [];

    for (const wardFile of wardFiles) {
      const wardFc = readJson(path.join(wardsDir, wardFile));
      const wardFeature = wardFc.features[0];
      const props = wardFeature.properties;
      const geometry = wardFeature.geometry;

      const visualCenter = computeVisualCenter(geometry);
      totalWards += 1;

      if (!isValidVietnamCoord(visualCenter)) {
        console.warn(`Visual center out of Vietnam bbox for ward ${props.code} (${props.name})`);
      }

      const centerPoint = { type: 'Point', coordinates: visualCenter };
      const insidePolygon = booleanPointInPolygon(centerPoint, geometry);
      if (!insidePolygon) {
        inPolygonFailures += 1;
        console.warn(`Visual center NOT inside ward geometry: ${props.code} (${props.name})`);
      }

      wardsExport.push({
        code: props.code,
        name: props.name,
        nameEn: props.nameEn,
        fullName: props.fullName,
        areaKm2: props.areaKm2,
        visualCenter,
      });

      centerFeatures.push({
        type: 'Feature',
        properties: {
          wardCode: props.code,
          name: props.name,
          nameEn: props.nameEn,
          fullName: props.fullName,
          areaKm2: props.areaKm2,
          provinceCode,
          provinceName: provinceProps.name,
        },
        geometry: centerPoint,
      });

      wardBoundaryFeatures.push({
        type: 'Feature',
        properties: { wardCode: props.code, name: props.name, provinceCode },
        geometry,
      });
    }

    provincesExport.push({
      code: provinceCode,
      name: provinceProps.name,
      fullName: provinceProps.fullName,
      wardCount: wardsExport.length,
      wards: wardsExport,
    });

    const outlineGeometry = await dissolveWardsToProvinceOutline(wardBoundaryFeatures, provinceCode);
    provinceOutlineFeatures.push({
      type: 'Feature',
      properties: { code: provinceCode, name: provinceProps.name, fullName: provinceProps.fullName },
      geometry: outlineGeometry,
    });

    // Regression guard: every ward's visual center must fall within its
    // province's dissolved outline bbox. Catches any future case of a ward
    // (e.g. an offshore exclave) silently missing from the province outline.
    const outlineBbox = bboxOfGeometry(outlineGeometry);
    const OUTLINE_BBOX_TOLERANCE = 0.05; // degrees, absorbs simplification/dissolve fuzz
    for (const ward of wardsExport) {
      const [lng, lat] = ward.visualCenter;
      const outsideOutline =
        lng < outlineBbox.minLng - OUTLINE_BBOX_TOLERANCE ||
        lng > outlineBbox.maxLng + OUTLINE_BBOX_TOLERANCE ||
        lat < outlineBbox.minLat - OUTLINE_BBOX_TOLERANCE ||
        lat > outlineBbox.maxLat + OUTLINE_BBOX_TOLERANCE;
      if (outsideOutline) {
        outlineCoverageFailures += 1;
        console.warn(`Ward ${ward.code} (${ward.name}) visual center falls outside province ${provinceCode} outline bbox`);
      }
    }

    const wardBoundaryFc = { type: 'FeatureCollection', features: wardBoundaryFeatures };
    const simplifiedWards = await simplifyFeatureCollection(wardBoundaryFc, 12);
    fs.writeFileSync(
      path.join(WARDS_OUT_DIR, `${provinceCode}.geojson`),
      JSON.stringify(simplifiedWards)
    );

    console.log(`Processed ${provinceCode}_${provinceSlug}: ${wardsExport.length} wards`);
  }

  // Export deliverable: provinces -> wards -> visual center
  const exportPayload = {
    generatedAt: new Date().toISOString(),
    source: 'thanglequoc/vietnamese-provinces-database',
    provinceCount: provincesExport.length,
    wardCount: totalWards,
    provinces: provincesExport,
  };
  const exportJson = JSON.stringify(exportPayload, null, 2);
  fs.writeFileSync(EXPORT_JSON_PATH, exportJson);

  const exportCsv = buildCsv(provincesExport);
  fs.writeFileSync(EXPORT_CSV_PATH, exportCsv);

  // Copies for the website's download buttons (web/ is the served root).
  fs.mkdirSync(WEB_DOWNLOADS_DIR, { recursive: true });
  fs.writeFileSync(path.join(WEB_DOWNLOADS_DIR, 'visual-centers.json'), exportJson);
  fs.writeFileSync(path.join(WEB_DOWNLOADS_DIR, 'visual-centers.csv'), exportCsv);

  // Web data: all ward centers (points)
  const centersFc = { type: 'FeatureCollection', features: centerFeatures };
  fs.writeFileSync(path.join(WEB_DATA_DIR, 'centers.geojson'), JSON.stringify(centersFc));

  // Web data: simplified province outlines
  const provincesFc = { type: 'FeatureCollection', features: provinceOutlineFeatures };
  const simplifiedProvinces = await simplifyFeatureCollection(provincesFc, 8);
  fs.writeFileSync(path.join(WEB_DATA_DIR, 'provinces.geojson'), JSON.stringify(simplifiedProvinces));

  console.log('\n--- Build summary ---');
  console.log(`Provinces: ${provincesExport.length} (expected 34)`);
  console.log(`Wards: ${totalWards} (expected 3321)`);
  console.log(`Point-in-polygon failures: ${inPolygonFailures}`);
  console.log(`Province outline coverage failures: ${outlineCoverageFailures}`);

  if (provincesExport.length !== 34) {
    throw new Error(`Expected 34 provinces, got ${provincesExport.length}`);
  }
  if (totalWards !== 3321) {
    throw new Error(`Expected 3321 wards, got ${totalWards}`);
  }
  if (inPolygonFailures > 0) {
    throw new Error(`${inPolygonFailures} visual centers fell outside their ward geometry`);
  }
  if (outlineCoverageFailures > 0) {
    throw new Error(`${outlineCoverageFailures} ward visual centers fell outside their province outline`);
  }

  console.log('Build completed successfully.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
