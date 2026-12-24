/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { DidChangeConfigurationNotification, DocumentSymbol, DocumentSymbolRequest, LanguageClient, LanguageClientOptions, State, SymbolKind, vsdiag } from 'vscode-languageclient/node';
import { getEnabledLanguages, getServerConfig } from './configuration';
import { compileRequest, CompileResult, Define, DependencyNode, dependencyRequest, requiredDefinesRequest, ServerVariant, variantNotification } from './protocol';

const serverName = process.platform === 'win32' ? 'shader-language-server.exe' : 'shader-language-server';

const restartSettings = [
	'shader-validator.hlsl.enabled',
	'shader-validator.glsl.enabled',
	'shader-validator.wgsl.enabled'
];

export class ShaderClient {
	private disposables: vscode.Disposable[] = [];
	private log: vscode.LogOutputChannel;
	private status: vscode.LanguageStatusItem;
	private serverPath: string;

	private client: LanguageClient | undefined;
	private restarting = Promise.resolve();

	private _onDidStart = new vscode.EventEmitter<void>();
	readonly onDidStart = this._onDidStart.event;

	constructor(context: vscode.ExtensionContext) {
		this.serverPath = context.asAbsolutePath(path.join('bin', serverName));
		this.log = vscode.window.createOutputChannel(vscode.l10n.t("Shader Language Server"), { log: true });
		this.status = vscode.languages.createLanguageStatusItem('shader-validator.status', []);
		this.status.name = vscode.l10n.t("Shader Validator");

		this.disposables.push(
			this.log,
			this.status,
			this._onDidStart,
			vscode.commands.registerCommand('shader-validator.restartServer', () => this.restart()),
			vscode.commands.registerCommand('shader-validator.showLogs', () => this.log.show()),
			vscode.workspace.onDidGrantWorkspaceTrust(() => this.restart()),
			vscode.workspace.onDidChangeConfiguration(e => this.onConfigChanged(e))
		);
	}

	get isRunning(): boolean {
		return this.client?.state === State.Running;
	}

	restart(): Promise<void> {
		this.restarting = this.restarting.then(async () => {
			try {
				await this.stop();
				await this.start();
			} catch (error) {
				this.log.error(error);
				this.setStatus(vscode.l10n.t("Shader server failed to start"), vscode.LanguageStatusSeverity.Error);
			}
		});
		return this.restarting;
	}

	private async start() {
		const languages = getEnabledLanguages();
		const selector = languages.map(language => ({ language, scheme: 'file' }));
		this.status.selector = selector;
		if (languages.length === 0) {
			return;
		}

		if (!vscode.workspace.isTrusted) {
			this.setStatus(vscode.l10n.t("Shader checks are off in Restricted Mode"), vscode.LanguageStatusSeverity.Warning);
			return;
		}

		try {
			await fs.access(this.serverPath);
		} catch {
			this.log.error(`Missing ${this.serverPath}, run build/server.mts`);
			this.setStatus(vscode.l10n.t("Shader server missing"), vscode.LanguageStatusSeverity.Error);
			return;
		}

		const options: LanguageClientOptions = {
			documentSelector: selector,
			outputChannel: this.log,
			middleware: {
				// already pushed by the server, pulling them too shows duplicates
				provideDiagnostics: () => ({ kind: vsdiag.DocumentDiagnosticReportKind.full, items: [] }),
				workspace: {
					configuration: () => [getServerConfig()]
				}
			}
		};
		const client = new LanguageClient('shader-validator', vscode.l10n.t("Shader Language Server"), async () => this.spawnServer(languages), options);
		client.onDidChangeState(e => {
			if (client === this.client) {
				this.onStateChanged(e.newState);
			}
		});

		this.client = client;
		await client.start();
	}

	private async stop() {
		const client = this.client;
		this.client = undefined;
		try {
			await client?.dispose();
		} catch (error) {
			this.log.error(error);
		}
	}

	private spawnServer(languages: string[]) {
		const args = ['--config', JSON.stringify(getServerConfig())];
		for (const language of languages) {
			args.push(`--${language}`);
		}

		const logLevel = this.getServerLogLevel();
		const folder = vscode.workspace.workspaceFolders?.find(folder => folder.uri.scheme === 'file');
		return spawn(this.serverPath, args, {
			// relative include paths start here
			cwd: folder ? folder.uri.fsPath : path.dirname(this.serverPath),
			env: { ...process.env, RUST_LOG: `shader_language_server=${logLevel},shader_sense=${logLevel}` },
			windowsHide: true
		});
	}

	private getServerLogLevel() {
		switch (this.log.logLevel) {
			case vscode.LogLevel.Trace: return 'trace';
			case vscode.LogLevel.Debug: return 'info';
			default: return 'error';
		}
	}

	private onStateChanged(state: State) {
		this.status.busy = state === State.Starting;
		if (state === State.Running) {
			this.setStatus(vscode.l10n.t("Shader server running"));
			this._onDidStart.fire();
		} else if (state === State.Stopped) {
			this.setStatus(vscode.l10n.t("Shader server stopped"), vscode.LanguageStatusSeverity.Error);
		}
	}

	private async onConfigChanged(e: vscode.ConfigurationChangeEvent) {
		if (restartSettings.some(setting => e.affectsConfiguration(setting))) {
			await this.restart();
			return;
		}

		if (this.isRunning && e.affectsConfiguration('shader-validator')) {
			// the server pulls the settings itself
			await this.client!.sendNotification(DidChangeConfigurationNotification.type, { settings: null });
		}
	}

	private setStatus(text: string, severity = vscode.LanguageStatusSeverity.Information) {
		this.status.text = text;
		this.status.severity = severity;
		if (severity === vscode.LanguageStatusSeverity.Error) {
			this.status.command = { command: 'shader-validator.showLogs', title: vscode.l10n.t("Show Logs") };
		} else {
			this.status.command = { command: 'shader-validator.restartServer', title: vscode.l10n.t("Restart") };
		}
	}

	private getRunningClient(): LanguageClient {
		if (!this.client || !this.isRunning) {
			throw new Error(vscode.l10n.t("Shader server isn't running"));
		}
		return this.client;
	}

	async compile(uri: vscode.Uri, disassemble: boolean): Promise<CompileResult> {
		return this.getRunningClient().sendRequest(compileRequest, { uri: uri.toString(), disassemble });
	}

	async getDependencies(uri: vscode.Uri): Promise<DependencyNode> {
		return this.getRunningClient().sendRequest(dependencyRequest, { uri: uri.toString() });
	}

	async getRequiredDefines(uri: vscode.Uri, position: vscode.Position): Promise<Define[]> {
		return this.getRunningClient().sendRequest(requiredDefinesRequest, { textDocument: { uri: uri.toString() }, position });
	}

	async setVariant(variant: ServerVariant | null): Promise<void> {
		if (this.isRunning) {
			await this.client!.sendNotification(variantNotification, { shaderVariant: variant });
		}
	}

	async getFunctions(document: vscode.TextDocument): Promise<vscode.DocumentSymbol[]> {
		if (!this.client || !this.isRunning) {
			return [];
		}

		const client = this.client;
		try {
			const symbols = await client.sendRequest(DocumentSymbolRequest.type, { textDocument: { uri: document.uri.toString() } });
			const functions = (symbols as DocumentSymbol[] ?? []).filter(symbol => symbol.kind === SymbolKind.Function);
			return await client.protocol2CodeConverter.asDocumentSymbols(functions);
		} catch (error) {
			this.log.error(error);
			return [];
		}
	}

	dispose() {
		this.stop();
		vscode.Disposable.from(...this.disposables).dispose();
	}
}
