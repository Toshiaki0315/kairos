// Checks that a release tag (v<version>) matches the version in app/package.json.
// Usage: node scripts/release-version.mjs <tag>
// Prints `version=<version>` and `prerelease=<true|false>`, ready to append to $GITHUB_OUTPUT.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** The version a tag releases, or an error when it does not match the app version. */
export function releaseVersion(tag, packageVersion) {
  const version = tag.startsWith('v') ? tag.slice(1) : '';
  const match = SEMVER.exec(version);
  if (!match) throw new Error(`Tag ${tag} is not v<major>.<minor>.<patch>`);
  if (version !== packageVersion) {
    throw new Error(`Tag ${tag} does not match app/package.json version ${packageVersion}`);
  }
  return { version, prerelease: match[4] !== undefined };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tag = process.argv[2] ?? '';
  const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  try {
    const { version, prerelease } = releaseVersion(tag, packageJson.version);
    console.log(`version=${version}`);
    console.log(`prerelease=${prerelease}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
