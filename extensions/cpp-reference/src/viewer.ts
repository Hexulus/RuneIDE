/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { Docs } from './docs';

export const viewType = 'cppReference';

interface Location {
	page: string;
	anchor: string;
	scroll: number;
}

interface Message {
	link?: string;
	scroll?: number;
}

export class Viewer implements vscode.WebviewPanelSerializer<Location> {
	private panel: vscode.WebviewPanel | undefined;
	private history: Location[] = [];
	private index = -1;

	constructor(private extensionUri: vscode.Uri, private docs: Docs) { }

	dispose() {
		this.panel?.dispose();
	}

	async open(link: string) {
		const [page, anchor = ''] = link.split('#');
		await this.show({ page, anchor, scroll: 0 });
		this.panel?.reveal();
	}

	async back() {
		await this.move(-1);
	}

	async forward() {
		await this.move(1);
	}

	async deserializeWebviewPanel(panel: vscode.WebviewPanel, state: Location | undefined) {
		this.setPanel(panel);
		await this.show(state ?? { page: 'index', anchor: '', scroll: 0 });
	}

	private async show(location: Location) {
		const content = await this.docs.getPage(location.page);
		if (!content) {
			await vscode.env.openExternal(vscode.Uri.parse(`https://en.cppreference.com/w/${location.page}`));
			return;
		}

		this.index++;
		this.history = this.history.slice(0, this.index);
		this.history.push(location);
		this.render(location, content);
	}

	private async move(offset: number) {
		const location = this.history[this.index + offset];
		if (!location) {
			return;
		}

		const content = await this.docs.getPage(location.page);
		if (content) {
			this.index += offset;
			this.render(location, content);
		}
	}

	private render(location: Location, content: string) {
		const panel = this.panel ?? this.createPanel();
		panel.webview.html = this.getHtml(panel.webview, location, content);
		this.updateButtons();
	}

	private createPanel(): vscode.WebviewPanel {
		const panel = vscode.window.createWebviewPanel(
			viewType,
			vscode.l10n.t("C++ Reference"),
			vscode.ViewColumn.Beside,
			{ enableFindWidget: true, retainContextWhenHidden: true }
		);
		this.setPanel(panel);
		return panel;
	}

	private setPanel(panel: vscode.WebviewPanel) {
		this.panel?.dispose();
		this.panel = panel;

		panel.webview.options = {
			enableScripts: true,
			localResourceRoots: [
				vscode.Uri.joinPath(this.extensionUri, 'preview-out'),
				vscode.Uri.joinPath(this.extensionUri, 'docs', 'images')
			]
		};

		panel.webview.onDidReceiveMessage((message: Message) => this.onMessage(message));
		panel.onDidDispose(() => {
			this.panel = undefined;
			this.history = [];
			this.index = -1;
			this.updateButtons();
		});
	}

	private async onMessage(message: Message) {
		if (message.scroll !== undefined) {
			this.history[this.index].scroll = message.scroll;
		}
		if (message.link) {
			await this.open(message.link);
		}
	}

	private updateButtons() {
		vscode.commands.executeCommand('setContext', 'cppReference.canGoBack', this.index > 0);
		vscode.commands.executeCommand('setContext', 'cppReference.canGoForward', this.index < this.history.length - 1);
	}

	private getHtml(webview: vscode.Webview, location: Location, content: string): string {
		const style = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'preview-out', 'index.css'));
		const script = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'preview-out', 'index.js'));
		const images = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'docs', 'images'));

		const source = webview.cspSource;
		const data = encodeURIComponent(JSON.stringify(location));

		return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${source}; style-src ${source} 'unsafe-inline'; script-src ${source};">
	<link rel="stylesheet" href="${style}">
</head>
<body data-location="${data}">
${content.replaceAll('src="images/', `src="${images}/`)}
<script type="module" src="${script}"></script>
</body>
</html>`;
	}
}
