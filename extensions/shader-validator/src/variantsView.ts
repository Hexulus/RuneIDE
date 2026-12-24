/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';
import * as vscode from 'vscode';
import { ShaderClient } from './client';
import { getActiveShader, isShader, resolveVariables } from './configuration';
import { askDefine, askEntryPoint, askInclude, askStage } from './prompts';
import { Define, ServerVariant, ShadingLanguage } from './protocol';
import { createFileItem, isSameUri } from './util';
import { getVariant, isShared, loadFile, SavedFile, toSavedFile, ShaderFile, ShaderVariant, stageNames, VariantDatabase, VariantDefines, VariantIncludes, VariantNode } from './variants';

const stateKey = 'shaderVariants';

const shadingLanguages: Record<string, ShadingLanguage> = {
	hlsl: 'Hlsl',
	glsl: 'Glsl',
	wgsl: 'Wgsl'
};

interface SavedState {
	files: SavedFile[];
	databases: string[];
	active?: SavedActiveVariant;
}

interface SavedActiveVariant {
	database?: string;
	file: string;
	name: string;
	index: number;
}

function removeItem<T>(items: T[], item: T) {
	const index = items.indexOf(item);
	if (index !== -1) {
		items.splice(index, 1);
	}
}

export class VariantsView implements vscode.TreeDataProvider<VariantNode> {
	private disposables: vscode.Disposable[] = [];
	private tree: vscode.TreeView<VariantNode>;
	private files: ShaderFile[] = [];
	private databases: VariantDatabase[] = [];
	private _activeVariant: ShaderVariant | undefined;

	private entryPointDecoration = vscode.window.createTextEditorDecorationType({
		border: '1px solid',
		borderColor: new vscode.ThemeColor('focusBorder'),
		overviewRulerColor: new vscode.ThemeColor('focusBorder'),
		overviewRulerLane: vscode.OverviewRulerLane.Full
	});

	private _onDidChangeTreeData = new vscode.EventEmitter<void>();
	readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

	private _onDidChangeActiveVariant = new vscode.EventEmitter<void>();
	readonly onDidChangeActiveVariant = this._onDidChangeActiveVariant.event;

	constructor(private context: vscode.ExtensionContext, private client: ShaderClient) {
		this.tree = vscode.window.createTreeView('shader-validator.variants', {
			treeDataProvider: this,
			showCollapseAll: true,
			manageCheckboxStateManually: true
		});

		this.disposables.push(
			this.tree,
			this.entryPointDecoration,
			this._onDidChangeTreeData,
			this._onDidChangeActiveVariant,
			this.tree.onDidChangeCheckboxState(e => this.onCheckboxChanged(e)),
			client.onDidStart(() => this.sendActiveVariant()),
			vscode.window.onDidChangeVisibleTextEditors(() => this.updateDecorations()),
			vscode.commands.registerCommand('shader-validator.addVariant', () => this.addVariantForActiveShader()),
			vscode.commands.registerCommand('shader-validator.addVariantAtCursor', () => this.addVariantAtCursor()),
			vscode.commands.registerCommand('shader-validator.clearActiveVariant', () => this.setActiveVariant(undefined)),
			vscode.commands.registerCommand('shader-validator.loadVariants', () => this.pickDatabase()),
			vscode.commands.registerCommand('shader-validator.goToVariant', (variant: ShaderVariant) => this.goToVariant(variant)),
			vscode.commands.registerCommand('shader-validator.compileVariant', (variant: ShaderVariant) => this.runWithVariant(variant, 'shader-validator.compile')),
			vscode.commands.registerCommand('shader-validator.disassembleVariant', (variant: ShaderVariant) => this.runWithVariant(variant, 'shader-validator.disassemble')),
			vscode.commands.registerCommand('shader-validator.addItem', (node: VariantNode) => this.addItem(node)),
			vscode.commands.registerCommand('shader-validator.editItem', (node: VariantNode) => this.editItem(node)),
			vscode.commands.registerCommand('shader-validator.deleteItem', (node: VariantNode) => this.deleteItem(node))
		);

		this.load();
	}

	get activeVariant(): ShaderVariant | undefined {
		return this._activeVariant;
	}

	private async load() {
		const state = this.context.workspaceState.get<SavedState>(stateKey);
		if (!state) {
			return;
		}

		for (const file of state.files) {
			this.files.push(loadFile(file, vscode.Uri.parse(file.uri)));
		}
		for (const uri of state.databases) {
			await this.addDatabase(vscode.Uri.parse(uri));
		}
		this._onDidChangeTreeData.fire();

		if (state.active) {
			this._activeVariant = this.findVariant(state.active);
			await this.sendActiveVariant();
		}
	}

	private async save() {
		const state: SavedState = {
			files: this.files.map(toSavedFile),
			databases: this.databases.map(database => database.uri.toString()),
			active: this.getSavedActive()
		};
		await this.context.workspaceState.update(stateKey, state);
	}

	private getSavedActive(): SavedActiveVariant | undefined {
		const variant = this._activeVariant;
		if (!variant) {
			return undefined;
		}

		const file = variant.parent;
		return {
			database: file.parent?.uri.toString(),
			file: file.uri.toString(),
			name: variant.name,
			index: file.variants.indexOf(variant)
		};
	}

	private findVariant(saved: SavedActiveVariant): ShaderVariant | undefined {
		let files = this.files;
		if (saved.database) {
			const database = this.databases.find(database => database.uri.toString() === saved.database);
			files = database?.files ?? [];
		}

		const file = files.find(file => file.uri.toString() === saved.file);
		if (!file) {
			return undefined;
		}

		const variant = file.variants[saved.index];
		if (variant?.name === saved.name) {
			return variant;
		}
		return file.variants.find(variant => variant.name === saved.name);
	}

	private async pickDatabase() {
		const uris = await vscode.window.showOpenDialog({
			title: vscode.l10n.t("Load Variants from File"),
			filters: { JSON: ['json'] }
		});
		const uri = uris?.[0];
		if (!uri || this.databases.some(database => isSameUri(database.uri, uri))) {
			return;
		}

		await this.addDatabase(uri);
		await this.save();
	}

	private async addDatabase(uri: vscode.Uri) {
		const folder = vscode.Uri.joinPath(uri, '..');
		const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, path.posix.basename(uri.path)));

		const database = new VariantDatabase(uri, watcher);
		watcher.onDidCreate(() => this.loadDatabase(database));
		watcher.onDidChange(() => this.loadDatabase(database));

		this.databases.push(database);
		await this.loadDatabase(database);
	}

	private async loadDatabase(database: VariantDatabase) {
		const isActive = this._activeVariant?.parent.parent === database;
		const active = this.getSavedActive();

		try {
			const content = await vscode.workspace.fs.readFile(database.uri);
			const files: SavedFile[] = JSON.parse(new TextDecoder().decode(content));
			database.files = files.map(file => loadFile(file, this.getShaderUri(file.uri), database));
		} catch (error) {
			database.files = [];
			vscode.window.showErrorMessage(vscode.l10n.t("Can't load {0}: {1}", vscode.workspace.asRelativePath(database.uri), error.message));
		}
		this._onDidChangeTreeData.fire();

		if (isActive && active) {
			await this.setActiveVariant(this.findVariant(active));
		}
	}

	private getShaderUri(shaderPath: string): vscode.Uri {
		const folder = vscode.workspace.workspaceFolders?.[0];
		if (!folder || path.isAbsolute(shaderPath)) {
			return vscode.Uri.file(shaderPath);
		}
		return vscode.Uri.joinPath(folder.uri, shaderPath);
	}

	private onCheckboxChanged(e: vscode.TreeCheckboxChangeEvent<VariantNode>) {
		for (const [node, state] of e.items) {
			if (node.kind === 'variant') {
				const isChecked = state === vscode.TreeItemCheckboxState.Checked;
				this.setActiveVariant(isChecked ? node : undefined);
			}
		}
	}

	private async setActiveVariant(variant: ShaderVariant | undefined) {
		this._activeVariant = variant;
		this._onDidChangeTreeData.fire();
		await this.save();
		await this.sendActiveVariant();
	}

	private async sendActiveVariant() {
		const variant = this._activeVariant;
		const serverVariant = variant ? await this.getServerVariant(variant) : null;
		if (variant !== this._activeVariant) {
			return;
		}

		await this.client.setVariant(serverVariant);
		this._onDidChangeActiveVariant.fire();
		await this.updateDecorations();
	}

	private async getServerVariant(variant: ShaderVariant): Promise<ServerVariant | null> {
		let document: vscode.TextDocument;
		try {
			document = await vscode.workspace.openTextDocument(variant.parent.uri);
		} catch (error) {
			vscode.window.showWarningMessage(vscode.l10n.t("Can't use variant {0}: {1}", variant.name, error.message));
			return null;
		}

		const shadingLanguage = shadingLanguages[document.languageId];
		if (!shadingLanguage) {
			return null;
		}

		const stage = variant.stage.value;
		return {
			uri: document.uri.toString(),
			shadingLanguage,
			entryPoint: variant.name,
			stage: stage === 'auto' ? null : stage,
			defines: variant.defines.toRecord(),
			includes: variant.includes.items.map(include => resolveVariables(include.path))
		};
	}

	private async onNodeChanged(node: VariantNode) {
		const variant = getVariant(node);
		if (variant && variant === this._activeVariant) {
			await this.setActiveVariant(variant);
			return;
		}

		this._onDidChangeTreeData.fire();
		await this.save();
	}

	private async addItem(node: VariantNode) {
		switch (node.kind) {
			case 'file': return this.addVariant(node);
			case 'defines': return this.addDefine(node);
			case 'includes': return this.addInclude(node);
		}
	}

	private async addDefine(defines: VariantDefines) {
		const define = await askDefine();
		if (define) {
			defines.add(define.name, define.value);
			await this.onNodeChanged(defines);
		}
	}

	private async addInclude(includes: VariantIncludes) {
		const include = await askInclude();
		if (include) {
			includes.add(include);
			await this.onNodeChanged(includes);
		}
	}

	private async editItem(node: VariantNode) {
		if (node.kind === 'variant') {
			const name = await askEntryPoint(node.name);
			if (!name) {
				return;
			}
			node.name = name;
		} else if (node.kind === 'stage') {
			const stage = await askStage();
			if (!stage) {
				return;
			}
			node.value = stage;
		} else if (node.kind === 'include') {
			const include = await askInclude(node.path);
			if (!include) {
				return;
			}
			node.path = include;
		} else if (node.kind === 'define') {
			const define = await askDefine(node);
			if (!define) {
				return;
			}
			node.name = define.name;
			node.value = define.value;
		}

		await this.onNodeChanged(node);
	}

	private async deleteItem(node: VariantNode) {
		switch (node.kind) {
			case 'database':
				node.watcher.dispose();
				removeItem(this.databases, node);
				break;
			case 'file':
				removeItem(this.files, node);
				break;
			case 'variant':
				removeItem(node.parent.variants, node);
				if (node.parent.variants.length === 0) {
					removeItem(this.files, node.parent);
				}
				break;
			case 'define':
				removeItem(node.parent.items, node);
				break;
			case 'include':
				removeItem(node.parent.items, node);
				break;
		}

		const active = this._activeVariant;
		if (active && (node === active || node === active.parent || node === active.parent.parent)) {
			await this.setActiveVariant(undefined);
		} else {
			await this.onNodeChanged(node);
		}
	}

	private getOrCreateFile(uri: vscode.Uri): ShaderFile {
		return this.files.find(file => isSameUri(file.uri, uri)) ?? new ShaderFile(uri);
	}

	private async addVariantForActiveShader() {
		const shader = getActiveShader();
		if (shader) {
			await this.addVariant(this.getOrCreateFile(shader.uri));
		}
	}

	private async addVariant(file: ShaderFile) {
		const name = await askEntryPoint();
		if (!name) {
			return;
		}
		const stage = await askStage();
		if (!stage) {
			return;
		}

		await this.insertVariant(new ShaderVariant(file, name, stage));
	}

	private async addVariantAtCursor() {
		const editor = vscode.window.activeTextEditor;
		if (!editor || !isShader(editor.document)) {
			return;
		}

		const uri = editor.document.uri;
		const position = editor.selection.active;
		let defines: Define[];
		try {
			defines = await this.client.getRequiredDefines(uri, position);
		} catch (error) {
			vscode.window.showErrorMessage(vscode.l10n.t("Can't add variant: {0}", error.message));
			return;
		}

		const functions = await this.client.getFunctions(editor.document);
		const current = functions.find(symbol => symbol.range.contains(position));
		const name = current ? current.name : await askEntryPoint();
		if (!name) {
			return;
		}

		const variant = new ShaderVariant(this.getOrCreateFile(uri), name);
		for (const define of defines) {
			variant.defines.add(define.name, define.value);
		}
		await this.insertVariant(variant);
	}

	private async insertVariant(variant: ShaderVariant) {
		const file = variant.parent;
		file.variants.push(variant);
		if (!this.files.includes(file)) {
			this.files.push(file);
		}

		await this.setActiveVariant(variant);
		await this.tree.reveal(variant, { select: true, focus: false, expand: true });
	}

	private async goToVariant(variant: ShaderVariant) {
		const editor = await vscode.window.showTextDocument(variant.parent.uri);
		const functions = await this.client.getFunctions(editor.document);
		const entryPoint = functions.find(symbol => symbol.name === variant.name);
		if (!entryPoint) {
			return;
		}

		const range = entryPoint.selectionRange;
		editor.selection = new vscode.Selection(range.start, range.start);
		editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
	}

	private async runWithVariant(variant: ShaderVariant, command: string) {
		await vscode.window.showTextDocument(variant.parent.uri);
		if (variant !== this._activeVariant) {
			await this.setActiveVariant(variant);
		}
		await vscode.commands.executeCommand(command);
	}

	private async updateDecorations() {
		const variant = this._activeVariant;
		for (const editor of vscode.window.visibleTextEditors) {
			if (!isShader(editor.document)) {
				continue;
			}

			const ranges: vscode.Range[] = [];
			if (variant && isSameUri(editor.document.uri, variant.parent.uri)) {
				for (const symbol of await this.client.getFunctions(editor.document)) {
					if (symbol.name === variant.name) {
						ranges.push(symbol.selectionRange);
					}
				}
			}
			editor.setDecorations(this.entryPointDecoration, ranges);
		}
	}

	getParent(node: VariantNode): VariantNode | undefined {
		return node.kind === 'database' ? undefined : node.parent;
	}

	getChildren(node?: VariantNode): VariantNode[] {
		if (!node) {
			return [...this.databases, ...this.files];
		}

		switch (node.kind) {
			case 'database': return node.files;
			case 'file': return node.variants;
			case 'variant': return [node.stage, node.defines, node.includes];
			case 'defines': return node.items;
			case 'includes': return node.items;
			default: return [];
		}
	}

	getTreeItem(node: VariantNode): vscode.TreeItem {
		const item = this.createItem(node);
		if (node.kind === 'database' || !isShared(node)) {
			item.contextValue = node.kind;
		} else if (node.kind === 'variant') {
			item.contextValue = 'sharedVariant';
		}
		return item;
	}

	private createItem(node: VariantNode): vscode.TreeItem {
		switch (node.kind) {
			case 'database':
			case 'file':
				return createFileItem(node.uri, vscode.TreeItemCollapsibleState.Expanded);
			case 'variant':
				return this.createVariantItem(node);
			case 'stage': {
				const item = new vscode.TreeItem(vscode.l10n.t("Stage"));
				item.description = stageNames[node.value];
				item.iconPath = new vscode.ThemeIcon('layers');
				return item;
			}
			case 'defines':
				return this.createGroupItem(node, vscode.l10n.t("Macros"), 'symbol-constant');
			case 'includes':
				return this.createGroupItem(node, vscode.l10n.t("Include Paths"), 'folder-library');
			case 'define': {
				const item = new vscode.TreeItem(node.name);
				item.description = node.value;
				return item;
			}
			case 'include': {
				const item = new vscode.TreeItem(node.path);
				item.tooltip = resolveVariables(node.path);
				return item;
			}
		}
	}

	private createVariantItem(variant: ShaderVariant): vscode.TreeItem {
		const item = new vscode.TreeItem(variant.name, vscode.TreeItemCollapsibleState.Collapsed);
		item.command = { command: 'shader-validator.goToVariant', title: vscode.l10n.t("Go to Variant"), arguments: [variant] };

		const isActive = variant === this._activeVariant;
		item.checkboxState = {
			state: isActive ? vscode.TreeItemCheckboxState.Checked : vscode.TreeItemCheckboxState.Unchecked,
			tooltip: vscode.l10n.t("Use this variant")
		};

		const details = variant.defines.items.map(define => define.name);
		if (variant.stage.value !== 'auto') {
			details.unshift(stageNames[variant.stage.value]);
		}
		item.description = details.join(', ');

		return item;
	}

	private createGroupItem(node: VariantDefines | VariantIncludes, label: string, icon: string): vscode.TreeItem {
		const item = new vscode.TreeItem(label);
		item.iconPath = new vscode.ThemeIcon(icon);
		if (node.items.length > 0) {
			item.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
		}
		return item;
	}

	dispose() {
		for (const database of this.databases) {
			database.watcher.dispose();
		}
		vscode.Disposable.from(...this.disposables).dispose();
	}
}
