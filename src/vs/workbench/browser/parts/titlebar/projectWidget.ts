/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, EventHelper, EventType } from '../../../../base/browser/dom.js';
import { StandardKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { IManagedHover } from '../../../../base/browser/ui/hover/hover.js';
import { IHoverDelegate } from '../../../../base/browser/ui/hover/hoverDelegate.js';
import { renderIcon } from '../../../../base/browser/ui/iconLabel/iconLabels.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { hash } from '../../../../base/common/hash.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { ILabelService, Verbosity } from '../../../../platform/label/common/label.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../platform/workspace/common/workspace.js';
import { OpenRecentAction } from '../../actions/windowActions.js';

// Badge fills; each keeps white initials above 5:1 contrast
const BADGE_COLORS = ['#7560B5', '#4F5BB0', '#2F6AA8', '#1F756D', '#3A763A', '#93570F', '#A5406A', '#86509A'];

/**
 * Title bar widget that shows the open folder or workspace as a colored initials badge
 * and its name. Clicking it opens the list of recent projects.
 */
export class ProjectWidget extends Disposable {

	readonly element: HTMLElement;

	private readonly badge: HTMLElement;
	private readonly name: HTMLElement;
	private readonly hover: IManagedHover;

	constructor(
		hoverDelegate: IHoverDelegate,
		@IWorkspaceContextService private readonly contextService: IWorkspaceContextService,
		@ILabelService private readonly labelService: ILabelService,
		@ICommandService private readonly commandService: ICommandService,
		@IKeybindingService private readonly keybindingService: IKeybindingService,
		@IHoverService hoverService: IHoverService,
	) {
		super();

		this.element = $('div.project-widget', { role: 'button', tabIndex: 0, 'aria-haspopup': 'true' });
		this.badge = append(this.element, $('span.project-badge', { 'aria-hidden': 'true' }));
		this.name = append(this.element, $('span.project-name'));
		append(this.element, renderIcon(Codicon.chevronDownCompact));

		this.hover = this._register(hoverService.setupManagedHover(hoverDelegate, this.element, ''));

		this._register(addDisposableListener(this.element, EventType.CLICK, () => this.openRecent()));
		this._register(addDisposableListener(this.element, EventType.KEY_DOWN, e => {
			const event = new StandardKeyboardEvent(e);
			if (event.equals(KeyCode.Enter) || event.equals(KeyCode.Space)) {
				EventHelper.stop(e, true);
				this.openRecent();
			}
		}));

		this._register(this.contextService.onDidChangeWorkbenchState(() => this.update()));
		this._register(this.contextService.onDidChangeWorkspaceName(() => this.update()));
		this._register(this.contextService.onDidChangeWorkspaceFolders(() => this.update()));
		this._register(this.labelService.onDidChangeFormatters(() => this.update()));

		this.update();
	}

	private update(): void {
		const isEmpty = this.contextService.getWorkbenchState() === WorkbenchState.EMPTY;
		this.element.classList.toggle('hidden', isEmpty);
		if (isEmpty) {
			return;
		}

		const workspace = this.contextService.getWorkspace();
		const name = this.labelService.getWorkspaceLabel(workspace, { verbose: Verbosity.SHORT });
		const location = this.labelService.getWorkspaceLabel(workspace, { verbose: Verbosity.LONG });

		const badge = getProjectBadge(name);
		this.badge.textContent = badge.initials;
		this.badge.style.backgroundColor = badge.color;
		this.name.textContent = name;

		const keybinding = this.keybindingService.lookupKeybinding(OpenRecentAction.ID)?.getLabel();
		this.hover.update(keybinding
			? localize('projectWidget.tooltipWithKeybinding', "{0} \u2014 Open Recent ({1})", location, keybinding)
			: localize('projectWidget.tooltip', "{0} \u2014 Open Recent", location));
		this.element.setAttribute('aria-label', localize('projectWidget.ariaLabel', "Project {0}, Open Recent", name));
	}

	private openRecent(): void {
		this.commandService.executeCommand(OpenRecentAction.ID);
	}
}

/**
 * Initials and fill color of a project's badge. The color is stable for a given name.
 */
export function getProjectBadge(name: string): { initials: string; color: string } {
	return {
		initials: getInitials(name),
		color: BADGE_COLORS[Math.abs(hash(name)) % BADGE_COLORS.length],
	};
}

/**
 * Two-letter initials: the first letters of the first two words ("my-app" and "RuneIDE"
 * both give two words), or the first two letters of a single word.
 */
function getInitials(name: string): string {
	const words = name.replace(/(?<lower>[\p{Ll}\p{N}])(?<upper>\p{Lu})/gu, '$<lower> $<upper>').split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 0);
	const letters = words.length >= 2
		? [Array.from(words[0])[0], Array.from(words[1])[0]]
		: Array.from(words[0] ?? name).slice(0, 2);
	return letters.join('').toLocaleUpperCase();
}
