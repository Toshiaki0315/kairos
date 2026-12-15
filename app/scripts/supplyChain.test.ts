import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../../', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), 'utf8');
const workflows = readdirSync(new URL('.github/workflows/', root)).map((name) => ({
  name,
  text: read(`.github/workflows/${name}`),
}));

describe('what the builds take from elsewhere', () => {
  it('names every GitHub Action by its commit, which a moved tag cannot change', () => {
    const used = workflows.flatMap(({ text }) => [...text.matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)].map((m) => m[1]));

    expect(used.length).toBeGreaterThan(0);
    for (const action of used.filter((name) => !name.startsWith('./'))) {
      expect(action).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
    }
  });

  it('gives every workflow a token that can only read, unless a job asks for more', () => {
    for (const { name, text } of workflows) {
      expect(text, name).toMatch(/^permissions:\n {2}contents: read$/m);
    }
  });

  it('names the base image of the ROS 2 container by its digest', () => {
    expect(read('docker/Dockerfile')).toMatch(/^FROM ros:[\w.-]+@sha256:[0-9a-f]{64}$/m);
  });

  it('has Dependabot keep those commits and that digest up to date', () => {
    const dependabot = read('.github/dependabot.yml');

    expect(dependabot).toMatch(/package-ecosystem: github-actions/);
    expect(dependabot).toMatch(/package-ecosystem: docker\n\s+directory: \/docker/);
  });
});
