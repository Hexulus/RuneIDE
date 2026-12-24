/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { Docs } from './docs';
import { lookUp, search } from './search';
import { Viewer, viewType } from './viewer';

export function activate(context: vscode.ExtensionContext) {
	const docs = new Docs(context.asAbsolutePath('docs'));
	const viewer = new Viewer(context.extensionUri, docs);

	context.subscriptions.push(
		viewer,
		vscode.window.registerWebviewPanelSerializer(viewType, viewer),
		vscode.commands.registerCommand('cppReference.open', () => viewer.open('index')),
		vscode.commands.registerCommand('cppReference.search', () => search(docs, viewer)),
		vscode.commands.registerTextEditorCommand('cppReference.lookUp', editor => lookUp(editor, docs, viewer)),
		vscode.commands.registerCommand('cppReference.back', () => viewer.back()),
		vscode.commands.registerCommand('cppReference.forward', () => viewer.forward())
	);
}
