#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Writes the version, download URL and SHA-256 of a Charles release into the Winget and Scoop manifests
// (packaging/winget/*.yaml, packaging/scoop/charles.json). See docs/PACKAGE-MANAGERS.md.
//
//   node scripts/update-manifests.cjs --version 1.3.0 --setup release/v1.3.0/charles-setup-1.3.0.zip
//   node scripts/update-manifests.cjs --version 1.3.0 --setup release/v1.3.0/charles-setup-1.3.0.zip.sha256
//   node scripts/update-manifests.cjs --version 1.3.0 --sha256 <64 hex>
//   node scripts/update-manifests.cjs --check     (are the manifests ready to publish?)
//
// The input is checked: the file must be charles-setup-<version>.zip (or its .sha256), a .sha256 must name that ZIP,
// and when both files are there they must agree. The placeholder hash and an all-zero hash are refused. Each
// manifest is written to a temporary file and renamed, so a failed run leaves the old files as they were.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const REPO = 'ardadgnyt/ProjectCharles';
const PLACEHOLDER = 'SHA256-PENDING-run-update-manifests';
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/;
const SHA256_RE = /^[0-9a-fA-F]{64}$/;

const tagOf = (version) => (version.includes('-') ? `v${version}` : `v${version}-stable`);
const zipName = (version) => `charles-setup-${version}.zip`;
const urlOf = (version, tag = tagOf(version)) => `https://github.com/${REPO}/releases/download/${tag}/${zipName(version)}`;
const notesOf = (tag) => `https://github.com/${REPO}/releases/tag/${tag}`;

function checkVersion(raw) {
  const version = String(raw ?? '').trim().replace(/^v/i, '').replace(/-stable$/, '');
  if (!SEMVER_RE.test(version)) throw new Error(`Invalid version: ${raw}`);
  return version;
}

/** A real SHA-256: 64 hex digits, not the placeholder, not all zeros. Returned lower-case. */
function checkSha(raw, where = 'SHA-256') {
  const value = String(raw ?? '').trim();
  if (value === PLACEHOLDER) throw new Error(`${where} is still the placeholder; run this script with the real setup file.`);
  if (!SHA256_RE.test(value)) throw new Error(`${where} is not a SHA-256 (64 hex digits): ${value || '(empty)'}`);
  if (/^0+$/.test(value)) throw new Error(`${where} is all zeros, which is not a real hash.`);
  return value.toLowerCase();
}

const hashFile = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** Reads "<hash>  <name>" (or just "<hash>") and checks that it names the expected ZIP. */
function readShaFile(file, version) {
  const parts = fs.readFileSync(file, 'utf8').trim().split(/\s+/);
  const sha = checkSha(parts[0], path.basename(file));
  const named = (parts[1] || '').replace(/^\*/, '');
  if (named && named !== zipName(version)) throw new Error(`${path.basename(file)} is the checksum of ${named}, not of ${zipName(version)}.`);
  return sha;
}

/**
 * The SHA-256 of charles-setup-<version>.zip from: `sha256` (a hash), `setup` (the ZIP or its .sha256), or
 * `releaseDir` (a folder holding them). With both files present the ZIP is hashed and compared to its .sha256.
 */
function resolveSha256({ version, setup, sha256, setupSha256, releaseDir } = {}) {
  version = checkVersion(version);
  const direct = sha256 ?? setupSha256;
  if (direct !== undefined && direct !== null && direct !== '') return checkSha(direct);
  let zip;
  let side;
  if (setup) {
    const file = path.resolve(String(setup));
    const base = path.basename(file);
    if (base === zipName(version)) zip = file;
    else if (base === zipName(version) + '.sha256') side = file;
    else throw new Error(`--setup must be ${zipName(version)} or ${zipName(version)}.sha256, not ${base}.`);
    if (zip) side = zip + '.sha256';
    else zip = file.slice(0, -'.sha256'.length);
  } else if (releaseDir) {
    zip = path.join(path.resolve(String(releaseDir)), zipName(version));
    side = zip + '.sha256';
  } else {
    throw new Error('Give the setup file: --setup <charles-setup-<version>.zip | .sha256>, or --sha256 <hash>.');
  }
  const haveZip = fs.existsSync(zip);
  const haveSide = fs.existsSync(side);
  if (!haveZip && !haveSide) throw new Error(`Not found: ${zip} (nor its .sha256).`);
  const fromZip = haveZip ? hashFile(zip) : '';
  const fromSide = haveSide ? readShaFile(side, version) : '';
  if (fromZip && fromSide && fromZip !== fromSide) throw new Error(`${path.basename(side)} does not match ${path.basename(zip)}: the files are from different builds.`);
  return checkSha(fromZip || fromSide);
}

function paths(root) {
  const winget = path.join(root, 'packaging', 'winget');
  return {
    version: path.join(winget, 'HzPederPan.Charles.yaml'),
    locale: path.join(winget, 'HzPederPan.Charles.locale.en-US.yaml'),
    installer: path.join(winget, 'HzPederPan.Charles.installer.yaml'),
    scoop: path.join(root, 'packaging', 'scoop', 'charles.json'),
  };
}

/** Replaces the one line `<key>: …` (it must be there exactly once). */
function setField(text, key, value, file) {
  const re = new RegExp(`^([ \\t]*(?:- )?${key}:[ \\t]*).*$`, 'gm');
  const count = (text.match(re) || []).length;
  if (count !== 1) throw new Error(`${path.basename(file)} must have exactly one ${key} (found ${count}).`);
  return text.replace(re, (_, head) => head + value);
}

function field(text, key) {
  const m = new RegExp(`^[ \\t]*(?:- )?${key}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(text);
  return m ? m[1].replace(/^(['"])(.*)\1$/, '$2') : '';
}

function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

function updateManifests(options = {}) {
  const root = path.resolve(options.root || path.join(__dirname, '..'));
  let raw = options.version;
  if (!raw) {
    try {
      raw = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    } catch {}
  }
  const version = checkVersion(raw);
  const tag = options.tag ? String(options.tag).trim() : tagOf(version);
  if (!/^v[0-9A-Za-z.-]+$/.test(tag)) throw new Error(`Invalid tag: ${tag}`);
  const releaseDir = options.releaseDir ? path.resolve(root, options.releaseDir) : options.setup ? null : path.join(root, 'release', `v${version}`);
  const sha = resolveSha256({ version, setup: options.setup ? path.resolve(root, options.setup) : undefined, sha256: options.sha256 ?? options.setupSha256, releaseDir });
  const installerUrl = urlOf(version, tag);
  const releaseNotesUrl = notesOf(tag);

  const p = paths(root);
  for (const file of Object.values(p)) if (!fs.existsSync(file)) throw new Error(`Manifest missing: ${file}`);

  // everything is prepared first; files are written only when all of them are fine
  const out = [];
  let text = fs.readFileSync(p.version, 'utf8');
  out.push([p.version, setField(text, 'PackageVersion', version, p.version)]);
  text = fs.readFileSync(p.locale, 'utf8');
  text = setField(text, 'PackageVersion', version, p.locale);
  out.push([p.locale, setField(text, 'ReleaseNotesUrl', releaseNotesUrl, p.locale)]);
  text = fs.readFileSync(p.installer, 'utf8');
  text = setField(text, 'PackageVersion', version, p.installer);
  text = setField(text, 'InstallerUrl', installerUrl, p.installer);
  out.push([p.installer, setField(text, 'InstallerSha256', sha.toUpperCase(), p.installer)]);
  const scoop = JSON.parse(fs.readFileSync(p.scoop, 'utf8'));
  if (!scoop.architecture?.['64bit']) throw new Error(`architecture.64bit missing in ${p.scoop}`);
  scoop.version = version;
  scoop.architecture['64bit'].url = installerUrl;
  scoop.architecture['64bit'].hash = sha;
  out.push([p.scoop, `${JSON.stringify(scoop, null, 2)}\n`]);
  for (const [file, content] of out) writeAtomic(file, content);

  return { version, tag, installerUrl, releaseNotesUrl, sha256: sha, wingetSha256: sha.toUpperCase(), scoopSha256: sha, files: out.map(([f]) => f) };
}

/** Are the manifests ready to publish? { ok, problems[] } — never writes. */
function checkManifests({ root = path.join(__dirname, '..'), version } = {}) {
  root = path.resolve(root);
  const problems = [];
  const p = paths(root);
  const read = (file) => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      problems.push(`missing: ${path.relative(root, file)}`);
      return '';
    }
  };
  const v = read(p.version);
  const l = read(p.locale);
  const i = read(p.installer);
  let s = null;
  try {
    s = JSON.parse(read(p.scoop) || 'null');
  } catch (e) {
    problems.push(`charles.json is not valid JSON: ${e.message}`);
  }
  const want = version ? checkVersion(version) : field(i, 'PackageVersion');
  if (!SEMVER_RE.test(want || '')) problems.push(`no valid PackageVersion in the installer manifest`);
  for (const [name, text] of [['version', v], ['locale', l], ['installer', i]]) {
    if (field(text, 'PackageIdentifier') !== 'HzPederPan.Charles') problems.push(`${name} manifest: PackageIdentifier is not HzPederPan.Charles`);
    if (field(text, 'PackageVersion') !== want) problems.push(`${name} manifest: PackageVersion is ${field(text, 'PackageVersion') || '(none)'}, expected ${want}`);
    if (field(text, 'ManifestVersion') !== '1.6.0') problems.push(`${name} manifest: ManifestVersion is not 1.6.0`);
  }
  const url = urlOf(want);
  if (field(i, 'InstallerUrl') !== url) problems.push(`installer manifest: InstallerUrl is not ${url}`);
  if (field(l, 'ReleaseNotesUrl') !== notesOf(tagOf(want))) problems.push(`locale manifest: ReleaseNotesUrl is not ${notesOf(tagOf(want))}`);
  const hashes = [['installer manifest InstallerSha256', field(i, 'InstallerSha256')]];
  if (s) {
    if (s.version !== want) problems.push(`charles.json: version is ${s.version}, expected ${want}`);
    if (s.architecture?.['64bit']?.url !== url) problems.push(`charles.json: url is not ${url}`);
    if (s.persist !== undefined) problems.push('charles.json: persist must not be set (Charles keeps its data in %APPDATA%\\Charles)');
    hashes.push(['charles.json hash', s.architecture?.['64bit']?.hash]);
  }
  const seen = [];
  for (const [where, value] of hashes) {
    try {
      seen.push(checkSha(value, where));
    } catch (e) {
      problems.push(e.message);
    }
  }
  if (seen.length === 2 && seen[0] !== seen[1]) problems.push('the Winget and Scoop hashes differ');
  return { ok: problems.length === 0, problems };
}

function parseArgs(argv) {
  const out = {};
  const keys = { '--version': 'version', '--tag': 'tag', '--setup': 'setup', '--sha256': 'sha256', '--release-dir': 'releaseDir', '--root': 'root' };
  for (let n = 0; n < argv.length; n++) {
    const arg = String(argv[n]);
    if (arg === '--check') {
      out.check = true;
      continue;
    }
    const eq = arg.indexOf('=');
    const key = eq >= 0 ? arg.slice(0, eq) : arg;
    if (!keys[key]) throw new Error(`Unknown argument: ${arg}`);
    const value = eq >= 0 ? arg.slice(eq + 1) : argv[++n];
    if (value === undefined || String(value).startsWith('--')) throw new Error(`${key} needs a value.`);
    out[keys[key]] = value;
  }
  if (out.setup && out.sha256) throw new Error('Give either --setup or --sha256, not both.');
  return out;
}

if (require.main === module) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.check) {
      const r = checkManifests({ root: opts.root, version: opts.version });
      if (r.ok) console.log('The Winget and Scoop manifests are ready to publish.');
      else {
        console.error('The manifests are not ready to publish:\n- ' + r.problems.join('\n- '));
        process.exit(1);
      }
    } else {
      const r = updateManifests(opts);
      console.log(`Updated the Winget and Scoop manifests: ${r.version} (${r.tag}), SHA-256 ${r.sha256}`);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { updateManifests, checkManifests, parseArgs, resolveSha256, checkSha, PLACEHOLDER, tagOf, urlOf };
