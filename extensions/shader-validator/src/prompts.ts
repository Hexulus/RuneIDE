/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { Define } from './protocol';
import { Stage, stageNames } from './variants';

export async function askEntryPoint(value = 'main'): Promise<string | undefined> {
	return vscode.window.showInputBox({ title: vscode.l10n.t("Entry Point"), value });
}

export async function askStage(): Promise<Stage | undefined> {
	const items = Object.entries(stageNames).map(([stage, label]) => ({
		stage: stage as Stage,
		label,
		description: stage === 'auto' ? vscode.l10n.t("From the file name") : undefined
	}));

	const picked = await vscode.window.showQuickPick(items, { title: vscode.l10n.t("Shader Stage") });
	return picked?.stage;
}

export async function askDefine(define?: Define): Promise<Define | undefined> {
	const text = await vscode.window.showInputBox({
		title: vscode.l10n.t("Macro"),
		placeHolder: 'NAME=1',
		value: define ? `${define.name}=${define.value}` : '',
		validateInput: text => {
			const isValid = /^\s*[A-Za-z_]\w*\s*(=|$)/.test(text);
			return isValid ? undefined : vscode.l10n.t("Use NAME or NAME=1");
		}
	});
	if (!text) {
		return undefined;
	}

	const equals = text.indexOf('=');
	if (equals === -1) {
		return { name: text.trim(), value: '1' };
	}
	return {
		name: text.substring(0, equals).trim(),
		value: text.substring(equals + 1).trim() || '1'
	};
}

export async function askInclude(value = '${workspaceFolder}/'): Promise<string | undefined> {
	return vscode.window.showInputBox({ title: vscode.l10n.t("Include Path"), value });
}
