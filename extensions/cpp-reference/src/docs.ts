/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs/promises';
import * as path from 'path';
import { promisify } from 'util';
import { brotliDecompress } from 'zlib';

const decompress = promisify(brotliDecompress);

export interface DocSymbol {
	name: string;
	page: string;
}

export class Docs {
	private symbols: DocSymbol[] | undefined;

	constructor(private folder: string) { }

	async getSymbols(): Promise<DocSymbol[]> {
		if (!this.symbols) {
			const text = await fs.readFile(path.join(this.folder, 'symbols.json'), 'utf8');
			this.symbols = JSON.parse(text) as DocSymbol[];
		}
		return this.symbols;
	}

	async findSymbols(name: string, isMember: boolean, languageId: string): Promise<DocSymbol[]> {
		const symbols = await this.getSymbols();
		let matches: DocSymbol[] = [];

		if (!isMember) {
			matches = symbols.filter(symbol => symbol.name === name || symbol.name === `std::${name}`);
		}

		if (matches.length === 0) {
			const word = name.split('::').pop();
			matches = symbols.filter(symbol => symbol.name.endsWith(`::${word}`));
		}

		const folder = languageId === 'c' ? 'c/' : 'cpp/';
		const sameLanguage = matches.filter(symbol => symbol.page.startsWith(folder));
		return sameLanguage.length > 0 ? sameLanguage : matches;
	}

	async getPage(page: string): Promise<string | undefined> {
		const section = page.split('/').slice(0, 2).join('-');
		const file = path.join(this.folder, 'pages', `${section}.json.br`);

		let data: Buffer;
		try {
			data = await fs.readFile(file);
		} catch {
			return undefined;
		}

		const text = await decompress(data);
		const pages = JSON.parse(text.toString()) as Record<string, string>;
		return pages[page];
	}
}
