/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import yauzl from 'yauzl';

const version = '20250209';
const url = `https://github.com/PeterFeicht/cppreference-doc/releases/download/v${version}/html-book-${version}.zip`;
const sha256 = '5389f2635f1417f05319b11f065ceecd1a8442c9143e2c127409137396b0c81c';

const licenseUrl = 'https://creativecommons.org/licenses/by-sa/3.0/';

const compress = promisify(brotliCompress);

const docsDir = path.join(import.meta.dirname, '../docs');
const pagePrefix = 'reference/en/';
const imagePrefix = 'reference/common/images/';

// menus, edit links and buttons that only work on the site
const siteOnly = ['t-navbar', 't-page-template', 't-template-editlink', 't-example-live-link'];

interface Page {
	title: string;
	path: string;
	html: string;
}

interface Symbol {
	name: string;
	page: string;
}

async function download(): Promise<Buffer> {
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`Download failed: ${response.status}`);
	}

	const data = Buffer.from(await response.arrayBuffer());
	const hash = createHash('sha256').update(data).digest('hex');
	if (hash !== sha256) {
		throw new Error(`Wrong checksum: ${hash}`);
	}
	return data;
}

function readZip(data: Buffer): Promise<Map<string, Buffer>> {
	const files = new Map<string, Buffer>();

	return new Promise((resolve, reject) => {
		yauzl.fromBuffer(data, { lazyEntries: true }, (error, zip) => {
			if (error) {
				reject(error);
				return;
			}

			zip.on('error', reject);
			zip.on('end', () => resolve(files));
			zip.on('entry', entry => {
				zip.openReadStream(entry, async (error, stream) => {
					if (error) {
						reject(error);
						return;
					}
					files.set(entry.fileName, await buffer(stream));
					zip.readEntry();
				});
			});
			zip.readEntry();
		});
	});
}

function decode(text: string): string {
	return text
		.replace(/<[^>]*>/g, '')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&amp;/g, '&')
		.replace(/\s+/g, ' ')
		.trim();
}

function between(html: string, start: string, end: string): string {
	const from = html.indexOf(start);
	const to = html.indexOf(end, from);
	if (from === -1 || to === -1) {
		throw new Error(`Missing ${start}`);
	}
	return html.slice(from + start.length, to);
}

function findDivEnd(html: string, start: number): number {
	const tags = /<(\/?)div\b[^>]*>/g;
	tags.lastIndex = start;

	let depth = 0;
	for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
		depth += tag[1] ? -1 : 1;
		if (depth === 0) {
			return tags.lastIndex;
		}
	}
	throw new Error('Unclosed div');
}

function removeDivs(html: string, className: string): string {
	const tag = `<div class="${className}"`;
	let start = html.indexOf(tag);

	while (start !== -1) {
		html = html.slice(0, start) + html.slice(findDivEnd(html, start));
		start = html.indexOf(tag, start);
	}
	return html;
}

// links are relative to the page, make them relative to the docs folder
function fixLinks(html: string, page: string): string {
	const base = `http://docs/${pagePrefix}${encodeURI(page)}`;

	html = html.replace(/href="([^":#]+)\.html(#[^"]*)?"/g, (_, link: string, anchor = '') => {
		const target = decodeURIComponent(new URL(link, base).pathname);
		return `href="${target.slice(pagePrefix.length + 1)}${anchor}"`;
	});

	return html.replace(/src="[^"]*\/([^"/]+)"/g, 'src="images/$1"');
}

function readPage(page: string, source: string): Page {
	// titles are encoded twice
	const rawTitle = Buffer.from(between(source, '<title>', '</title>'), 'latin1').toString();
	const title = decode(rawTitle).replace(' - cppreference.com', '');
	const heading = between(source, '<h1 id="firstHeading" class="firstHeading">', '</h1>');
	const parents = between(source, '<div id="contentSub">', '</div>');
	let content = between(source, '<!-- bodycontent -->', '<!-- /bodycontent -->');

	for (const className of siteOnly) {
		content = removeDivs(content, className);
	}

	content = content
		.replace(/<!--.*?-->/gs, '')
		// links to pages nobody has written yet
		.replace(/<a [^>]*class="new"[^>]*>(.*?)<\/a>/gs, '$1')
		.trim();

	const html = `<nav>${parents}</nav>\n<h1>${heading}</h1>\n${content}`;
	return { title, path: page, html: `${fixLinks(html, page)}\n${getFooter(page, source)}` };
}

function getFooter(page: string, source: string): string {
	const [, date] = /Offline version retrieved (\d{4}-\d{2}-\d{2})/.exec(source)!;
	return `<footer>
Copied from <a href="https://en.cppreference.com/w/${encodeURI(page)}">cppreference.com</a> on ${date} without its menus.
License: <a href="${licenseUrl}">CC BY-SA 3.0</a>
</footer>`;
}

function isSymbolIndex(page: string): boolean {
	return page === 'c/index' || /^(c|cpp)\/symbol_index/.test(page);
}

function readSymbolIndex(page: Page): Symbol[] {
	const symbols: Symbol[] = [];

	// such as "std::chrono Symbol Index"
	const namespace = /^(std\S*) Symbol Index/.exec(page.title);
	const prefix = namespace ? `${namespace[1]}::` : '';

	for (const [, link, text] of page.html.matchAll(/<a href="([^"#]+)[^>]*><tt>(.*?)<\/tt><\/a>/g)) {
		const name = decode(text).replace(/(<>)?(\(\))?$/, '');
		// skips operators listed without their type
		if (/^\w/.test(name)) {
			symbols.push({ name: prefix + name, page: link });
		}
	}
	return symbols;
}

// <cstdio> is <stdio.h> in C, which has its own page
function readCHeader(page: Page): Symbol[] {
	const header = /originally in the C standard library as <a href="([^"#]+)[^>]*><tt>(.*?)<\/tt>/.exec(page.html);
	if (!header) {
		return [];
	}

	const name = decode(header[2]);
	return [
		{ name, page: page.path },
		{ name, page: header[1] }
	];
}

// one title can cover several names, such as "std::exp, std::expf, std::expl"
function readTitle(page: Page): Symbol[] {
	const title = page.title
		.replace(/ \((since|until|deprecated|removed|C\+\+|C\d|TS|[a-z ]+TS).*\)$/, '')
		.replace(/^C(\+\+)? keywords?: /, '')
		.replace(/^(Standard|Experimental) library header /, '')
		.replace(/<[^<>]*(<[^<>]*>[^<>]*)*>::/g, '::');

	const names = title.split(', ');
	if (names.every(name => /^<?\w\S*$/.test(name))) {
		return names.map(name => ({ name, page: page.path }));
	}
	return [{ name: title, page: page.path }];
}

// redirects are saved as copies of a page, this maps them all to one
function findCopies(pages: Page[]): Map<string, string> {
	const originals = new Map<string, string>();
	const copies = new Map<string, string>();

	for (const page of pages) {
		const content = between(page.html, '</nav>', '<footer>');
		const original = originals.get(content) ?? page.path;
		originals.set(content, original);
		copies.set(page.path, original);
	}
	return copies;
}

function sortSymbols(symbols: Symbol[], copies: Map<string, string>): Symbol[] {
	const unique = new Map<string, Symbol>();
	for (const { name, page } of symbols) {
		const original = copies.get(page) ?? page;
		unique.set(`${name} ${original}`, { name, page: original });
	}

	const standard: Symbol[] = [];
	const experimental: Symbol[] = [];
	for (const key of [...unique.keys()].sort()) {
		const symbol = unique.get(key)!;
		const list = symbol.page.startsWith('cpp/experimental/') ? experimental : standard;
		list.push(symbol);
	}
	return [...standard, ...experimental];
}

async function writeSection(name: string, section: Record<string, string>) {
	const data = await compress(JSON.stringify(section), {
		params: { [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS }
	});
	await fs.writeFile(path.join(docsDir, 'pages', `${name}.json.br`), data);
}

async function writePages(pages: Page[]) {
	const sections = new Map<string, Record<string, string>>();
	for (const page of pages) {
		const name = page.path.split('/').slice(0, 2).join('-');
		const section = sections.get(name) ?? {};
		section[page.path] = page.html;
		sections.set(name, section);
	}

	await fs.mkdir(path.join(docsDir, 'pages'), { recursive: true });
	await Promise.all([...sections].map(([name, section]) => writeSection(name, section)));
}

async function writeImages(pages: Page[], files: Map<string, Buffer>) {
	const used = new Set<string>();
	for (const page of pages) {
		for (const [, name] of page.html.matchAll(/src="images\/([^"]+)"/g)) {
			used.add(decodeURIComponent(name));
		}
	}

	await fs.mkdir(path.join(docsDir, 'images'), { recursive: true });
	for (const [file, data] of files) {
		const name = path.posix.basename(file);
		if (file.startsWith(imagePrefix) && used.delete(name)) {
			await fs.writeFile(path.join(docsDir, 'images', name), data);
		}
	}

	if (used.size > 0) {
		throw new Error(`Missing images: ${[...used].join(', ')}`);
	}
}

async function writeSymbols(symbols: Symbol[], pages: Page[]) {
	const sorted = sortSymbols(symbols, findCopies(pages));
	const lines = sorted.map(symbol => JSON.stringify(symbol));
	await fs.writeFile(path.join(docsDir, 'symbols.json'), `[\n${lines.join(',\n')}\n]\n`);
}

console.log(`Downloading ${url}`);
const files = await readZip(await download());

const pages: Page[] = [];
const symbols: Symbol[] = [];
for (const [file, data] of files) {
	if (!file.startsWith(pagePrefix) || !file.endsWith('.html')) {
		continue;
	}

	const page = readPage(file.slice(pagePrefix.length, -'.html'.length), data.toString());
	pages.push(page);

	if (isSymbolIndex(page.path)) {
		symbols.push(...readSymbolIndex(page));
	} else {
		symbols.push(...readTitle(page), ...readCHeader(page));
	}
}

await fs.rm(docsDir, { recursive: true, force: true });
await writePages(pages);
await writeImages(pages, files);
await writeSymbols(symbols, pages);
console.log(`Wrote ${pages.length} pages`);
