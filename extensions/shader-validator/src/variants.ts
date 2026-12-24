/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ShaderStage } from './protocol';

export type Stage = ShaderStage | 'auto';

export const stageNames: Record<Stage, string> = {
	auto: vscode.l10n.t("Auto"),
	vertex: vscode.l10n.t("Vertex"),
	fragment: vscode.l10n.t("Fragment"),
	compute: vscode.l10n.t("Compute"),
	geometry: vscode.l10n.t("Geometry"),
	tesselationControl: vscode.l10n.t("Tessellation Control"),
	tesselationEvaluation: vscode.l10n.t("Tessellation Evaluation"),
	mesh: vscode.l10n.t("Mesh"),
	task: vscode.l10n.t("Task"),
	rayGeneration: vscode.l10n.t("Ray Generation"),
	closestHit: vscode.l10n.t("Closest Hit"),
	anyHit: vscode.l10n.t("Any Hit"),
	callable: vscode.l10n.t("Callable"),
	miss: vscode.l10n.t("Miss"),
	intersect: vscode.l10n.t("Intersection"),
};

export class VariantDatabase {
	readonly kind = 'database';
	files: ShaderFile[] = [];

	constructor(public uri: vscode.Uri, public watcher: vscode.Disposable) { }
}

export class ShaderFile {
	readonly kind = 'file';
	variants: ShaderVariant[] = [];

	constructor(public uri: vscode.Uri, public parent?: VariantDatabase) { }
}

export class ShaderVariant {
	readonly kind = 'variant';
	stage: VariantStage;
	defines = new VariantDefines(this);
	includes = new VariantIncludes(this);

	constructor(public parent: ShaderFile, public name: string, stage: Stage = 'auto') {
		this.stage = new VariantStage(this, stage);
	}
}

export class VariantStage {
	readonly kind = 'stage';

	constructor(public parent: ShaderVariant, public value: Stage) { }
}

export class VariantDefines {
	readonly kind = 'defines';
	items: VariantDefine[] = [];

	constructor(public parent: ShaderVariant) { }

	add(name: string, value: string) {
		this.items.push(new VariantDefine(this, name, value));
	}

	toRecord(): Record<string, string> {
		const defines: Record<string, string> = {};
		for (const define of this.items) {
			defines[define.name] = define.value;
		}
		return defines;
	}
}

export class VariantDefine {
	readonly kind = 'define';

	constructor(public parent: VariantDefines, public name: string, public value: string) { }
}

export class VariantIncludes {
	readonly kind = 'includes';
	items: VariantInclude[] = [];

	constructor(public parent: ShaderVariant) { }

	add(path: string) {
		this.items.push(new VariantInclude(this, path));
	}
}

export class VariantInclude {
	readonly kind = 'include';

	constructor(public parent: VariantIncludes, public path: string) { }
}

export type VariantNode = VariantDatabase | ShaderFile | ShaderVariant | VariantStage | VariantDefines | VariantDefine | VariantIncludes | VariantInclude;

export function getVariant(node: VariantNode): ShaderVariant | undefined {
	switch (node.kind) {
		case 'variant':
			return node;
		case 'stage':
		case 'defines':
		case 'includes':
			return node.parent;
		case 'define':
		case 'include':
			return node.parent.parent;
		default:
			return undefined;
	}
}

export function isShared(node: VariantNode): boolean {
	if (node.kind === 'database') {
		return true;
	}

	const file = node.kind === 'file' ? node : getVariant(node)?.parent;
	return file?.parent !== undefined;
}

export interface SavedVariant {
	name: string;
	stage?: Stage;
	defines?: Record<string, string>;
	includes?: string[];
}

export interface SavedFile {
	uri: string;
	variants: SavedVariant[];
}

export function loadFile(saved: SavedFile, uri: vscode.Uri, database?: VariantDatabase): ShaderFile {
	const file = new ShaderFile(uri, database);

	for (const { name, stage, defines, includes } of saved.variants) {
		if (!name) {
			throw new Error(vscode.l10n.t("Unnamed variant for {0}", saved.uri));
		}
		if (stage && !stageNames[stage]) {
			throw new Error(vscode.l10n.t("Unknown stage {0} in variant {1}", stage, name));
		}

		const variant = new ShaderVariant(file, name, stage);
		for (const [define, value] of Object.entries(defines ?? {})) {
			variant.defines.add(define, String(value));
		}
		for (const include of includes ?? []) {
			variant.includes.add(include);
		}
		file.variants.push(variant);
	}

	return file;
}

export function toSavedFile(file: ShaderFile): SavedFile {
	const variants = file.variants.map(variant => ({
		name: variant.name,
		stage: variant.stage.value,
		defines: variant.defines.toRecord(),
		includes: variant.includes.items.map(include => include.path)
	}));
	return { uri: file.uri.toString(), variants };
}
