#requires -Version 5.1
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$window = New-Object Windows.Forms.Form
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$window.Text = 'DKHLX · TikFinity Desktop'
$window.Width = 560
$window.Height = 540
$window.StartPosition = 'CenterScreen'
$layout = New-Object Windows.Forms.FlowLayoutPanel
$layout.Dock = 'Fill'
$layout.Padding = New-Object Windows.Forms.Padding 12
$layout.FlowDirection = 'TopDown'
$layout.WrapContents = $false
$layout.AutoScroll = $true
$window.Controls.Add($layout)
function Label($text) {
    $label = New-Object Windows.Forms.Label
    $label.AutoSize = $true
    $label.Text = $text
    $layout.Controls.Add($label)
    return $label
}
function InputField($title,$value) {
    $null = Label $title
    $box = New-Object Windows.Forms.TextBox
    $box.Width = 480
    $box.Text = $value
    $layout.Controls.Add($box)
    return $box
}
function ActionButton($title,$click) {
    $button = New-Object Windows.Forms.Button
    $button.AutoSize = $true
    $button.Text = $title
    $button.Add_Click($click)
    $layout.Controls.Add($button)
    return $button
}
$destination = InputField 'Máy chủ DKHLX (HTTPS)' 'https://managed.daotaolaixe.ggff.net'
$credential = InputField 'Credential ứng dụng giới hạn kênh' ''
$credential.UseSystemPasswordChar = $true
$room = InputField 'Room ID của phiên LIVE đã xác minh' ''
$null = Label 'Thời điểm bắt đầu phiên (giờ máy tính)'
$started = New-Object Windows.Forms.DateTimePicker
$started.Format = 'Custom'
$started.CustomFormat = 'yyyy-MM-dd HH:mm:ss'
$layout.Controls.Add($started)
$null = Label 'Chỉ bắt đầu khi kênh, phạm vi thu thập và chi phí đã được duyệt.'
$status = Label 'Chưa kết nối.'
$state = @{ Process = $null }
$check = ActionButton 'Kiểm tra TikFinity Desktop' {
    $tcp = New-Object Net.Sockets.TcpClient
    try {
        $tcp.Connect('127.0.0.1',21213)
        $status.Text = 'Cổng TikFinity Desktop đang mở.'
    } catch { $status.Text = 'Chưa kết nối được TikFinity Desktop ở cổng 21213.' }
    finally { $tcp.Dispose() }
}
$start = ActionButton 'Bắt đầu nhận cho phiên này' {
    try {
        if ($state.Process -and -not $state.Process.HasExited) { return }
        $url = [Uri]$destination.Text
        if ($url.Scheme -ne 'https' -or $url.UserInfo -or $url.AbsolutePath -ne '/' -or $url.Query -or $url.Fragment) { throw 'Kiểm tra địa chỉ HTTPS.' }
        if ($credential.Text -notmatch '^[a-fA-F0-9]{32}\.[a-fA-F0-9]{64}$' -or $room.Text -notmatch '^\d{1,64}$') { throw 'Kiểm tra credential và Room ID.' }
        $node = (Get-Command node.exe -ErrorAction Stop).Source
        $dir = Join-Path $env:LOCALAPPDATA 'DKHLX/TikFinity'
        $null = [IO.Directory]::CreateDirectory($dir)
        $setting = New-Object Diagnostics.ProcessStartInfo
        $setting.FileName = $node
        $setting.Arguments = '"' + (Join-Path $PSScriptRoot 'tikfinity.mjs') + '"'
        $setting.UseShellExecute = $false
        $setting.CreateNoWindow = $true
        $setting.EnvironmentVariables['DKHLX_CONNECTOR_ORIGIN'] = $url.GetLeftPart('Authority')
        $setting.EnvironmentVariables['DKHLX_CONNECTOR_TOKEN'] = $credential.Text
        $setting.EnvironmentVariables['DKHLX_TIKFINITY_MODE'] = 'Approved'
        $setting.EnvironmentVariables['DKHLX_LIVE_ROOM'] = $room.Text
        $setting.EnvironmentVariables['DKHLX_LIVE_STARTED_AT'] = $started.Value.ToUniversalTime().ToString('o')
        $setting.EnvironmentVariables['DKHLX_SPOOL'] = Join-Path $dir ($credential.Text.Substring(0,32)+'-'+$room.Text+'.db')
        $setting.RedirectStandardInput = $true
        $state.Process = [Diagnostics.Process]::Start($setting)
        $credential.Clear()
        $status.Text = 'Adapter đang chạy. Xem phiên và số sự kiện trong TikTok LIVE của DKHLX.'
    } catch { $status.Text = 'Chưa khởi động được. Kiểm tra địa chỉ, credential, Room ID và Node 24.' }
}
$stop = ActionButton 'Dừng nhận' {
    if ($state.Process -and -not $state.Process.HasExited) {
        $state.Process.StandardInput.WriteLine('stop')
        $status.Text = 'Đang đóng kết nối. Sự kiện chưa đồng bộ được giữ trong hàng đợi.'
    }
}
$timer = New-Object Windows.Forms.Timer
$timer.Interval=1000
$timer.Add_Tick({
    if ($state.Process -and $state.Process.HasExited) {
        $status.Text = if ($state.Process.ExitCode -eq 0) { 'Adapter đã dừng.' } else { 'Adapter dừng do lỗi. Kiểm tra cấu hình và hàng đợi.' }
        $state.Process.Dispose()
        $state.Process=$null
    }
})
$timer.Start()
$window.Add_FormClosing({
    if ($state.Process -and -not $state.Process.HasExited) {
        $state.Process.StandardInput.WriteLine('stop')
    }
})
$null = $window.ShowDialog()
$timer.Dispose()
$window.Dispose()
