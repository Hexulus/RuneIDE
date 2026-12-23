/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../nls.js';
import { IAction } from '../../../../base/common/actions.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import * as dom from '../../../../base/browser/dom.js';
import { StandardKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { ISelectOptionItem } from '../../../../base/browser/ui/selectBox/selectBox.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IDebugService, IDebugSession, IDebugConfiguration, IConfig, ILaunch, State } from '../common/debug.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { selectBorder, selectBackground, asCssVariable } from '../../../../platform/theme/common/colorRegistry.js';
import { IContextViewService } from '../../../../platform/contextview/browser/contextView.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../platform/workspace/common/workspace.js';
import { Disposable, DisposableStore, IDisposable, dispose, toDisposable } from '../../../../base/common/lifecycle.js';
import { ADD_CONFIGURATION_ID } from './debugCommands.js';
import { BaseActionViewItem, IBaseActionViewItemOptions, SelectActionViewItem } from '../../../../base/browser/ui/actionbar/actionViewItems.js';
import { debugStart } from './debugIcons.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { defaultSelectBoxStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { getDefaultHoverDelegate } from '../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { AccessibilityVerbositySettingId } from '../../accessibility/browser/accessibilityConfiguration.js';
import { AccessibilityCommandId } from '../../accessibility/common/accessibilityCommands.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { hasNativeContextMenu } from '../../../../platform/window/common/window.js';
import { Gesture, EventType as TouchEventType } from '../../../../base/browser/touch.js';
import { ActionWidgetDropdown, IActionWidgetDropdownAction } from '../../../../platform/actionWidget/browser/actionWidgetDropdown.js';
import { IActionWidgetService } from '../../../../platform/actionWidget/browser/actionWidget.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { renderLabelWithIcons } from '../../../../base/browser/ui/iconLabel/iconLabels.js';

interface ILaunchConfigurationOption {
	readonly label: string;
	readonly category: { label: string; order: number } | undefined;
	handler(): Promise<boolean>;
}

/**
 * Dropdown that shows the selected launch configuration and lets the user pick another one.
 * Used by the Run and Debug view and by the run widget in the title bar.
 */
export class LaunchConfigurationDropdown extends Disposable {

	private labelElement: HTMLElement | undefined;
	private options: ILaunchConfigurationOption[] = [];
	private selected = 0;
	private providers: { label: string; type: string; pick: () => Promise<{ launch: ILaunch; config: IConfig } | undefined> }[] = [];

	constructor(
		container: HTMLElement,
		private readonly chevron: ThemeIcon,
		@IDebugService private readonly debugService: IDebugService,
		@IConfigurationService configurationService: IConfigurationService,
		@ICommandService private readonly commandService: ICommandService,
		@IWorkspaceContextService private readonly contextService: IWorkspaceContextService,
		@IActionWidgetService actionWidgetService: IActionWidgetService,
		@IKeybindingService keybindingService: IKeybindingService,
		@ITelemetryService telemetryService: ITelemetryService
	) {
		super();

		const dropdown = this._register(new ActionWidgetDropdown(container, {
			label: nls.localize('debugLaunchConfigurations', 'Debug Launch Configurations'),
			labelRenderer: (el: HTMLElement) => {
				this.labelElement = el;
				el.classList.add('start-debug-action-item-dropdown-label');
				el.tabIndex = -1;
				el.setAttribute('role', 'button');
				el.setAttribute('aria-haspopup', 'true');
				el.setAttribute('aria-expanded', 'false');
				this.renderLabel();
				return null;
			},
			actionProvider: { getActions: () => this.getActions() },
			listOptions: {
				showFilter: true,
				filterPlaceholder: nls.localize('debugLaunchConfigurations.search', "Search configurations"),
				focusFilterOnOpen: true,
			},
		}, actionWidgetService, keybindingService, telemetryService));
		this._register(dropdown.onDidChangeVisibility(visible => {
			this.labelElement?.setAttribute('aria-expanded', String(visible));
		}));

		const manager = this.debugService.getConfigurationManager();
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('launch')) {
				this.updateOptions();
			}
		}));
		this._register(manager.onDidSelectConfiguration(() => this.updateOptions()));

		const updateDynamicConfigs = () => manager.getDynamicProviders().then(providers => {
			if (providers.length !== this.providers.length) {
				this.providers = providers;
				this.updateOptions();
			}
		});
		this._register(manager.onDidChangeConfigurationProviders(updateDynamicConfigs));
		updateDynamicConfigs();
		this.updateOptions();
	}

	/**
	 * The element that opens the dropdown; it takes keyboard focus.
	 */
	get label(): HTMLElement | undefined {
		return this.labelElement;
	}

	private renderLabel(): void {
		if (!this.labelElement) {
			return;
		}
		const currentLabel = this.options[this.selected]?.label
			?? nls.localize('noConfigurations', "No Configurations");
		const labelSpan = dom.$('span.start-debug-action-item-label', undefined, currentLabel);
		const chevron = renderLabelWithIcons(`$(${this.chevron.id})`);
		dom.reset(this.labelElement, labelSpan, ...chevron);
		this.labelElement.title = currentLabel;
		this.labelElement.setAttribute('aria-label', nls.localize('debugLaunchConfigurationsAriaLabel', "Debug Launch Configurations: {0}", currentLabel));
	}

	private getActions(): IActionWidgetDropdownAction[] {
		return this.options.map((option, i) => ({
			id: `debug.config.${i}`,
			label: option.label,
			tooltip: option.label,
			class: undefined,
			enabled: true,
			checked: i === this.selected,
			category: option.category,
			run: async () => {
				// Selection state and label are reconciled by updateOptions(),
				// triggered by manager.onDidSelectConfiguration.
				await option.handler();
			}
		}));
	}

	private updateOptions(): void {
		this.selected = 0;
		this.options = [];
		const manager = this.debugService.getConfigurationManager();
		const inWorkspace = this.contextService.getWorkbenchState() === WorkbenchState.WORKSPACE;
		let lastGroup: string | undefined;
		let groupOrder = 0;

		manager.getAllConfigurations().forEach(({ launch, name, presentation }) => {
			if (lastGroup !== presentation?.group) {
				lastGroup = presentation?.group;
				if (this.options.length) {
					groupOrder++;
				}
			}
			if (name === manager.selectedConfiguration.name && launch === manager.selectedConfiguration.launch) {
				this.selected = this.options.length;
			}

			const label = inWorkspace ? `${name} (${launch.name})` : name;
			this.options.push({
				label,
				category: { label: `configurations-${groupOrder}`, order: groupOrder },
				handler: async () => {
					await manager.selectConfiguration(launch, name);
					return true;
				}
			});
		});

		// Only take 3 elements from the recent dynamic configurations to not clutter the dropdown
		manager.getRecentDynamicConfigurations().slice(0, 3).forEach(({ name, type }) => {
			if (type === manager.selectedConfiguration.type && manager.selectedConfiguration.name === name) {
				this.selected = this.options.length;
			}
			this.options.push({
				label: name,
				category: { label: 'recent-dynamic', order: 100 },
				handler: async () => {
					await manager.selectConfiguration(undefined, name, undefined, { type });
					return true;
				}
			});
		});

		if (this.options.length === 0) {
			this.options.push({ label: nls.localize('noConfigurations', "No Configurations"), category: undefined, handler: async () => false });
		}

		this.providers.forEach(p => {
			this.options.push({
				label: `${p.label}...`,
				category: { label: 'actions', order: 200 },
				handler: async () => {
					const picked = await p.pick();
					if (picked) {
						await manager.selectConfiguration(picked.launch, picked.config.name, picked.config, { type: p.type });
						return true;
					}
					return false;
				}
			});
		});

		manager.getLaunches().filter(l => !l.hidden).forEach(l => {
			const label = inWorkspace ? nls.localize("addConfigTo", "Add Config ({0})...", l.name) : nls.localize('addConfiguration', "Add Configuration...");
			this.options.push({
				label,
				category: { label: 'actions', order: 200 },
				handler: async () => {
					await this.commandService.executeCommand(ADD_CONFIGURATION_ID, l.uri.toString());
					return false;
				}
			});
		});

		this.renderLabel();
	}
}

export class StartDebugActionViewItem extends BaseActionViewItem {

	private container!: HTMLElement;
	private start!: HTMLElement;
	private configurationContainer!: HTMLElement;
	private configuration: LaunchConfigurationDropdown | undefined;
	private toDispose: IDisposable[];

	constructor(
		private context: unknown,
		action: IAction,
		options: IBaseActionViewItemOptions,
		@IDebugService private readonly debugService: IDebugService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IContextViewService _contextViewService: IContextViewService,
		@IKeybindingService private readonly keybindingService: IKeybindingService,
		@IHoverService private readonly hoverService: IHoverService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
	) {
		super(context, action, options);
		this.toDispose = [];
	}

	override render(container: HTMLElement): void {
		this.container = container;
		container.classList.add('start-debug-action-item');
		let titleElement: Element | null = null;
		let isDisposed = false;
		this.toDispose.push(toDisposable(() => {
			isDisposed = true;
			titleElement?.classList.remove('has-start-debug-action-item');
		}));
		queueMicrotask(() => {
			if (!isDisposed) {
				titleElement = container.closest('.part > .title');
				titleElement?.classList.add('has-start-debug-action-item');
			}
		});
		this.start = dom.append(container, dom.$(ThemeIcon.asCSSSelector(debugStart)));
		const title = this.keybindingService.appendKeybinding(this.action.label, this.action.id);
		this.toDispose.push(this.hoverService.setupManagedHover(getDefaultHoverDelegate('mouse'), this.start, title));
		this.start.setAttribute('role', 'button');
		this._setAriaLabel(title);

		this._register(Gesture.addTarget(this.start));
		for (const event of [dom.EventType.CLICK, TouchEventType.Tap]) {
			this.toDispose.push(dom.addDisposableListener(this.start, event, () => {
				this.start.blur();
				if (this.debugService.state !== State.Initializing) {
					this.actionRunner.run(this.action, this.context);
				}
			}));
		}

		this.toDispose.push(dom.addDisposableListener(this.start, dom.EventType.MOUSE_DOWN, (e: MouseEvent) => {
			if (this.action.enabled && e.button === 0) {
				this.start.classList.add('active');
			}
		}));
		this.toDispose.push(dom.addDisposableListener(this.start, dom.EventType.MOUSE_UP, () => {
			this.start.classList.remove('active');
		}));
		this.toDispose.push(dom.addDisposableListener(this.start, dom.EventType.MOUSE_OUT, () => {
			this.start.classList.remove('active');
		}));

		this.toDispose.push(dom.addDisposableListener(this.start, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
			const event = new StandardKeyboardEvent(e);
			if (event.equals(KeyCode.RightArrow)) {
				this.start.tabIndex = -1;
				this.configuration?.label?.focus();
				event.stopPropagation();
			}
		}));

		this.configurationContainer = dom.append(container, dom.$('.configuration'));

		this.configuration = this.instantiationService.createInstance(LaunchConfigurationDropdown, this.configurationContainer, Codicon.chevronDown);
		this.toDispose.push(this.configuration);

		this.toDispose.push(dom.addDisposableListener(this.configurationContainer, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
			const event = new StandardKeyboardEvent(e);
			if (event.equals(KeyCode.LeftArrow)) {
				const label = this.configuration?.label;
				if (label) {
					label.tabIndex = -1;
				}
				this.start.tabIndex = 0;
				this.start.focus();
				event.stopPropagation();
				event.preventDefault();
			}
		}));

		this.container.style.border = `1px solid ${asCssVariable(selectBorder)}`;
		this.configurationContainer.style.borderLeft = `1px solid ${asCssVariable(selectBorder)}`;
		this.container.style.backgroundColor = asCssVariable(selectBackground);
	}

	override setActionContext(context: any): void {
		this.context = context;
	}

	override isEnabled(): boolean {
		return true;
	}

	override focus(fromRight?: boolean): void {
		const label = this.configuration?.label;
		if (fromRight) {
			if (label) {
				label.tabIndex = 0;
				label.focus();
			}
		} else {
			this.start.tabIndex = 0;
			this.start.focus();
		}
	}

	override blur(): void {
		this.start.tabIndex = -1;
		const label = this.configuration?.label;
		if (label) {
			label.tabIndex = -1;
			label.blur();
		}
		this.container.blur();
	}

	override setFocusable(focusable: boolean): void {
		if (focusable) {
			this.start.tabIndex = 0;
		} else {
			this.start.tabIndex = -1;
			const label = this.configuration?.label;
			if (label) {
				label.tabIndex = -1;
			}
		}
	}

	override dispose(): void {
		this.toDispose = dispose(this.toDispose);
		super.dispose();
	}

	private _setAriaLabel(title: string): void {
		let ariaLabel = title;
		let keybinding: string | undefined;
		const verbose = this.configurationService.getValue(AccessibilityVerbositySettingId.Debug);
		if (verbose) {
			keybinding = this.keybindingService.lookupKeybinding(AccessibilityCommandId.OpenAccessibilityHelp, this.contextKeyService)?.getLabel() ?? undefined;
		}
		if (keybinding) {
			ariaLabel = nls.localize('commentLabelWithKeybinding', "{0}, use ({1}) for accessibility help", ariaLabel, keybinding);
		} else {
			ariaLabel = nls.localize('commentLabelWithKeybindingNoKeybinding', "{0}, run the command Open Accessibility Help which is currently not triggerable via keybinding.", ariaLabel);
		}
		this.start.ariaLabel = ariaLabel;
	}
}

export class FocusSessionActionViewItem extends SelectActionViewItem<IDebugSession> {
	constructor(
		action: IAction,
		session: IDebugSession | undefined,
		@IDebugService protected readonly debugService: IDebugService,
		@IContextViewService contextViewService: IContextViewService,
		@IConfigurationService private readonly configurationService: IConfigurationService
	) {
		super(null, action, [], -1, contextViewService, defaultSelectBoxStyles, { ariaLabel: nls.localize('debugSession', 'Debug Session'), useCustomDrawn: !hasNativeContextMenu(configurationService) });

		this._register(this.debugService.getViewModel().onDidFocusSession(() => {
			const session = this.getSelectedSession();
			if (session) {
				const index = this.getSessions().indexOf(session);
				this.select(index);
			}
		}));

		const sessionListenersStore = this._register(new DisposableStore());
		const registerSessionListeners = (session: IDebugSession) => {
			const sessionListeners = sessionListenersStore.add(new DisposableStore());
			sessionListeners.add(session.onDidChangeName(() => this.update()));
			sessionListeners.add(session.onDidEndAdapter(() => sessionListenersStore.delete(sessionListeners)));
		};
		this._register(this.debugService.onDidNewSession(session => {
			registerSessionListeners(session);
			this.update();
		}));
		// Apply the same pattern to existing sessions - track listeners for cleanup
		this.getSessions().forEach(registerSessionListeners);
		this._register(this.debugService.onDidEndSession(() => this.update()));

		const selectedSession = session ? this.mapFocusedSessionToSelected(session) : undefined;
		this.update(selectedSession);
	}

	protected override getActionContext(_: string, index: number): IDebugSession {
		return this.getSessions()[index];
	}

	private update(session?: IDebugSession) {
		if (!session) {
			session = this.getSelectedSession();
		}
		const sessions = this.getSessions();
		const names = sessions.map(s => {
			const label = s.getLabel();
			if (s.parentSession) {
				// Indent child sessions so they look like children
				return `\u00A0\u00A0${label}`;
			}

			return label;
		});
		this.setOptions(names.map((data): ISelectOptionItem => ({ text: data })), session ? sessions.indexOf(session) : undefined);
	}

	private getSelectedSession(): IDebugSession | undefined {
		const session = this.debugService.getViewModel().focusedSession;
		return session ? this.mapFocusedSessionToSelected(session) : undefined;
	}

	protected getSessions(): ReadonlyArray<IDebugSession> {
		const showSubSessions = this.configurationService.getValue<IDebugConfiguration>('debug').showSubSessionsInToolBar;
		const sessions = this.debugService.getModel().getSessions();

		return showSubSessions ? sessions : sessions.filter(s => !s.parentSession);
	}

	protected mapFocusedSessionToSelected(focusedSession: IDebugSession): IDebugSession {
		const showSubSessions = this.configurationService.getValue<IDebugConfiguration>('debug').showSubSessionsInToolBar;
		while (focusedSession.parentSession && !showSubSessions) {
			focusedSession = focusedSession.parentSession;
		}
		return focusedSession;
	}
}
