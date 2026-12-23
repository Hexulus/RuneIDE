# RuneIDE Editor for Unity

Lets Unity use RuneIDE as its script editor

## Install

1. In Unity, open **Window › Package Manager**.
2. Click **+**, choose **Install package from disk…** and pick this folder's `package.json`.
3. In **Edit › Preferences › External Tools**, set the External Script Editor to **RuneIDE**. If it's not listed, use **Browse…** and pick `RuneIDE.exe`.
4. Click **Regenerate project files**.

## IntelliSense

Install **C#** (`muhammad-sammy.csharp`) from the Extensions view

## No debugger

There's no debug configuration for attaching to Unity. Unity's Visual Studio package writes one for Microsoft's Unity extension, which RuneIDE can't use.
