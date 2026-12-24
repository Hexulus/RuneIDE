/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { Docs, DocSymbol } from './docs';
import { Viewer } from './viewer';

export async function search(docs: Docs, viewer: Viewer) {
	const symbol = await pickSymbol(await docs.getSymbols());
	if (symbol) {
		await viewer.open(symbol.page);
	}
}

export async function lookUp(editor: vscode.TextEditor, docs: Docs, viewer: Viewer) {
	const document = editor.document;
	const position = editor.selection.active;
	const line = document.lineAt(position).text;

	const range = document.getWordRangeAtPosition(position, /[a-z_]\w*(::\w+)*/i);
	const include = /^\s*#\s*include\s*(<[^>]+>)/.exec(line);
	if (!range && !include) {
		await search(docs, viewer);
		return;
	}

	const name = include ? include[1] : document.getText(range);
	const textBefore = line.slice(0, range?.start.character);
	const isMember = /(\.|->)\s*$/.test(textBefore);

	const matches = await docs.findSymbols(name, isMember, document.languageId);
	if (matches.length === 0) {
		vscode.window.showInformationMessage(vscode.l10n.t("No C++ reference page for {0}", name));
		return;
	}

	const symbol = matches.length === 1 ? matches[0] : await pickSymbol(matches);
	if (symbol) {
		await viewer.open(symbol.page);
	}
}

async function pickSymbol(symbols: DocSymbol[]): Promise<DocSymbol | undefined> {
	const items = symbols.map(symbol => ({ label: symbol.name, description: symbol.page, symbol }));
	const item = await vscode.window.showQuickPick(items, {
		placeHolder: vscode.l10n.t("Name or topic, such as std::vector")
	});
	return item?.symbol;
}
