/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { Range } from '../../../common/core/range.js';
import { IEditorDecorationsCollection } from '../../../common/editorCommon.js';
import { IModelDeltaDecoration, TrackedRangeStickiness } from '../../../common/model.js';
import { ModelDecorationOptions } from '../../../common/model/textModel.js';
import { FoldingModel } from './foldingModel.js';

export const foldedTextDecoration = ModelDecorationOptions.register({
	description: 'folding-folded-text',
	stickiness: TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges,
	className: 'folded-text',
});

/**
 * Outlines the visible text of each collapsed region's first line. The folded code
 * hover uses the outlined range as its mouse target.
 */
export class FoldedTextOutline extends Disposable {

	private readonly _decorations: IEditorDecorationsCollection;

	constructor(
		editor: ICodeEditor,
		private readonly _foldingModel: FoldingModel,
	) {
		super();
		this._decorations = editor.createDecorationsCollection();
		this._register(toDisposable(() => this._decorations.clear()));
		this._register(_foldingModel.onDidChange(() => this._update()));
		this._update();
	}

	private _update(): void {
		const textModel = this._foldingModel.textModel;
		const regions = this._foldingModel.regions;
		const decorations: IModelDeltaDecoration[] = [];
		let lastLineNumber = -1;
		for (let i = 0; i < regions.length; i++) {
			const lineNumber = regions.getStartLineNumber(i);
			if (!regions.isCollapsed(i) || lineNumber === lastLineNumber) {
				continue;
			}
			const startColumn = textModel.getLineFirstNonWhitespaceColumn(lineNumber);
			if (startColumn === 0) {
				continue;
			}
			decorations.push({
				range: new Range(lineNumber, startColumn, lineNumber, textModel.getLineMaxColumn(lineNumber)),
				options: foldedTextDecoration,
			});
			lastLineNumber = lineNumber;
		}
		this._decorations.set(decorations);
	}
}
