/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ShaderClient } from './client';
import { getActiveShader, isVulkan } from './configuration';
import { CompileResult } from './protocol';
import { isSameUri } from './util';
import { VariantsView } from './variantsView';

export async function compileToFile(client: ShaderClient, variants: VariantsView) {
	const shader = getActiveShader();
	const result = shader && await compile(shader, client, variants, false);
	if (!result) {
		return;
	}

	const extension = result.compilationType === 'Spirv' ? 'spv' : result.compilationType.toLowerCase();
	const uri = await vscode.window.showSaveDialog({
		title: vscode.l10n.t("Save Compiled Shader"),
		defaultUri: vscode.Uri.file(`${shader.fileName}.${extension}`)
	});
	if (!uri) {
		return;
	}

	const encoding = result.compilationType === 'Wgsl' ? 'utf8' : 'base64';
	await vscode.workspace.fs.writeFile(uri, Buffer.from(result.data, encoding));
}

export async function showCompiled(client: ShaderClient, variants: VariantsView) {
	const shader = getActiveShader();
	const result = shader && await compile(shader, client, variants, true);
	if (!result) {
		return;
	}

	const document = await vscode.workspace.openTextDocument({
		content: result.data,
		language: result.compilationType.toLowerCase()
	});
	await vscode.window.showTextDocument(document);
}

async function compile(shader: vscode.TextDocument, client: ShaderClient, variants: VariantsView, disassemble: boolean): Promise<CompileResult | undefined> {
	if (shader.languageId === 'glsl' && !isVulkan()) {
		const openSettings = vscode.l10n.t("Open Settings");
		const picked = await vscode.window.showInformationMessage(vscode.l10n.t("Only Vulkan GLSL can be compiled"), openSettings);
		if (picked === openSettings) {
			await vscode.commands.executeCommand('workbench.action.openSettings', 'shader-validator.glsl.target');
		}
		return undefined;
	}

	try {
		return await client.compile(shader.uri, disassemble);
	} catch (error) {
		const message = vscode.l10n.t("Compile failed: {0}", error.message);
		const active = variants.activeVariant;
		if (active && isSameUri(active.parent.uri, shader.uri)) {
			vscode.window.showErrorMessage(message);
			return undefined;
		}

		const addVariant = vscode.l10n.t("Add Variant");
		const picked = await vscode.window.showErrorMessage(message, addVariant);
		if (picked === addVariant) {
			await vscode.commands.executeCommand('shader-validator.addVariant');
		}
		return undefined;
	}
}
