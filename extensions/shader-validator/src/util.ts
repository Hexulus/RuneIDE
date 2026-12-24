/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';
import * as vscode from 'vscode';

export function isSameUri(a: vscode.Uri, b: vscode.Uri): boolean {
	return a.toString() === b.toString();
}

export function createFileItem(uri: vscode.Uri, state: vscode.TreeItemCollapsibleState): vscode.TreeItem {
	const item = new vscode.TreeItem(path.posix.basename(uri.path), state);
	item.resourceUri = uri;
	item.iconPath = vscode.ThemeIcon.File;

	const folder = path.dirname(vscode.workspace.asRelativePath(uri));
	if (folder !== '.') {
		item.description = folder;
	}

	return item;
}
