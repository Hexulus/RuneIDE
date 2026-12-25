/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const serverUrl = 'https://github.com/antaalt/shader-sense';
const serverTag = 'v2.1.1';
const serverCommit = '876c112c6422858272fa50b0858eb51919a276c4';
const dxcUrl = 'https://github.com/microsoft/DirectXShaderCompiler/releases/download/v1.8.2405';

const extensionDir = path.join(import.meta.dirname, '..');
const patchFile = path.join(import.meta.dirname, 'server.patch');
const binDir = path.join(extensionDir, 'bin');
const buildDir = path.join(extensionDir, '../../.build');
const sourceDir = path.join(buildDir, 'shader-server');
const targetDir = path.join(buildDir, 'shader-server-target');
const sysrootsDir = path.join(buildDir, 'sysroots/glibc-2.28-gcc-8.5.0');

interface Dxc {
	archive: string;
	sha256: string;
	files: string[];
}

interface Platform {
	target: string;
	// no official builds elsewhere, HLSL falls back to glslang
	dxc?: Dxc;
}

interface Crate {
	name: string;
	version: string;
	license: string | null;
	license_file: string | null;
	repository: string | null;
	manifest_path: string;
}

const platforms: Record<string, Platform | undefined> = {
	'win32-x64': {
		target: 'x86_64-pc-windows-msvc',
		dxc: {
			archive: 'dxc_2024_05_24.zip',
			sha256: '8d2656e9523e7b3b7c41159237d74f89cc98034056f61f568b8841da0449c965',
			files: ['bin/x64/dxcompiler.dll', 'bin/x64/dxil.dll', 'LICENSE-LLVM.txt', 'LICENSE-MS.txt'],
		},
	},
	'win32-arm64': {
		target: 'aarch64-pc-windows-msvc',
		dxc: {
			archive: 'dxc_2024_05_24.zip',
			sha256: '8d2656e9523e7b3b7c41159237d74f89cc98034056f61f568b8841da0449c965',
			files: ['bin/arm64/dxcompiler.dll', 'bin/arm64/dxil.dll', 'LICENSE-LLVM.txt', 'LICENSE-MS.txt'],
		},
	},
	'linux-x64': {
		target: 'x86_64-unknown-linux-gnu',
		dxc: {
			archive: 'linux_dxc_2024_05_24.x86_64.tar.gz',
			sha256: '85d74a5f7e0ad339cae875b5baab04c38218d6ac33960b75f8780fd9d8447ee9',
			files: ['./lib/libdxcompiler.so', './lib/libdxil.so', './LICENSE-LLVM.txt', './LICENSE-MS.txt'],
		},
	},
	'linux-arm64': { target: 'aarch64-unknown-linux-gnu' },
	'darwin-x64': { target: 'x86_64-apple-darwin' },
	'darwin-arm64': { target: 'aarch64-apple-darwin' },
};

const execFileAsync = promisify(execFile);

async function run(command: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<string> {
	const { stdout } = await execFileAsync(command, args, {
		env: { ...process.env, ...env },
		maxBuffer: 64 * 1024 * 1024
	});
	return stdout;
}

function getCargoEnv(target: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { CARGO_PROFILE_RELEASE_STRIP: 'symbols' };
	const name = target.replaceAll('-', '_');
	const upperName = name.toUpperCase();

	if (process.platform === 'win32') {
		// so it doesn't need the Visual C++ runtime
		env[`CARGO_TARGET_${upperName}_RUSTFLAGS`] = '-C target-feature=+crt-static';
	}

	if (process.platform === 'linux') {
		// set up by build/linux/setup-env.sh
		const triple = target.replace('-unknown', '');
		const toolchain = path.join(sysrootsDir, triple, 'bin', triple);
		if (existsSync(`${toolchain}-gcc`)) {
			const sysroot = `--sysroot=${path.join(sysrootsDir, triple, triple, 'sysroot')}`;
			env[`CC_${name}`] = `${toolchain}-gcc`;
			env[`CXX_${name}`] = `${toolchain}-g++`;
			env[`AR_${name}`] = `${toolchain}-ar`;
			env[`CFLAGS_${name}`] = sysroot;
			env[`CXXFLAGS_${name}`] = sysroot;
			env[`CARGO_TARGET_${upperName}_LINKER`] = `${toolchain}-gcc`;
			env[`CARGO_TARGET_${upperName}_RUSTFLAGS`] = `-C link-arg=${sysroot} -C link-arg=-lstdc++fs`;
		}
	}

	return env;
}

async function downloadServer() {
	await fs.rm(sourceDir, { recursive: true, force: true });
	await run('git', [
		'clone', '--depth', '1', '--branch', serverTag,
		'-c', 'core.autocrlf=false', '-c', 'core.eol=lf',
		serverUrl, sourceDir
	]);

	const commit = await run('git', ['-C', sourceDir, 'rev-parse', 'HEAD']);
	if (commit.trim() !== serverCommit) {
		throw new Error(`Wrong commit for ${serverTag}: ${commit}`);
	}

	await run('git', ['-C', sourceDir, 'apply', patchFile]);
}

async function compileServer(target: string) {
	try {
		await run('cargo', ['--version']);
	} catch {
		throw new Error('Rust is missing, install it from https://rustup.rs');
	}

	const rustcInfo = await run('rustc', ['-vV']);
	if (!rustcInfo.includes(`host: ${target}\n`)) {
		await run('rustup', ['target', 'add', target]);
	}

	await run('cargo', [
		'build', '--release', '--locked',
		'--package', 'shader_language_server',
		'--manifest-path', path.join(sourceDir, 'Cargo.toml'),
		'--target', target,
		'--target-dir', targetDir
	], getCargoEnv(target));

	const serverName = process.platform === 'win32' ? 'shader-language-server.exe' : 'shader-language-server';
	await fs.copyFile(path.join(targetDir, target, 'release', serverName), path.join(binDir, serverName));
}

async function readText(file: string): Promise<string> {
	const text = await fs.readFile(file, 'utf8');
	return text.replaceAll('\r', '').trim();
}

async function readLicenses(dir: string): Promise<string[]> {
	const licenses: string[] = [];
	const entries = await fs.readdir(dir, { withFileTypes: true });
	entries.sort((a, b) => a.name.localeCompare(b.name));

	for (const entry of entries) {
		if (!/^(licen[sc]e|copying|notice)/i.test(entry.name) || entry.name.endsWith('.cfg')) {
			continue;
		}

		const entryPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			const files = await fs.readdir(entryPath);
			for (const file of files.sort()) {
				licenses.push(await readText(path.join(entryPath, file)));
			}
		} else {
			licenses.push(await readText(entryPath));
		}
	}
	return licenses;
}

async function writeLicenses(target: string) {
	const manifest = path.join(sourceDir, 'shader-language-server/Cargo.toml');
	const metadata = await run('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', target, '--manifest-path', manifest]);
	const crates: Crate[] = JSON.parse(metadata).packages;

	const cratesByLicense = new Map<string, string[]>();
	for (const crate of crates) {
		const crateDir = path.dirname(crate.manifest_path);
		const licenses = await readLicenses(crateDir);
		if (crate.name === 'glslang-sys') {
			licenses.push(...await readLicenses(path.join(crateDir, 'native', 'glslang')));
		}
		if (licenses.length === 0 && crate.license_file) {
			licenses.push(await readText(path.join(crateDir, crate.license_file)));
		}
		if (licenses.length === 0) {
			licenses.push(`Licensed under ${crate.license ?? 'an unknown license'}.`);
		}

		let title = `${crate.name} ${crate.version}`;
		if (crate.repository) {
			title += ` (${crate.repository})`;
		}

		const text = licenses.join('\n\n');
		const titles = cratesByLicense.get(text) ?? [];
		titles.push(title);
		cratesByLicense.set(text, titles);
	}

	const sections: string[] = [];
	for (const [text, titles] of cratesByLicense) {
		sections.push(`${titles.join('\n')}\n\n${text}\n`);
	}
	const separator = `\n${'-'.repeat(80)}\n\n`;
	await fs.writeFile(path.join(binDir, 'licenses.txt'), sections.join(separator));
}

async function downloadDxc(dxc: Dxc) {
	const response = await fetch(`${dxcUrl}/${dxc.archive}`);
	if (!response.ok) {
		throw new Error(`Can't download ${dxc.archive}: ${response.status}`);
	}

	const content = Buffer.from(await response.arrayBuffer());
	const sha256 = createHash('sha256').update(content).digest('hex');
	if (sha256 !== dxc.sha256) {
		throw new Error(`Wrong checksum for ${dxc.archive}: ${sha256}`);
	}

	const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxc-'));
	try {
		const archive = path.join(tempDir, dxc.archive);
		await fs.writeFile(archive, content);

		// Git Bash's tar can't read zip files
		const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot!, 'System32', 'tar.exe') : 'tar';
		await run(tar, ['-xf', archive, '-C', tempDir, ...dxc.files]);

		for (const file of dxc.files) {
			const name = path.basename(file).replace('LICENSE', 'DXC-LICENSE');
			await fs.copyFile(path.join(tempDir, file), path.join(binDir, name));
		}
	} finally {
		await fs.rm(tempDir, { recursive: true, force: true });
	}
}

export async function buildServer() {
	const arch = process.env.VSCODE_ARCH || process.arch;
	const platform = platforms[`${process.platform}-${arch}`];
	if (!platform) {
		throw new Error(`No shader server for ${process.platform}-${arch}`);
	}

	const patch = await fs.readFile(patchFile, 'utf8');
	const version = `${serverCommit} ${platform.target}\n${patch}`;
	const versionFile = path.join(binDir, '.version');
	if (existsSync(versionFile) && await fs.readFile(versionFile, 'utf8') === version) {
		return;
	}

	console.log(`Building shader server for ${process.platform}-${arch}, takes a few minutes`);
	await fs.rm(binDir, { recursive: true, force: true });
	await fs.mkdir(binDir, { recursive: true });

	if (platform.dxc) {
		await downloadDxc(platform.dxc);
	}
	await downloadServer();
	await compileServer(platform.target);
	await writeLicenses(platform.target);

	await fs.writeFile(versionFile, version);
}

if (import.meta.main) {
	await buildServer();
}
