/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { distinct } from '../../../../base/common/arrays.js';
import { DeferredPromise, ThrottledDelayer, timeout } from '../../../../base/common/async.js';
import { IDefaultAccount, IDefaultAccountAuthenticationProvider } from '../../../../base/common/defaultAccount.js';
import { getErrorMessage } from '../../../../base/common/errors.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { equals } from '../../../../base/common/objects.js';
import { isWeb } from '../../../../base/common/platform.js';
import { IDefaultAccountService } from '../../../../platform/defaultAccount/common/defaultAccount.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IAuthenticationAccessService } from '../../authentication/browser/authenticationAccessService.js';
import { IAuthenticationUsageService } from '../../authentication/browser/authenticationUsageService.js';
import { AuthenticationSession, IAuthenticationService } from '../../authentication/common/authentication.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';

const DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER: IDefaultAccountAuthenticationProvider = { id: 'github', name: 'GitHub' };

/** A session matches when it has all scopes of one of these sets; sign-in requests the first. */
const DEFAULT_ACCOUNT_SCOPES: readonly (readonly string[])[] = [['read:user', 'user:email', 'repo', 'workflow'], ['user:email'], ['read:user']];

type DefaultAccountStatusTelemetry = {
	status: string;
	initial: boolean;
};

type DefaultAccountStatusTelemetryClassification = {
	owner: 'sandy081';
	comment: 'Log default account availability status';
	status: { classification: 'SystemMetaData'; purpose: 'PerformanceAndHealth'; comment: 'Indicates whether default account is available or not.' };
	initial: { classification: 'SystemMetaData'; purpose: 'PerformanceAndHealth'; comment: 'Indicates whether this is the initial status report.' };
};

/**
 * Has no dependencies, so that the services authentication depends on, such as extensions, can use it.
 * {@link DefaultAccountProvider} does the work once startup sets it.
 */
export class DefaultAccountService extends Disposable implements IDefaultAccountService {
	declare _serviceBrand: undefined;

	private provider: DefaultAccountProvider | undefined;
	private readonly whenProvider = new DeferredPromise<DefaultAccountProvider>();

	private readonly _onDidChangeDefaultAccount = this._register(new Emitter<IDefaultAccount | null>());
	readonly onDidChangeDefaultAccount = this._onDidChangeDefaultAccount.event;

	get currentDefaultAccount(): IDefaultAccount | null { return this.provider?.currentDefaultAccount ?? null; }

	setProvider(provider: DefaultAccountProvider): void {
		if (this.provider) {
			throw new Error('Default account provider is already set');
		}
		this.provider = provider;
		this._register(provider.onDidChangeDefaultAccount(account => this._onDidChangeDefaultAccount.fire(account)));
		this.whenProvider.complete(provider);
	}

	async getDefaultAccount(): Promise<IDefaultAccount | null> {
		return (await this.whenProvider.p).getDefaultAccount();
	}

	getDefaultAccountAuthenticationProvider(): IDefaultAccountAuthenticationProvider {
		return DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER;
	}

	async signIn(options?: { additionalScopes?: readonly string[];[key: string]: unknown }): Promise<IDefaultAccount | null> {
		return (await this.whenProvider.p).signIn(options);
	}

	async signOut(): Promise<void> {
		return (await this.whenProvider.p).signOut();
	}
}

export class DefaultAccountProvider extends Disposable {

	private defaultAccount: IDefaultAccount | null = null;
	get currentDefaultAccount(): IDefaultAccount | null { return this.defaultAccount; }

	private readonly _onDidChangeDefaultAccount = this._register(new Emitter<IDefaultAccount | null>());
	readonly onDidChangeDefaultAccount = this._onDidChangeDefaultAccount.event;

	private readonly initPromise: Promise<void>;
	private readonly updateThrottler = this._register(new ThrottledDelayer(100));

	constructor(
		@IAuthenticationService private readonly authenticationService: IAuthenticationService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
		@IExtensionService private readonly extensionService: IExtensionService,
		@ILogService private readonly logService: ILogService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
		@IAuthenticationUsageService private readonly authenticationUsageService: IAuthenticationUsageService,
		@IAuthenticationAccessService private readonly authenticationAccessService: IAuthenticationAccessService,
	) {
		super();
		this.initPromise = this.init()
			.finally(() => {
				this.telemetryService.publicLog2<DefaultAccountStatusTelemetry, DefaultAccountStatusTelemetryClassification>('defaultaccount:status', { status: this.defaultAccount ? 'available' : 'unavailable', initial: true });
			});
	}

	async getDefaultAccount(): Promise<IDefaultAccount | null> {
		await this.initPromise;
		return this.defaultAccount;
	}

	private async init(): Promise<void> {
		// Skip initialization for classic web-no-remote (vscode.dev editor)
		if (isWeb && !this.environmentService.remoteAuthority) {
			this.logService.debug('[DefaultAccount] Running in web without remote, skipping initialization');
			return;
		}

		// Wait until the authentication provider is available instead of waiting for all installed
		// extensions to be registered. In desktop remote connections extensions are only registered
		// after the connection is established, so waiting for `whenInstalledExtensionsRegistered`
		// can deadlock initialization.
		await this.whenAuthenticationProviderAvailable();

		this.logService.debug('[DefaultAccount] Starting initialization');
		await this.doUpdateDefaultAccount();
		this.logService.debug('[DefaultAccount] Initialization complete');

		this._register(this.onDidChangeDefaultAccount(account => {
			this.telemetryService.publicLog2<DefaultAccountStatusTelemetry, DefaultAccountStatusTelemetryClassification>('defaultaccount:status', { status: account ? 'available' : 'unavailable', initial: false });
		}));

		this._register(this.authenticationService.onDidChangeSessions(e => {
			if (e.providerId !== DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER.id) {
				return;
			}
			// Providers can atomically replace a session, so only removal-only events represent an immediate sign-out.
			const currentSessionRemoved = this.defaultAccount !== null && (e.event.removed?.some(session => session.id === this.defaultAccount?.sessionId) ?? false);
			const hasReplacementCandidates = !!e.event.added?.length || !!e.event.changed?.length;
			if (currentSessionRemoved && !hasReplacementCandidates) {
				this.setDefaultAccount(null);
			} else {
				this.updateDefaultAccount();
			}
		}));

		this._register(Event.any(this.authenticationService.onDidRegisterAuthenticationProvider, this.authenticationService.onDidUnregisterAuthenticationProvider)(e => {
			if (e.id === DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER.id) {
				this.updateDefaultAccount();
			}
		}));
	}

	private async whenAuthenticationProviderAvailable(): Promise<void> {
		const disposables = new DisposableStore();
		try {
			await new Promise<void>(resolve => {
				if (this.isAuthenticationProviderAvailable()) {
					resolve();
					return;
				}

				// Resolve as soon as the provider is declared or registered, but wait no longer than
				// installed extensions being registered.
				disposables.add(Event.any(this.authenticationService.onDidChangeDeclaredProviders, this.authenticationService.onDidRegisterAuthenticationProvider)(() => {
					if (this.isAuthenticationProviderAvailable()) {
						resolve();
					}
				}));

				// In desktop remote connections extensions are only registered after the connection is
				// established, so activate the provider's extension explicitly.
				if (this.environmentService.remoteAuthority) {
					void this.authenticationService.getSessions(DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER.id, undefined, {}, true);
				}

				this.extensionService.whenInstalledExtensionsRegistered().then(() => resolve(), error => {
					this.logService.error('[DefaultAccount] Error while waiting for installed extensions to be registered', getErrorMessage(error));
					resolve();
				});
			});
		} finally {
			disposables.dispose();
		}
	}

	private isAuthenticationProviderAvailable(): boolean {
		return this.authenticationService.declaredProviders.some(p => p.id === DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER.id)
			|| this.authenticationService.isAuthenticationProviderRegistered(DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER.id);
	}

	private async updateDefaultAccount(): Promise<void> {
		await this.updateThrottler.trigger(() => this.doUpdateDefaultAccount());
	}

	private async doUpdateDefaultAccount(): Promise<void> {
		if (!this.isAuthenticationProviderAvailable()) {
			this.logService.info('[DefaultAccount] Authentication provider is not available.');
			this.setDefaultAccount(null);
			return;
		}
		try {
			const sessions = await this.getMatchingSessions();
			this.setDefaultAccount(sessions.length ? this.toDefaultAccount(sessions[0]) : null);
		} catch (error) {
			// A failed lookup (for example while an extension host restart re-registers the provider) is not a sign-out.
			// Keep the known account; session removals still clear it through onDidChangeSessions.
			this.logService.error('[DefaultAccount] Failed to get the default account', getErrorMessage(error));
		}
	}

	private toDefaultAccount(session: AuthenticationSession): IDefaultAccount {
		return {
			authenticationProvider: DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER,
			accountName: session.account.label,
			sessionId: session.id,
			// Enterprise managed user logins carry an underscore-separated shortcode.
			enterprise: session.account.label.includes('_'),
		};
	}

	private async getMatchingSessions(): Promise<readonly AuthenticationSession[]> {
		for (let attempt = 1; ; attempt++) {
			try {
				const sessions = await this.authenticationService.getSessions(DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER.id, undefined, {}, true);
				return sessions.filter(session => DEFAULT_ACCOUNT_SCOPES.some(scopes => scopes.every(scope => session.scopes.includes(scope))));
			} catch (error) {
				this.logService.warn(`[DefaultAccount] Attempt ${attempt} to get sessions failed:`, getErrorMessage(error));
				if (attempt === 3) {
					throw error;
				}
				await timeout(500);
			}
		}
	}

	private setDefaultAccount(account: IDefaultAccount | null): void {
		if (equals(this.defaultAccount, account)) {
			return;
		}
		this.logService.trace('[DefaultAccount] Updating default account:', account);
		this.defaultAccount = account;
		this._onDidChangeDefaultAccount.fire(account);
	}

	async signIn(options?: { additionalScopes?: readonly string[];[key: string]: unknown }): Promise<IDefaultAccount | null> {
		const { additionalScopes, ...sessionOptions } = options ?? {};
		const scopes = distinct([...DEFAULT_ACCOUNT_SCOPES[0], ...additionalScopes ?? []]);
		await this.authenticationService.createSession(DEFAULT_ACCOUNT_AUTHENTICATION_PROVIDER.id, scopes, sessionOptions);
		await this.updateDefaultAccount();
		return this.defaultAccount;
	}

	async signOut(): Promise<void> {
		const account = this.defaultAccount;
		if (!account) {
			return;
		}
		const providerId = account.authenticationProvider.id;
		const sessions = (await this.authenticationService.getSessions(providerId)).filter(session => session.account.label === account.accountName);
		await Promise.all(sessions.map(session => this.authenticationService.removeSession(providerId, session.id)));
		this.authenticationUsageService.removeAccountUsage(providerId, account.accountName);
		this.authenticationAccessService.removeAllowedExtensions(providerId, account.accountName);
	}
}

class DefaultAccountProviderContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contributions.defaultAccountProvider';

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
		@IDefaultAccountService defaultAccountService: IDefaultAccountService,
	) {
		super();
		if (defaultAccountService instanceof DefaultAccountService) {
			defaultAccountService.setProvider(this._register(instantiationService.createInstance(DefaultAccountProvider)));
		}
	}
}

registerSingleton(IDefaultAccountService, DefaultAccountService, InstantiationType.Eager);
registerWorkbenchContribution2(DefaultAccountProviderContribution.ID, DefaultAccountProviderContribution, WorkbenchPhase.BlockStartup);
