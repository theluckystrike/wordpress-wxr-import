import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { App } from 'obsidian-test-mocks/obsidian';
import { folderPath, markdown, planImport, readSnapshot, safeName } from '../src/model';
import { parseWxr } from '../src/parser';
import WordpressWxrImportPlugin from '../src/main';
import manifest from '../manifest.json';
const xml = readFileSync('tests/fixtures/three-records.xml', 'utf8');
describe('review findings', () => {
 it('uses the local date when a draft has a zero GMT date', () => {
  const draft = xml.replace('<wp:post_date_gmt>2024-12-17 10:00:00</wp:post_date_gmt>', '<wp:post_date>2024-12-17 12:00:00</wp:post_date><wp:post_date_gmt>0000-00-00 00:00:00</wp:post_date_gmt>')
   .replace('<wp:comment_date_gmt>2024-12-18 12:00:00</wp:comment_date_gmt>', '<wp:comment_date>2024-12-18 14:00:00</wp:comment_date><wp:comment_date_gmt>0000-00-00 00:00:00</wp:comment_date_gmt>');
  const record = parseWxr(draft).records[0]!;
  expect(record.created).toBe('2024-12-17 12:00:00'); expect(record.comments[0]?.date).toBe('2024-12-18 14:00:00');
  expect(planImport(draft, 'Import').files[0]?.content).not.toContain('0000-00-00');
 });
 it('keeps the GMT date when it is valid', () => {
  const both = xml.replace('<wp:post_date_gmt>2024-12-17 10:00:00</wp:post_date_gmt>', '<wp:post_date>2024-12-17 12:00:00</wp:post_date><wp:post_date_gmt>2024-12-17 10:00:00</wp:post_date_gmt>');
  expect(parseWxr(both).records[0]?.created).toBe('2024-12-17 10:00:00');
 });
 it('does not nest a media link in a linked image', () => {
  const text = markdown('<p><a href="https://example.org/full.jpg"><img src="https://example.org/thumb.jpg" alt="Photo"></a></p>');
  expect(text).toBe('[Photo](https://example.org/full.jpg)');
 });
 it('parses UTF-8 BOM and CRLF exports with whitespace around dates', () => {
  const bomCrlf = `\uFEFF${xml.replace(/\r?\n/g, '\r\n').replace('<wp:post_date_gmt>2024-12-17 10:00:00</wp:post_date_gmt>', '<wp:post_date_gmt>\r\n  2024-12-17 10:00:00  \r\n</wp:post_date_gmt>')}`;
  const parsed = parseWxr(bomCrlf);
  expect(parsed.records[0]?.created).toBe('2024-12-17 10:00:00');
  const plan = planImport(bomCrlf, 'Import');
  expect(plan.files[0]?.times?.ctime).toBe(Date.parse('2024-12-17T10:00:00Z'));
 });
 it('allows DOCTYPE mentions inside CDATA while rejecting real DOCTYPE declarations', () => {
  const withCdataDoctype = xml.replace('<![CDATA[<p>Body <b>one</b></p>]]>', '<![CDATA[<p>Example: &lt;!DOCTYPE html&gt;</p><pre><!DOCTYPE html></pre>]]>');
  expect(() => parseWxr(withCdataDoctype)).not.toThrow();
  const withRealDoctype = xml.replace('<rss ', '<!DOCTYPE rss><rss ');
  expect(() => parseWxr(withRealDoctype)).toThrow('DOCTYPE');
 });
 it('handles null, empty, Windows paths, and invalid calendar dates defensively', () => {
  expect(() => parseWxr('')).toThrow('empty document');
  expect(() => parseWxr(null as unknown as string)).toThrow('empty document');
  expect(markdown('')).toBe('');
  expect(markdown(null as unknown as string)).toBe('');
  expect(safeName(null as unknown as string)).toBe('Post');
  expect(folderPath('Blog\\2026\\Archive')).toBe('Blog/2026/Archive');
  expect(() => folderPath(null as unknown as string)).toThrow('nonempty folder path');
  const badDate = xml.replace('<wp:post_date_gmt>2024-12-17 10:00:00</wp:post_date_gmt>', '<wp:post_date_gmt>2024-02-30 10:00:00</wp:post_date_gmt>');
  expect(planImport(badDate, 'Import').files[0]?.times?.ctime).toBeUndefined();
 });
 it('validates snapshot JSON, UTF-8 BOM, and nested record shapes', () => {
  expect(() => readSnapshot('')).toThrow('not valid JSON');
  expect(() => readSnapshot('{bad')).toThrow('not valid JSON');
  expect(readSnapshot('\uFEFF{"version":1,"records":[]}').records).toEqual([]);
  expect(() => readSnapshot(JSON.stringify({
   version: 1,
   records: [{ id: '1', type: 'post', title: 'T', created: '', modified: '', author: '', status: '', categories: [123], tags: [], html: '', comments: [] }],
  }))).toThrow('invalid record');
  expect(() => readSnapshot(JSON.stringify({
   version: 1,
   records: [{ id: '1', type: 'post', title: 'T', created: '', modified: '', author: '', status: '', categories: [], tags: [], html: '', comments: [{ author: 'A', date: 'D' }] }],
  }))).toThrow('invalid record');
 });
 it('skips onLayoutReady refresh when unloaded early and clears pro reference', async () => {
  const app = App.createConfigured__({ files: {} });
  const plugin = new WordpressWxrImportPlugin(app as never, manifest as never);
  let ready: (() => void) | null = null;
  vi.spyOn(app.workspace, 'onLayoutReady').mockImplementation((cb: () => void) => { ready = cb; });
  await plugin.onload();
  const pro = plugin.pro!;
  const refresh = vi.spyOn(pro, 'refresh').mockResolvedValue();
  plugin.onunload();
  expect(plugin.pro).toBeNull();
  ready!();
  expect(refresh).not.toHaveBeenCalled();
 });
});
