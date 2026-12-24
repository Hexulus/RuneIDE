/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/featuresViewlet.css';
import { localize, localize2 } from '../../../../nls.js';
import { $, addStandardDisposableListener, append, Dimension, EventType } from '../../../../base/browser/dom.js';
import { InputBox } from '../../../../base/browser/ui/inputbox/inputBox.js';
import { Delayer } from '../../../../base/common/async.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { EXTENSION_CATEGORIES } from '../../../../platform/extensions/common/extensions.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { defaultInputBoxStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { ViewPane } from '../../../browser/parts/views/viewPane.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { Extensions, IAddedViewDescriptorRef, IViewContainersRegistry, IViewDescriptorService, IViewsRegistry, ViewContainerLocation } from '../../../common/views.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { IWorkbenchLayoutService } from '../../../services/layout/browser/layoutService.js';
import { featuresViewIcon } from './extensionsIcons.js';
import { AbstractExtensionsListView, NONE_CATEGORY, StaticQueryExtensionsView } from './extensionsViews.js';

const FEATURES_VIEWLET_ID = 'workbench.view.features';
const HEADER_HEIGHT = 41;

class FeaturesViewPaneContainer extends ViewPaneContainer {

	private readonly filterDelayer = this._register(new Delayer<void>(200));
	private header: HTMLElement | undefined;
	private filterBox: InputBox | undefined;

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
		@IConfigurationService configurationService: IConfigurationService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@ITelemetryService telemetryService: ITelemetryService,
		@IExtensionService extensionService: IExtensionService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkspaceContextService contextService: IWorkspaceContextService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@ILogService logService: ILogService,
	) {
		super(FEATURES_VIEWLET_ID, { mergeViewWithContainerWhenSingleView: true }, instantiationService, configurationService, layoutService, contextMenuService, telemetryService, extensionService, themeService, storageService, contextService, viewDescriptorService, logService);
	}

	override create(parent: HTMLElement): void {
		parent.classList.add('features-viewlet');

		this.header = append(parent, $('.header'));
		const placeholder = localize('filterFeatures', "Filter Features");
		this.filterBox = this._register(new InputBox(this.header, undefined, { placeholder, ariaLabel: placeholder, inputBoxStyles: defaultInputBoxStyles }));
		this._register(this.filterBox.onDidChange(() => this.filterDelayer.trigger(() => this.showViews(this.panes))));
		this._register(addStandardDisposableListener(this.filterBox.inputElement, EventType.KEY_DOWN, e => {
			if (e.equals(KeyCode.DownArrow)) {
				e.preventDefault();
				this.panes.find(pane => pane.isExpanded())?.focus();
			}
		}));

		super.create(append(parent, $('.features')));
	}

	override focus(): void {
		super.focus();
		this.filterBox?.focus();
	}

	override layout(dimension: Dimension): void {
		if (this.header) {
			this.header.style.height = `${HEADER_HEIGHT}px`;
		}
		this.filterBox?.layout();
		super.layout(new Dimension(dimension.width, dimension.height - HEADER_HEIGHT));
	}

	override getOptimalWidth(): number {
		return 400;
	}

	protected override onDidAddViewDescriptors(added: IAddedViewDescriptorRef[]): ViewPane[] {
		const addedViews = super.onDidAddViewDescriptors(added);
		this.showViews(addedViews);
		return addedViews;
	}

	private async showViews(views: ViewPane[]): Promise<void> {
		const filter = this.filterBox?.value.trim() ?? '';
		await Promise.all(views.map(view => view instanceof AbstractExtensionsListView ? view.show(filter) : undefined));
	}
}

const viewContainer = Registry.as<IViewContainersRegistry>(Extensions.ViewContainersRegistry).registerViewContainer({
	id: FEATURES_VIEWLET_ID,
	title: localize2('features', "Features"),
	openCommandActionDescriptor: {
		id: FEATURES_VIEWLET_ID,
		mnemonicTitle: localize({ key: 'miViewFeatures', comment: ['&& denotes a mnemonic'] }, "&&Features"),
		order: 4,
	},
	ctorDescriptor: new SyncDescriptor(FeaturesViewPaneContainer),
	icon: featuresViewIcon,
	order: 4,
	rejectAddedViews: true,
	alwaysUseContainerInfo: true,
}, ViewContainerLocation.Sidebar);

const groupedCategories = ['themes', 'programming languages'];
const toolCategories = [...EXTENSION_CATEGORIES.filter(category => !groupedCategories.includes(category.toLowerCase())), NONE_CATEGORY];
const toolsQuery = `@builtin ${toolCategories.map(category => `category:"${category}"`).join(' ')} ${groupedCategories.map(category => `category:"-${category}"`).join(' ')}`;

Registry.as<IViewsRegistry>(Extensions.ViewsRegistry).registerViews([
	{
		id: 'workbench.views.features.languages',
		name: localize2('featureLanguages', "Languages"),
		ctorDescriptor: new SyncDescriptor(StaticQueryExtensionsView, [{ query: '@builtin category:"programming languages"', featureRows: true }]),
		order: 1,
	},
	{
		id: 'workbench.views.features.tools',
		name: localize2('featureTools', "Tools"),
		ctorDescriptor: new SyncDescriptor(StaticQueryExtensionsView, [{ query: toolsQuery, featureRows: true }]),
		order: 2,
	},
	{
		id: 'workbench.views.features.themes',
		name: localize2('featureThemes', "Themes"),
		ctorDescriptor: new SyncDescriptor(StaticQueryExtensionsView, [{ query: '@builtin category:themes', featureRows: true }]),
		order: 3,
	},
], viewContainer);
