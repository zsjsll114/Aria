param([string]$Profile,[int]$Port,[string]$dir)
$ErrorActionPreference='Stop'
$env:PATH="$dir\runtimes\win-x64\native;$env:PATH"
Add-Type -AssemblyName System.Windows.Forms
[Reflection.Assembly]::LoadFrom("$dir\Microsoft.Web.WebView2.Core.dll")
[Reflection.Assembly]::LoadFrom("$dir\Microsoft.Web.WebView2.WinForms.dll")
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class MeasureDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[MeasureDpi]::SetProcessDPIAware()
$form = New-Object System.Windows.Forms.Form
$form.Text='Aria frame profile'
$form.WindowState='Maximized'
$view=New-Object Microsoft.Web.WebView2.WinForms.WebView2
$props = New-Object Microsoft.Web.WebView2.WinForms.CoreWebView2CreationProperties
$props.UserDataFolder=$Profile
$props.AdditionalBrowserArguments="--remote-debugging-port=$Port --remote-debugging-address=127.0.0.1 --autoplay-policy=no-user-gesture-required --mute-audio --disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows"
$view.CreationProperties=$props
$view.Dock='Fill'
$form.Controls.Add($view)
$view.Source=[uri]'about:blank'
$timer=New-Object System.Windows.Forms.Timer
$timer.Interval=500
$timer.Add_Tick({if(Test-Path -LiteralPath "$Profile\end"){ $form.Close() }})
$timer.Start()
[System.Windows.Forms.Application]::Run($form)
