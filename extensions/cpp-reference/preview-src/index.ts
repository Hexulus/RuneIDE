/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './index.css';

interface Location {
	page: string;
	anchor: string;
	scroll: number;
}

const vscode = acquireVsCodeApi<Location>();
const location: Location = JSON.parse(decodeURIComponent(document.body.dataset.location!));
vscode.setState(location);

if (location.scroll) {
	window.scrollTo(0, location.scroll);
} else if (location.anchor) {
	document.getElementById(location.anchor)?.scrollIntoView();
}

document.addEventListener('scrollend', () => {
	location.scroll = window.scrollY;
	vscode.setState(location);
	vscode.postMessage({ scroll: location.scroll });
});

document.addEventListener('click', event => {
	const element = event.target as Element;
	const link = element.closest('[href]')?.getAttribute('href');

	// VS Code handles web links and anchors
	if (!link || link.startsWith('#') || /^[a-z]+:/.test(link)) {
		return;
	}

	event.preventDefault();
	event.stopPropagation();
	vscode.postMessage({ link });
}, true);
