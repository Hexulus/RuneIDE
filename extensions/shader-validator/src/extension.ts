/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ShaderClient } from './client';
import { compileToFile, showCompiled } from './compile';
import { DependenciesView } from './dependenciesView';
import { VariantsView } from './variantsView';

export async function activate(context: vscode.ExtensionContext) {
	const client = new ShaderClient(context);
	const variants = new VariantsView(context, client);
	const dependencies = new DependenciesView(context, client, variants);

	context.subscriptions.push(
		client,
		variants,
		dependencies,
		vscode.commands.registerCommand('shader-validator.compile', () => compileToFile(client, variants)),
		vscode.commands.registerCommand('shader-validator.disassemble', () => showCompiled(client, variants))
	);

	vscode.commands.executeCommand('setContext', 'shader-validator.active', true);
	await client.restart();
}
