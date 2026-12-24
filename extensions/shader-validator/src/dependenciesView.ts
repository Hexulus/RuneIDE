/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ShaderClient } from './client';
import { isShader } from './configuration';
import { DependencyNode } from './protocol';
import { createFileItem, isSameUri } from './util';
import { VariantsView } from './variantsView';

const pinnedKey = 'shader-validator.dependenciesPinned';

class Dependency {
	includes: Dependency[] = [];
	isRecursive = false;

	constructor(public uri: vscode.Uri) { }

	hasFile(uri: vscode.Uri): boolean {
		return isSameUri(this.uri, uri) || this.includes.some(include => include.hasFile(uri));
	}
}

function createDependency(node: DependencyNode, parents: string[] = []): Dependency {
	const dependency = new Dependency(vscode.Uri.parse(node.uri));
	if (parents.includes(node.uri)) {
		dependency.isRecursive = true;
		return dependency;
	}

	for (const include of node.includes) {
		dependency.includes.push(createDependency(include, [...parents, node.uri]));
	}
	return dependency;
}

export class DependenciesView implements vscode.TreeDataProvider<Dependency> {
	private disposables: vscode.Disposable[] = [];
	private tree: vscode.TreeView<Dependency>;
	private root: Dependency | undefined;
	private currentFile: vscode.Uri | undefined;
	private isPinned: boolean;

	private refreshTimer: ReturnType<typeof setTimeout> | undefined;
	private refreshCount = 0;

	private _onDidChangeTreeData = new vscode.EventEmitter<void>();
	readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

	constructor(private context: vscode.ExtensionContext, private client: ShaderClient, private variants: VariantsView) {
		this.isPinned = context.workspaceState.get(pinnedKey, false);
		vscode.commands.executeCommand('setContext', pinnedKey, this.isPinned);

		this.tree = vscode.window.createTreeView('shader-validator.dependencies', { treeDataProvider: this });
		this.disposables.push(
			this.tree,
			this._onDidChangeTreeData,
			this.tree.onDidChangeVisibility(() => this.refresh()),
			client.onDidStart(() => this.refresh()),
			variants.onDidChangeActiveVariant(() => this.refresh()),
			vscode.window.onDidChangeActiveTextEditor(editor => this.setCurrentFile(editor)),
			vscode.workspace.onDidChangeTextDocument(e => {
				if (e.contentChanges.length > 0 && this.root?.hasFile(e.document.uri)) {
					this.refreshSoon();
				}
			}),
			vscode.workspace.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration('shader-validator')) {
					this.refreshSoon();
				}
			}),
			vscode.commands.registerCommand('shader-validator.refreshDependencies', () => this.refresh()),
			vscode.commands.registerCommand('shader-validator.pinDependencies', () => this.setPinned(true)),
			vscode.commands.registerCommand('shader-validator.unpinDependencies', () => this.setPinned(false))
		);

		this.setCurrentFile(vscode.window.activeTextEditor);
	}

	private setCurrentFile(editor: vscode.TextEditor | undefined) {
		// the output view counts as an editor too
		if (editor?.document.uri.scheme !== 'file') {
			return;
		}

		this.currentFile = isShader(editor.document) ? editor.document.uri : undefined;
		this.refresh();
	}

	private async setPinned(isPinned: boolean) {
		this.isPinned = isPinned;
		vscode.commands.executeCommand('setContext', pinnedKey, isPinned);
		await this.context.workspaceState.update(pinnedKey, isPinned);
		await this.refresh();
	}

	private refreshSoon() {
		clearTimeout(this.refreshTimer);
		this.refreshTimer = setTimeout(() => this.refresh(), 500);
	}

	private async refresh() {
		if (!this.tree.visible) {
			return;
		}

		const uri = this.isPinned ? this.variants.activeVariant?.parent.uri : this.currentFile;
		let root: Dependency | undefined;
		let message: string | undefined;

		const count = ++this.refreshCount;
		if (uri && this.client.isRunning) {
			try {
				root = createDependency(await this.client.getDependencies(uri));
			} catch (error) {
				message = vscode.l10n.t("Can't load includes: {0}", error.message);
			}
		} else if (this.isPinned && !uri) {
			message = vscode.l10n.t("No active variant");
		}

		if (count !== this.refreshCount) {
			return;
		}

		this.root = root;
		this.tree.message = message;
		this._onDidChangeTreeData.fire();
	}

	getChildren(dependency?: Dependency): Dependency[] {
		if (dependency) {
			return dependency.includes;
		}
		return this.root ? [this.root] : [];
	}

	getTreeItem(dependency: Dependency): vscode.TreeItem {
		let state = vscode.TreeItemCollapsibleState.None;
		if (dependency.includes.length > 0) {
			state = dependency === this.root ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
		}

		const item = createFileItem(dependency.uri, state);
		item.command = { command: 'vscode.open', title: vscode.l10n.t("Open File"), arguments: [dependency.uri] };
		if (dependency.isRecursive) {
			item.description = vscode.l10n.t("already included");
		}
		return item;
	}

	dispose() {
		clearTimeout(this.refreshTimer);
		vscode.Disposable.from(...this.disposables).dispose();
	}
}
