/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { escapeIcons } from '../../../../base/common/iconLabels.js';
import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { basename, relativePath } from '../../../../base/common/resources.js';
import { localize } from '../../../../nls.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { EditorResourceAccessor, SideBySideEditor } from '../../../common/editor.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IStatusbarEntry, IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../services/statusbar/browser/statusbar.js';
import { REVEAL_IN_EXPLORER_COMMAND_ID } from './fileConstants.js';

const EDITOR_PATH_STATUS_ENTRY_ID = 'status.editor.path';

/** After the remote indicator, before the folder location and source control entries. */
const EDITOR_PATH_STATUS_ENTRY_PRIORITY = 10000.2;

/**
 * Shows where the file of the active editor is, from its workspace folder down, on the left of the status bar.
 */
export class EditorPathStatusContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.editorPathStatus';

	private readonly entry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	constructor(
		@IEditorService private readonly editorService: IEditorService,
		@IWorkspaceContextService private readonly contextService: IWorkspaceContextService,
		@ILabelService private readonly labelService: ILabelService,
		@IStatusbarService private readonly statusbarService: IStatusbarService
	) {
		super();

		this._register(this.editorService.onDidActiveEditorChange(() => this.update()));
		this._register(this.contextService.onDidChangeWorkspaceFolders(() => this.update()));
		this._register(this.labelService.onDidChangeFormatters(() => this.update()));
		this.update();
	}

	private update(): void {
		const resource = EditorResourceAccessor.getOriginalUri(this.editorService.activeEditor, { supportSideBySide: SideBySideEditor.PRIMARY });
		if (!resource) {
			this.entry.clear();
			return;
		}

		// Outside of the workspace only the name is shown
		const folder = this.contextService.getWorkspaceFolder(resource);
		const pathInFolder = folder ? relativePath(folder.uri, resource) : undefined;
		const segments = folder && pathInFolder ? [folder.name, ...pathInFolder.split('/')] : [basename(resource)];
		const path = this.labelService.getUriLabel(resource);

		const props: IStatusbarEntry = {
			name: localize('editorPath', "File Path"),
			text: segments.map(segment => escapeIcons(segment)).join(' \u203A '),
			ariaLabel: localize('editorPathAria', "File Path, {0}", path),
			tooltip: path,
			command: { id: REVEAL_IN_EXPLORER_COMMAND_ID, title: localize('revealInExplorer', "Reveal in Explorer View"), arguments: [resource] }
		};

		if (this.entry.value) {
			this.entry.value.update(props);
		} else {
			this.entry.value = this.statusbarService.addEntry(props, EDITOR_PATH_STATUS_ENTRY_ID, StatusbarAlignment.LEFT, EDITOR_PATH_STATUS_ENTRY_PRIORITY);
		}
	}
}
