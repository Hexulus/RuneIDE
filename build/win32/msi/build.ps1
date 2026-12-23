$ErrorActionPreference = 'Stop'

$WixUrl = 'https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip'
$WixSha256 = '6ac824e1642d6f7277d0ed7ea09411a508f6116ba6fae0aa5f2c7daa2ff43d31'
$UpgradeCode = '37BAA0DA-F962-43D9-94A2-E180626167D6'

$RepoDir = (Resolve-Path "$PSScriptRoot\..\..\..").Path
$BinaryDir = (Resolve-Path "$RepoDir\..\RuneIDE-win32-x64").Path
$OutDir = "$RepoDir\.build\win32-x64\msi"
$WixDir = "$RepoDir\.build\wix"
$Product = Get-Content "$RepoDir\product.json" -Raw | ConvertFrom-Json

if (-not (Test-Path "$WixDir\light.exe")) {
	New-Item -ItemType Directory -Force $WixDir | Out-Null
	Invoke-WebRequest $WixUrl -OutFile "$WixDir\wix.zip"
	if ((Get-FileHash "$WixDir\wix.zip" -Algorithm SHA256).Hash -ne $WixSha256) {
		throw 'WiX download does not match its checksum'
	}
	Expand-Archive "$WixDir\wix.zip" -DestinationPath $WixDir
}

Remove-Item -Recurse -Force $OutDir -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $OutDir | Out-Null

$license = (Get-Content "$RepoDir\LICENSE.txt" -Raw) -replace '\\', '\\' -replace '\{', '\{' -replace '\}', '\}' -replace "`r?`n", "\par`n"
Set-Content -Path "$OutDir\License.rtf" -Value "{\rtf1\ansi\deff0{\fonttbl{\f0 Segoe UI;}}\fs18`n$license}" -Encoding ascii

$defines = @(
	"-dProductName=$($Product.nameLong)",
	"-dExeName=$($Product.nameShort)",
	"-dVersion=$($Product.runeideVersion)",
	"-dUpgradeCode=$UpgradeCode",
	"-dAppUserModelId=$($Product.win32AppUserModelId)",
	"-dHomepage=https://github.com/Hexulus/RuneIDE",
	"-dPlatform=x64",
	"-dRepoDir=$RepoDir",
	"-dLicenseRtf=$OutDir\License.rtf",
	"-dSourceDir=$BinaryDir"
)

& "$WixDir\heat.exe" dir $BinaryDir -nologo -out "$OutDir\Files.wxs" -cg AppFiles -dr INSTALLFOLDER -ag -srd -sreg -scom -ke -var var.SourceDir
if ($LASTEXITCODE) { throw "heat exited with code $LASTEXITCODE" }

foreach ($source in "$PSScriptRoot\RuneIDE.wxs", "$OutDir\Files.wxs") {
	& "$WixDir\candle.exe" -nologo -arch x64 @defines -ext WixUIExtension -ext WixUtilExtension -out "$OutDir\$([IO.Path]::GetFileNameWithoutExtension($source)).wixobj" $source
	if ($LASTEXITCODE) { throw "candle exited with code $LASTEXITCODE" }
}

& "$WixDir\light.exe" -nologo -spdb -ext WixUIExtension -ext WixUtilExtension -cultures:en-us -sice:ICE38 -sice:ICE43 -sice:ICE57 -sice:ICE60 -out "$OutDir\$($Product.nameShort)-x64-$($Product.runeideVersion).msi" "$OutDir\RuneIDE.wixobj" "$OutDir\Files.wixobj"
if ($LASTEXITCODE) { throw "light exited with code $LASTEXITCODE" }
