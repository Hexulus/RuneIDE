/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Unity Technologies.
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;
using Unity.CodeEditor;

namespace Nullrune.RuneIDE.Unity.Editor
{
	[InitializeOnLoad]
	public class RuneIDEEditor : IExternalCodeEditor
	{
		CodeEditor.Installation[] IExternalCodeEditor.Installations => _discoverInstallations
			.Result
			.Values
			.Select(v => v.ToCodeEditorInstallation())
			.ToArray();

		private static readonly AsyncOperation<Dictionary<string, IVisualStudioInstallation>> _discoverInstallations;

		static RuneIDEEditor()
		{
			if (!UnityInstallation.IsMainUnityEditorProcess)
				return;

#if !UNITY_MSBUILD_ENABLED
			MSBuildProjectIntegration.RemoveGeneratedProps();
#endif

			Discovery.Initialize();
			CodeEditor.Register(new RuneIDEEditor());

			_discoverInstallations = AsyncOperation<Dictionary<string, IVisualStudioInstallation>>.Run(DiscoverInstallations);
		}

		// Unity's Visual Studio Editor package claims any *Code*.exe path too (e.g. RuneIDE in a VSCode folder), and
		// Unity uses the first registered editor that claims a path. Move such an editor behind this one; it keeps
		// working for its own paths.
		[InitializeOnLoadMethod]
		static void TakePrecedenceForRuneIDE()
		{
			if (!UnityInstallation.IsMainUnityEditorProcess)
				return;

			var editorPath = CodeEditor.CurrentEditorInstallation;
			if (!Discovery.TryDiscoverInstallation(editorPath, out _))
				return;

			var editor = CodeEditor.Editor.GetCodeEditorForPath(editorPath);
			if (editor == null || editor is RuneIDEEditor)
				return;

			CodeEditor.Unregister(editor);
			CodeEditor.Register(editor);
		}

		private static Dictionary<string, IVisualStudioInstallation> DiscoverInstallations()
		{
			try
			{
				return Discovery
					.GetVisualStudioInstallations()
					.ToDictionary(i => FileUtility.GetAbsolutePath(i.Path), i => i);
			}
			catch (Exception ex)
			{
				Debug.LogError($"Error detecting RuneIDE installations: {ex}");
				return new Dictionary<string, IVisualStudioInstallation>();
			}
		}

		internal static bool IsEnabled => CodeEditor.CurrentEditor is RuneIDEEditor && UnityInstallation.IsMainUnityEditorProcess;

		public void Initialize(string editorInstallationPath)
		{
#if UNITY_MSBUILD_ENABLED
			if (TryGetVisualStudioInstallationForPath(editorInstallationPath, false, out var installation))
				MSBuildProjectIntegration.Update(installation);
#endif
		}

		internal virtual bool TryGetVisualStudioInstallationForPath(string editorPath, bool lookupDiscoveredInstallations, out IVisualStudioInstallation installation)
		{
			editorPath = FileUtility.GetAbsolutePath(editorPath);

			// lookup for well known installations
			if (lookupDiscoveredInstallations && _discoverInstallations.Result.TryGetValue(editorPath, out installation))
				return true;

			return Discovery.TryDiscoverInstallation(editorPath, out installation);
		}

		public virtual bool TryGetInstallationForPath(string editorPath, out CodeEditor.Installation installation)
		{
			var result = TryGetVisualStudioInstallationForPath(editorPath, lookupDiscoveredInstallations: false, out var vsi);
			installation = vsi?.ToCodeEditorInstallation() ?? default;
			return result;
		}

		public void OnGUI()
		{
			GUILayout.BeginHorizontal();
			GUILayout.FlexibleSpace();

#if UNITY_MSBUILD_ENABLED
			var package = UnityEditor.PackageManager.PackageInfo.FindForAssetPath("Packages/com.nullrune.ide.runeide");
#else
			var package = UnityEditor.PackageManager.PackageInfo.FindForAssembly(GetType().Assembly);
#endif
			var displayName = package?.displayName ?? "RuneIDE Editor";
			var version = package?.version;
			var status = string.IsNullOrEmpty(version)
				? $"{displayName} enabled"
				: $"{displayName} v{version} enabled";

			var style = new GUIStyle
			{
				richText = true,
				margin = new RectOffset(0, 4, 0, 0)
			};

			GUILayout.Label($"<size=10><color=grey>{status}</color></size>", style);
			GUILayout.EndHorizontal();

#if UNITY_MSBUILD_ENABLED
			EditorGUILayout.LabelField("Project generation is handled by Unity's MSBuild pipeline.");
#else
			if (!TryGetVisualStudioInstallationForPath(CodeEditor.CurrentEditorInstallation, true, out var installation))
				return;

			EditorGUILayout.LabelField("Generate .csproj files for:");
			EditorGUI.indentLevel++;
			SettingsButton(ProjectGenerationFlag.Embedded, "Embedded packages", "", installation);
			SettingsButton(ProjectGenerationFlag.Local, "Local packages", "", installation);
			SettingsButton(ProjectGenerationFlag.Registry, "Registry packages", "", installation);
			SettingsButton(ProjectGenerationFlag.Git, "Git packages", "", installation);
			SettingsButton(ProjectGenerationFlag.BuiltIn, "Built-in packages", "", installation);
			SettingsButton(ProjectGenerationFlag.LocalTarBall, "Local tarball", "", installation);
			SettingsButton(ProjectGenerationFlag.Unknown, "Packages from unknown sources", "", installation);
			SettingsButton(ProjectGenerationFlag.PlayerAssemblies, "Player projects", "For each player project generate an additional csproj with the name 'project-player.csproj'", installation);
			RegenerateProjectFiles(installation);
			EditorGUI.indentLevel--;
#endif
		}

#if !UNITY_MSBUILD_ENABLED
		private static void RegenerateProjectFiles(IVisualStudioInstallation installation)
		{
			var rect = EditorGUI.IndentedRect(EditorGUILayout.GetControlRect());
			rect.width = 252;
			if (GUI.Button(rect, "Regenerate project files"))
			{
				installation.ProjectGenerator.Sync();
			}
		}

		private static void SettingsButton(ProjectGenerationFlag preference, string guiMessage, string toolTip, IVisualStudioInstallation installation)
		{
			var generator = installation.ProjectGenerator;
			var prevValue = generator.AssemblyNameProvider.ProjectGenerationFlag.HasFlag(preference);

			var newValue = EditorGUILayout.Toggle(new GUIContent(guiMessage, toolTip), prevValue);
			if (newValue != prevValue)
				generator.AssemblyNameProvider.ToggleProjectGeneration(preference);
		}
#endif

		public void SyncIfNeeded(string[] addedFiles, string[] deletedFiles, string[] movedFiles, string[] movedFromFiles, string[] importedFiles)
		{
			if (TryGetVisualStudioInstallationForPath(CodeEditor.CurrentEditorInstallation, true, out var installation))
			{
#if UNITY_MSBUILD_ENABLED
				MSBuildProjectIntegration.Update(installation);
#else
				installation.ProjectGenerator.SyncIfNeeded(addedFiles.Union(deletedFiles).Union(movedFiles).Union(movedFromFiles), importedFiles);
#endif
			}

			foreach (var file in importedFiles.Where(a => Path.GetExtension(a) == ".pdb"))
			{
				var pdbFile = FileUtility.GetAssetFullPath(file);

				// skip Unity packages like com.unity.ext.nunit
				if (pdbFile.IndexOf($"{Path.DirectorySeparatorChar}com.unity.", StringComparison.OrdinalIgnoreCase) > 0)
					continue;

				var asmFile = Path.ChangeExtension(pdbFile, ".dll");
				if (!File.Exists(asmFile) || !Image.IsAssembly(asmFile))
					continue;

				if (Symbols.IsPortableSymbolFile(pdbFile))
					continue;

				Debug.LogWarning($"Unity is only able to load mdb or portable-pdb symbols. {file} is using a legacy pdb format.");
			}
		}

		public void SyncAll()
		{
			if (TryGetVisualStudioInstallationForPath(CodeEditor.CurrentEditorInstallation, true, out var installation))
			{
#if UNITY_MSBUILD_ENABLED
				MSBuildProjectIntegration.Update(installation);
#else
				installation.ProjectGenerator.Sync();
#endif
			}
		}

#if UNITY_MSBUILD_ENABLED
		private static bool IsSupportedPath(string path)
		{
			if (string.IsNullOrEmpty(path))
				return true;

			var extension = Path.GetExtension(path);
			if (string.IsNullOrEmpty(extension))
				return false;

			var extensionWithoutDot = extension.TrimStart('.');
			return extensionWithoutDot.Equals("dll", StringComparison.OrdinalIgnoreCase)
				|| extensionWithoutDot.Equals("asmdef", StringComparison.OrdinalIgnoreCase)
				|| extensionWithoutDot.Equals("additionalfile", StringComparison.OrdinalIgnoreCase)
				|| EditorSettings.projectGenerationBuiltinExtensions.Contains(extensionWithoutDot, StringComparer.OrdinalIgnoreCase)
				|| EditorSettings.projectGenerationUserExtensions.Contains(extensionWithoutDot, StringComparer.OrdinalIgnoreCase);
		}
#else
		private static bool IsSupportedPath(string path, IGenerator generator)
		{
			// Path is empty with "Open C# Project", as we only want to open the solution without specific files
			if (string.IsNullOrEmpty(path))
				return true;

			// cs, uxml, uss, shader, compute, cginc, hlsl, glslinc, template are part of Unity builtin extensions
			// txt, xml, fnt, cd are -often- par of Unity user extensions
			// asdmdef is mandatory included
			return generator.IsSupportedFile(path);
		}
#endif

		public bool OpenProject(string path, int line, int column)
		{
			var editorPath = CodeEditor.CurrentEditorInstallation;

			if (!Discovery.TryDiscoverInstallation(editorPath, out var installation)) {
				Debug.LogWarning($"RuneIDE executable {editorPath} is not found. Please change your settings in Edit > Preferences > External Tools.");
				return false;
			}

#if UNITY_MSBUILD_ENABLED
			if (!IsSupportedPath(path))
				return false;

			MSBuildProjectIntegration.Update(installation);
			return installation.Open(path, line, column, MSBuildProjectIntegration.SolutionFilePath);
#else
			var generator = installation.ProjectGenerator;
			if (!IsSupportedPath(path, generator))
				return false;

			if (!IsProjectGeneratedFor(path, generator, out var missingFlag))
				Debug.LogWarning($"You are trying to open {path} outside a generated project. This might cause problems with IntelliSense and debugging. To avoid this, you can change your .csproj preferences in Edit > Preferences > External Tools and enable {GetProjectGenerationFlagDescription(missingFlag)} generation.");

			var solution = GetOrGenerateSolutionFile(generator);
			return installation.Open(path, line, column, solution);
#endif
		}

#if !UNITY_MSBUILD_ENABLED
		private static bool OpenFromInstallation(IVisualStudioInstallation installation, string path, int line, int column)
		{
			var solution = installation.ProjectGenerator.SolutionFile();
			return installation.Open(path, line, column, solution);
		}

		private static string GetProjectGenerationFlagDescription(ProjectGenerationFlag flag)
		{
			switch (flag)
			{
				case ProjectGenerationFlag.BuiltIn:
					return "Built-in packages";
				case ProjectGenerationFlag.Embedded:
					return "Embedded packages";
				case ProjectGenerationFlag.Git:
					return "Git packages";
				case ProjectGenerationFlag.Local:
					return "Local packages";
				case ProjectGenerationFlag.LocalTarBall:
					return "Local tarball";
				case ProjectGenerationFlag.PlayerAssemblies:
					return "Player projects";
				case ProjectGenerationFlag.Registry:
					return "Registry packages";
				case ProjectGenerationFlag.Unknown:
					return "Packages from unknown sources";
				default:
					return string.Empty;
			}
		}

		private static bool IsProjectGeneratedFor(string path, IGenerator generator, out ProjectGenerationFlag missingFlag)
		{
			missingFlag = ProjectGenerationFlag.None;

			// No need to check when opening the whole solution
			if (string.IsNullOrEmpty(path))
				return true;

			// We only want to check for cs scripts
			if (ProjectGeneration.ScriptingLanguageForFile(path) != ScriptingLanguage.CSharp)
				return true;

			// Even on windows, the package manager requires relative path + unix style separators for queries
			var basePath = generator.ProjectDirectory;
			var relativePath = path
				.NormalizeWindowsToUnix()
				.Replace(basePath, string.Empty)
				.Trim(FileUtility.UnixSeparator);

			var packageInfo = UnityEditor.PackageManager.PackageInfo.FindForAssetPath(relativePath);
			if (packageInfo == null)
				return true;

			var source = packageInfo.source;
			if (!Enum.TryParse<ProjectGenerationFlag>(source.ToString(), out var flag))
				return true;

			if (generator.AssemblyNameProvider.ProjectGenerationFlag.HasFlag(flag))
				return true;

			// Return false if we found a source not flagged for generation
			missingFlag = flag;
			return false;
		}

		private static string GetOrGenerateSolutionFile(IGenerator generator)
		{
			generator.Sync();
			return generator.SolutionFile();
		}
#endif
	}
}
