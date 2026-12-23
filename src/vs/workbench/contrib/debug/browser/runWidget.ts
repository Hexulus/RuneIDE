/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/runWidget.css';
import { BaseActionViewItem, IBaseActionViewItemOptions } from '../../../../base/browser/ui/actionbar/actionViewItems.js';
import { IAction } from '../../../../base/common/actions.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize, localize2 } from '../../../../nls.js';
import { IActionViewItemService } from '../../../../platform/actions/browser/actionViewItemService.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { WorkbenchStateContext } from '../../../common/contextkeys.js';
import { CONTEXT_DEBUGGERS_AVAILABLE, CONTEXT_DEBUG_STATE, CONTEXT_IN_DEBUG_MODE, State, getStateLabel } from '../common/debug.js';
import { LaunchConfigurationDropdown } from './debugActionViewItems.js';
import { DEBUG_RUN_COMMAND_ID, DEBUG_START_COMMAND_ID, STOP_ID, STOP_LABEL } from './debugCommands.js';
import { debugStart, debugStop } from './debugIcons.js';

const RUN_CONFIGURATION_PICKER_ID = 'workbench.action.debug.runConfigurationPicker';

// The run widget sits in the title bar's command center while a folder or workspace is open
const runWidgetVisible = ContextKeyExpr.and(WorkbenchStateContext.notEqualsTo('empty'), CONTEXT_DEBUGGERS_AVAILABLE);
const canStart = CONTEXT_DEBUG_STATE.notEqualsTo(getStateLabel(State.Initializing));

registerAction2(class RunConfigurationPickerAction extends Action2 {
	constructor() {
		super({
			id: RUN_CONFIGURATION_PICKER_ID,
			title: localize2('runConfiguration', "Run Configuration"),
			f1: false,
			menu: { id: MenuId.CommandCenter, order: 200, when: runWidgetVisible }
		});
	}

	// The view item opens its own dropdown
	override async run(): Promise<void> { }
});

MenuRegistry.appendMenuItem(MenuId.CommandCenter, {
	command: { id: DEBUG_RUN_COMMAND_ID, title: localize('runWidget.run', "Run"), icon: debugStart, precondition: canStart },
	order: 201,
	when: runWidgetVisible
});

MenuRegistry.appendMenuItem(MenuId.CommandCenter, {
	command: { id: DEBUG_START_COMMAND_ID, title: localize('runWidget.debug', "Debug"), icon: Codicon.debugAlt, precondition: canStart },
	order: 202,
	when: runWidgetVisible
});

MenuRegistry.appendMenuItem(MenuId.CommandCenter, {
	command: { id: STOP_ID, title: STOP_LABEL, icon: debugStop },
	order: 203,
	when: ContextKeyExpr.and(runWidgetVisible, CONTEXT_IN_DEBUG_MODE)
});

/**
 * Shows the selected launch configuration in the title bar and opens the configuration dropdown.
 */
class RunConfigurationPickerViewItem extends BaseActionViewItem {

	private configuration: LaunchConfigurationDropdown | undefined;

	constructor(
		action: IAction,
		options: IBaseActionViewItemOptions,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super(undefined, action, options);
	}

	// No super.render(): the dropdown handles clicks and keys, so the placeholder action never runs
	override render(container: HTMLElement): void {
		container.classList.add('run-configuration-picker');
		this.configuration = this._register(this.instantiationService.createInstance(LaunchConfigurationDropdown, container, Codicon.chevronDownCompact));
	}

	override isEnabled(): boolean {
		return true;
	}

	override focus(): void {
		const label = this.configuration?.label;
		if (label) {
			label.tabIndex = 0;
			label.focus();
		}
	}

	override blur(): void {
		const label = this.configuration?.label;
		if (label) {
			label.tabIndex = -1;
			label.blur();
		}
	}

	override setFocusable(focusable: boolean): void {
		const label = this.configuration?.label;
		if (label) {
			label.tabIndex = focusable ? 0 : -1;
		}
	}
}

/**
 * Supplies the configuration picker of the title bar run widget.
 */
export class RunWidgetContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.debugRunWidget';

	constructor(
		@IActionViewItemService actionViewItemService: IActionViewItemService,
	) {
		super();

		this._register(actionViewItemService.register(MenuId.CommandCenter, RUN_CONFIGURATION_PICKER_ID, (action, options, instantiationService) => {
			return instantiationService.createInstance(RunConfigurationPickerViewItem, action, options);
		}));
	}
}
