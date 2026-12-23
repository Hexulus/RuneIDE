/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { firstNonWhitespaceIndex } from '../../../../base/common/strings.js';
import { localize } from '../../../../nls.js';
import { applyFontInfo } from '../../../browser/config/domFontInfo.js';
import { ICodeEditor, IEditorMouseEvent } from '../../../browser/editorBrowser.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { BareFontInfo } from '../../../common/config/fontInfo.js';
import { Range } from '../../../common/core/range.js';
import { ILanguageConfigurationService } from '../../../common/languages/languageConfigurationRegistry.js';
import { IModelDecoration, ITextModel } from '../../../common/model.js';
import { LineTokens } from '../../../common/tokens/lineTokens.js';
import { HoverStartSource } from '../../hover/browser/hoverOperation.js';
import { HoverAnchor, HoverAnchorType, HoverParticipantRegistry, HoverRangeAnchor, IEditorHoverParticipant, IEditorHoverRenderContext, IHoverPart, IRenderedHoverPart, IRenderedHoverParts, RenderedHoverParts } from '../../hover/browser/hoverTypes.js';
import { foldedTextDecoration } from './foldedTextOutline.js';
import { FoldingController } from './folding.js';

const MAX_PREVIEW_LINES = 40;

class FoldedCodeHover implements IHoverPart {

	constructor(
		readonly owner: IEditorHoverParticipant<FoldedCodeHover>,
		readonly range: Range,
		readonly lines: LineTokens[],
		readonly indentation: number,
		readonly tabSize: number,
		readonly remainingLineCount: number,
	) { }

	isValidForHoverAnchor(anchor: HoverAnchor): boolean {
		return anchor.type === HoverAnchorType.Range
			&& anchor.range.startLineNumber === this.range.startLineNumber
			&& this.range.startColumn <= anchor.range.startColumn
			&& this.range.endColumn >= anchor.range.endColumn;
	}
}

/**
 * Shows the code hidden by a folded range when the mouse rests on the outlined text of its
 * first line or on its "⋯" placeholder, or when the hover is shown from the keyboard on that line.
 */
export class FoldedCodeHoverParticipant implements IEditorHoverParticipant<FoldedCodeHover> {

	readonly hoverOrdinal = 0;

	constructor(
		private readonly _editor: ICodeEditor,
		@ILanguageConfigurationService private readonly _languageConfigurationService: ILanguageConfigurationService,
	) { }

	suggestHoverAnchor(mouseEvent: IEditorMouseEvent): HoverAnchor | null {
		// The placeholder sits past the end of the line, where the default anchor is not always created
		const target = mouseEvent.target;
		if (!target.position || !target.element?.classList.contains('inline-folded')) {
			return null;
		}
		return new HoverRangeAnchor(0, Range.fromPositions(target.position), mouseEvent.event.posx, mouseEvent.event.posy);
	}

	computeSync(): FoldedCodeHover[] {
		return [];
	}

	async *computeAsync(anchor: HoverAnchor, lineDecorations: IModelDecoration[], source: HoverStartSource, token: CancellationToken): AsyncIterable<FoldedCodeHover> {
		const model = this._editor.getModel();
		if (!model || anchor.type !== HoverAnchorType.Range) {
			return;
		}
		if (source !== HoverStartSource.Keyboard && !lineDecorations.some(decoration => decoration.options === foldedTextDecoration)) {
			return;
		}

		const foldingModel = await FoldingController.get(this._editor)?.getFoldingModel();
		if (!foldingModel || token.isCancellationRequested || this._editor.getModel() !== model) {
			return;
		}

		const lineNumber = anchor.range.startLineNumber;
		const region = foldingModel.getRegionAtLine(lineNumber);
		if (!region || !region.isCollapsed || region.startLineNumber !== lineNumber) {
			return;
		}

		yield this._createHover(model, region.startLineNumber, region.endLineNumber);
	}

	private _createHover(model: ITextModel, startLineNumber: number, endLineNumber: number): FoldedCodeHover {
		// Marker folds (#region/#endregion) hide their end marker line too; it adds nothing to the preview
		let lastLineNumber = endLineNumber;
		const endMarker = this._languageConfigurationService.getLanguageConfiguration(model.getLanguageId()).foldingRules.markers?.end;
		if (endMarker && lastLineNumber > startLineNumber + 1) {
			endMarker.lastIndex = 0;
			if (endMarker.test(model.getLineContent(lastLineNumber))) {
				lastLineNumber--;
			}
		}

		const firstLineNumber = startLineNumber + 1;
		const lastPreviewLineNumber = Math.min(lastLineNumber, firstLineNumber + MAX_PREVIEW_LINES - 1);
		const lines: LineTokens[] = [];
		for (let i = firstLineNumber; i <= lastPreviewLineNumber; i++) {
			model.tokenization.tokenizeIfCheap(i);
			lines.push(model.tokenization.getLineTokens(i));
		}

		const range = new Range(startLineNumber, model.getLineFirstNonWhitespaceColumn(startLineNumber) || 1, startLineNumber, model.getLineMaxColumn(startLineNumber));
		return new FoldedCodeHover(this, range, lines, getCommonIndentation(lines), model.getOptions().tabSize, lastLineNumber - lastPreviewLineNumber);
	}

	renderHoverParts(context: IEditorHoverRenderContext, hoverParts: FoldedCodeHover[]): IRenderedHoverParts<FoldedCodeHover> {
		const fontInfo = this._editor.getOption(EditorOption.fontInfo);
		const renderedHoverParts: IRenderedHoverPart<FoldedCodeHover>[] = [];
		for (const hoverPart of hoverParts) {
			const hoverElement = renderFoldedCode(hoverPart, fontInfo);
			context.fragment.appendChild(hoverElement);
			renderedHoverParts.push({ hoverPart, hoverElement, dispose() { } });
		}
		return new RenderedHoverParts(renderedHoverParts);
	}

	getAccessibleContent(hoverPart: FoldedCodeHover): string {
		return hoverPart.lines.map(line => line.getLineContent().substring(hoverPart.indentation)).join('\n');
	}
}

/**
 * Renders with the model's own tokens, so colors match the editor exactly (including
 * semantic tokens and state carried over from earlier lines).
 */
function renderFoldedCode(hoverPart: FoldedCodeHover, fontInfo: BareFontInfo): HTMLElement {
	const hoverElement = dom.$('div.hover-row');
	const rowContents = dom.append(hoverElement, dom.$('div.hover-row-contents'));
	const hoverContents = dom.append(rowContents, dom.$('div.hover-contents.code-hover-contents'));
	const code = dom.append(hoverContents, dom.$('div.monaco-tokenized-source'));
	applyFontInfo(code, fontInfo);
	code.style.tabSize = String(hoverPart.tabSize);

	for (let lineIndex = 0; lineIndex < hoverPart.lines.length; lineIndex++) {
		if (lineIndex > 0) {
			dom.append(code, dom.$('br'));
		}
		const lineTokens = hoverPart.lines[lineIndex];
		const text = lineTokens.getLineContent();
		for (let tokenIndex = 0, count = lineTokens.getCount(); tokenIndex < count; tokenIndex++) {
			const start = Math.max(lineTokens.getStartOffset(tokenIndex), hoverPart.indentation);
			const end = lineTokens.getEndOffset(tokenIndex);
			if (start < end) {
				const token = dom.append(code, dom.$('span'));
				token.className = lineTokens.getClassName(tokenIndex);
				token.textContent = text.substring(start, end);
			}
		}
	}

	if (hoverPart.remainingLineCount > 0) {
		dom.append(hoverContents, dom.$('p', undefined, hoverPart.remainingLineCount === 1
			? localize('foldedCodeHover.oneMoreLine', "1 more line")
			: localize('foldedCodeHover.moreLines', "{0} more lines", hoverPart.remainingLineCount)));
	}

	return hoverElement;
}

function getCommonIndentation(lines: LineTokens[]): number {
	let indentation = Number.MAX_VALUE;
	for (const line of lines) {
		const index = firstNonWhitespaceIndex(line.getLineContent());
		if (index !== -1) {
			indentation = Math.min(indentation, index);
		}
	}
	return indentation === Number.MAX_VALUE ? 0 : indentation;
}

HoverParticipantRegistry.register(FoldedCodeHoverParticipant);
