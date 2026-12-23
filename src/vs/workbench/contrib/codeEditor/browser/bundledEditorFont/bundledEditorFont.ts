/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/bundledEditorFont.css';
import { addDisposableListener, onDidRegisterWindow } from '../../../../../base/browser/dom.js';
import { mainWindow } from '../../../../../base/browser/window.js';
import { Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { FontMeasurements } from '../../../../../editor/browser/config/fontMeasurements.js';
import { EDITOR_FONT_DEFAULTS } from '../../../../../editor/common/config/fontInfo.js';
import { Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../../platform/configuration/common/configurationRegistry.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../common/contributions.js';

const BUNDLED_FONT_FAMILY = 'Fira Code';

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerDefaultConfigurations([{
	overrides: {
		'editor.fontFamily': `'${BUNDLED_FONT_FAMILY}', ${EDITOR_FONT_DEFAULTS.fontFamily}`,
		'editor.fontLigatures': true
	}
}]);

/**
 * Loads the bundled editor font in every window and re-measures editor fonts once it is ready.
 * Editors measured before the font finished loading would otherwise keep the fallback font's character widths.
 */
class BundledEditorFontContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.bundledEditorFont';

	constructor() {
		super();

		this._register(Event.runAndSubscribe(onDidRegisterWindow, ({ window, disposables }) => {
			// Catches loads that rendering starts later, such as in auxiliary windows
			disposables.add(addDisposableListener(window.document.fonts, 'loadingdone', (e: FontFaceSetLoadEvent) => {
				if (e.fontfaces.some(isBundledFontFace)) {
					FontMeasurements.clearAllFontInfos();
				}
			}));
			this.loadBundledFont(window);
		}, { window: mainWindow, disposables: this._store }));
	}

	private async loadBundledFont(targetWindow: Window): Promise<void> {
		const fontFaces = await targetWindow.document.fonts.load(`1em "${BUNDLED_FONT_FAMILY}"`);
		if (fontFaces.length > 0) {
			FontMeasurements.clearAllFontInfos();
		}
	}
}

function isBundledFontFace(fontFace: FontFace): boolean {
	return fontFace.family.replace(/["']/g, '') === BUNDLED_FONT_FAMILY;
}

registerWorkbenchContribution2(BundledEditorFontContribution.ID, BundledEditorFontContribution, WorkbenchPhase.BlockStartup);
