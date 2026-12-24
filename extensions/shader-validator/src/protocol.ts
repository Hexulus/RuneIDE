/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ProtocolNotificationType, ProtocolRequestType, TextDocumentIdentifier, TextDocumentPositionParams } from 'vscode-languageclient/node';

// custom messages of https://github.com/antaalt/shader-sense

export type ShaderStage = 'vertex' | 'fragment' | 'compute' | 'tesselationControl' | 'tesselationEvaluation' | 'mesh' | 'task' | 'geometry'
	| 'rayGeneration' | 'closestHit' | 'anyHit' | 'callable' | 'miss' | 'intersect';

export type ShadingLanguage = 'Hlsl' | 'Glsl' | 'Wgsl';

export interface ServerVariant {
	uri: string;
	shadingLanguage: ShadingLanguage;
	entryPoint: string;
	stage: ShaderStage | null;
	defines: Record<string, string>;
	includes: string[];
}

interface VariantParams {
	shaderVariant: ServerVariant | null;
}

export const variantNotification = new ProtocolNotificationType<VariantParams, void>('textDocument/didChangeShaderVariant');

interface CompileParams extends TextDocumentIdentifier {
	disassemble: boolean;
}

export interface CompileResult {
	compilationType: 'Dxil' | 'Spirv' | 'Wgsl';
	// base64 for DXIL and SPIR-V, unless disassembled
	data: string;
}

export const compileRequest = new ProtocolRequestType<CompileParams, CompileResult, never, void, void>('textDocument/compilationResult');

export interface DependencyNode {
	uri: string;
	includes: DependencyNode[];
}

export const dependencyRequest = new ProtocolRequestType<TextDocumentIdentifier, DependencyNode, never, void, void>('textDocument/dependencyTree');

export interface Define {
	name: string;
	value: string;
}

export const requiredDefinesRequest = new ProtocolRequestType<TextDocumentPositionParams, Define[], never, void, void>('textDocument/requiredDefines');
