/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as os from 'os';
import * as vscode from 'vscode';

const languages = ['hlsl', 'glsl', 'wgsl'];

function getConfig() {
	return vscode.workspace.getConfiguration('shader-validator');
}

export function getEnabledLanguages(): string[] {
	const config = getConfig();
	return languages.filter(language => config.get(`${language}.enabled`));
}

export function isShader(document: vscode.TextDocument): boolean {
	return document.uri.scheme === 'file' && getEnabledLanguages().includes(document.languageId);
}

export function getActiveShader(): vscode.TextDocument | undefined {
	const document = vscode.window.activeTextEditor?.document;
	return document && isShader(document) ? document : undefined;
}

export function isVulkan(): boolean {
	return getConfig().get('glsl.target') === 'vulkan';
}

export function resolveVariables(text: string): string {
	const folder = vscode.workspace.workspaceFolders?.[0];
	if (folder) {
		text = text.replaceAll('${workspaceFolder}', () => folder.uri.fsPath);
	}

	text = text.replaceAll('${userHome}', () => os.homedir());
	return text.replace(/\$\{env:(?<name>[^}]+)\}/g, (match, name) => process.env[name] ?? match);
}

export function getServerConfig(): object {
	const json = JSON.stringify(getConfig());
	const config = JSON.parse(json, (_key, value) => typeof value === 'string' ? resolveVariables(value) : value);

	if (isVulkan()) {
		config.glsl.targetClient = 'Vulkan1_3';
		config.glsl.spirvVersion = 'SPIRV1_6';
	} else {
		// glslang's own OpenGL client is for SPIR-V and rejects uniforms without a location
		config.glsl.targetClient = 'None';
		config.glsl.spirvVersion = 'None';
	}

	if (!config.glsl.version.version) {
		delete config.glsl.version;
	}

	return config;
}
