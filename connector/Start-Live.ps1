#requires -Version 5.1
param([switch]$SelfTest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$settingsDir = Join-Path $env:LOCALAPPDATA 'DKHLX\CommunityLive'
$spoolDir = Join-Path $settingsDir 'queue'
$mapModule = 'D:\CHINH\Live Tiktok\THAP_SANG_BAN_DO_V5_1_TTS_CACHE_READY\thap-sang-ban-do-V5.1\node_modules\tiktok-live-connector'
$script:jobs = @{}
$script:testChannels = @{}
$script:closeRequested = $false
$window = New-Object Windows.Forms.Form
$window.Text = 'DKHLX · Nhận bình luận LIVE'
$window.StartPosition = 'CenterScreen'
$window.ClientSize = New-Object Drawing.Size 740, 375
$window.MinimumSize = New-Object Drawing.Size 700, 375
$font = New-Object Drawing.Font 'Segoe UI', 10
$window.Font = $font

function Add-Widget($parent,[string]$type,[string]$text,[int]$left,[int]$top,[int]$width,[int]$height) {
    $widget = New-Object "Windows.Forms.$type"
    $widget.Text = $text
    $widget.SetBounds($left,$top,$width,$height)
    $parent.Controls.Add($widget)
    return $widget
}
function Account($raw) {
    $name = $raw.Trim().TrimStart('@').ToLowerInvariant()
    if ($name -notmatch '^[a-z0-9._]{1,24}$') { throw 'Nhập đúng @username TikTok.' }
    return $name
}
function PlainText([Security.SecureString]$value) {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($value)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $value.Dispose() }
}
function Get-SettingsFile($name) {
    Join-Path $settingsDir ($name + '.json')
}

$null = Add-Widget $window Label 'Tài khoản TikTok' 16 16 200 24
$username = Add-Widget $window TextBox '' 16 46 295 31
$preferred = Join-Path $settingsDir 'preferred-username.txt'
if (!$SelfTest -and (Test-Path -LiteralPath $preferred)) {
    $stored = (Get-Content -LiteralPath $preferred -Raw -Encoding UTF8).Trim()
    if ($stored -match '^[a-z0-9._]{1,24}$') { $username.Text = '@' + $stored }
}
$add = Add-Widget $window Button 'Thêm kênh LIVE' 320 44 155 32
$remove = Add-Widget $window Button 'Dừng kênh đã chọn' 484 44 220 32
$window.AcceptButton = $add
$list = Add-Widget $window ListView '' 16 90 688 185
$list.Anchor = 'Top,Bottom,Left,Right'
$list.View = 'Details'
$list.FullRowSelect = $true
$list.MultiSelect = $false
$null = $list.Columns.Add('Kênh', 160)
$null = $list.Columns.Add('Trạng thái', 505)
$mode = Add-Widget $window CheckBox 'Chế độ thử (kênh giả)' 16 287 225 30
$mode.Anchor = 'Bottom,Left'
$mode.Checked = $true
$probe = Add-Widget $window Button 'Kiểm tra LIVE điện thoại' 246 288 225 31
$probe.Anchor = 'Bottom,Left'
$config = Add-Widget $window Button 'Cấu hình kênh đã chọn' 481 288 223 31
$config.Anchor = 'Bottom,Right'
$hint = Add-Widget $window Label 'Nhập @username rồi bấm Thêm kênh LIVE.' 16 331 688 31
$hint.Anchor = 'Bottom,Left,Right'

function Write-ChannelSettings([string]$name) {
    $file = Get-SettingsFile $name
    $saved = if (Test-Path -LiteralPath $file) { Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json }
    $dialog = New-Object Windows.Forms.Form
    $dialog.Text = "Cấu hình một lần cho @$name"
    $dialog.StartPosition = 'CenterParent'
    $dialog.ClientSize = New-Object Drawing.Size 600, 276
    $null = Add-Widget $dialog Label 'Máy chủ DKHLX (HTTPS)' 16 15 500 22
    $address = Add-Widget $dialog TextBox 'https://managed.daotaolaixe.ggff.net' 16 39 566 30
    if ($saved) { $address.Text = $saved.origin }
    $null = Add-Widget $dialog Label 'Credential DKHLX của kênh (để trống nếu giữ khóa đã lưu)' 16 72 566 24
    $token = Add-Widget $dialog TextBox '' 16 97 566 30
    $token.UseSystemPasswordChar = $true
    $null = Add-Widget $dialog Label 'Thư mục tiktok-live-connector 2.5.0 của game bản đồ' 16 131 566 23
    $module = Add-Widget $dialog TextBox $mapModule 16 155 566 30
    if ($saved) { $module.Text = $saved.module }
    $confirm = Add-Widget $dialog CheckBox 'Nguồn này đã được duyệt sử dụng. Dùng hạn mức Euler Stream ẩn danh.' 16 191 566 30
    $confirm.Checked = [bool]($saved -and $saved.approved)
    $save = Add-Widget $dialog Button 'Lưu và kết nối' 423 227 159 32
    $save.DialogResult = 'OK'
    $dialog.AcceptButton = $save
    try {
        if ($dialog.ShowDialog($window) -ne 'OK') { return $false }
        $url = $null
        if (![Uri]::TryCreate($address.Text.Trim(),[UriKind]::Absolute,[ref]$url) -or $url.Scheme -ne 'https' -or
            $url.UserInfo -or $url.AbsolutePath -ne '/' -or $url.Query -or $url.Fragment) { throw 'Nhập địa chỉ HTTPS của DKHLX.' }
        $credential = if ($saved) { $saved.credential }
        if ($token.Text) {
            if ($token.Text.Trim() -notmatch '^[a-fA-F0-9]{32}\.[a-fA-F0-9]{64}$') { throw 'Credential DKHLX không đúng định dạng.' }
            $secure = ConvertTo-SecureString $token.Text.Trim() -AsPlainText -Force
            try { $credential = ConvertFrom-SecureString $secure } finally { $secure.Dispose(); $token.Clear() }
        }
        if (!$credential) { throw 'Dán credential Ghi sự kiện LIVE của đúng kênh từ DKHLX.' }
        if (!(Test-Path -LiteralPath (Join-Path $module.Text 'package.json'))) { throw 'Chọn thư mục tiktok-live-connector đã cài cùng game.' }
        if (!$confirm.Checked) { throw 'Cần xác nhận nguồn đã được duyệt trước khi thu bình luận thật.' }
        $null = [IO.Directory]::CreateDirectory($settingsDir)
        $setting = @{origin=$url.GetLeftPart('Authority');credential=$credential;module=$module.Text;approved=$true}
        $setting | ConvertTo-Json -Compress | Set-Content -LiteralPath $file -Encoding UTF8
        return $true
    } finally { $dialog.Dispose() }
}
function Set-Row($name,$message) {
    $row = $list.Items[$name]
    if (!$row) {
        $row = $list.Items.Add($name,('@'+$name),-1)
        $null = $row.SubItems.Add('')
    }
    $row.SubItems[1].Text = $message
}
function Stop-Channel($name) {
    $job = $script:jobs[$name]
    if (!$job) { return }
    if (!$job.Process.HasExited) {
        try { $job.Process.StandardInput.WriteLine('stop') } catch {}
        Set-Row $name 'Đang dừng…'
    }
}
function New-ConnectorProcess([string]$name, [string]$module, [switch]$Probe) {
    if (!(Test-Path -LiteralPath (Join-Path $module 'package.json'))) { throw 'Chưa tìm thấy thư viện đã cài của game bản đồ.' }
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = $node
    $psi.Arguments = '"' + (Join-Path $PSScriptRoot 'community-live.mjs') + '"'
    if ($Probe) { $psi.Arguments += ' --probe' }
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
    $psi.EnvironmentVariables['DKHLX_COMMUNITY_USERNAME'] = $name
    $psi.EnvironmentVariables['DKHLX_COMMUNITY_MODULE'] = $module
    return $psi
}
function Start-ConnectorProcess($name,$psi,$status) {
    try { $process = [Diagnostics.Process]::Start($psi) }
    finally { $psi.EnvironmentVariables.Remove('DKHLX_CONNECTOR_TOKEN') }
    $process.StandardInput.AutoFlush = $true
    $script:jobs[$name] = @{Process=$process;Read=$process.StandardOutput.ReadLineAsync();Last='Đã dừng.'}
    Set-Row $name $status
}
function Start-Channel($name) {
    if ($script:jobs.ContainsKey($name) -or $script:testChannels.ContainsKey($name)) { throw 'Kênh này đang chạy.' }
    if ($script:jobs.Count + $script:testChannels.Count -ge 3) { throw 'Bản này hỗ trợ tối đa 3 kênh hoạt động cùng lúc.' }
    if ($mode.Checked) {
        $script:testChannels[$name] = @{Started=[DateTime]::UtcNow}
        Set-Row $name 'Thử giao diện · Đang chờ bình luận giả'
        return
    }
    $file = Get-SettingsFile $name
    if (!(Test-Path -LiteralPath $file) -and !(Write-ChannelSettings $name)) { return }
    $s = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
    if (!$s.approved) { throw 'Cần cấu hình và xác nhận nguồn cho kênh này.' }
    $psi = New-ConnectorProcess $name $s.module
    $psi.EnvironmentVariables['DKHLX_COMMUNITY_APPROVED'] = '1'
    $psi.EnvironmentVariables['DKHLX_COMMUNITY_SPOOL'] = $spoolDir
    $psi.EnvironmentVariables['DKHLX_CONNECTOR_ORIGIN'] = $s.origin
    $psi.EnvironmentVariables['DKHLX_CONNECTOR_TOKEN'] = PlainText (ConvertTo-SecureString $s.credential)
    Start-ConnectorProcess $name $psi 'Đang mở kết nối…'
}
$add.Add_Click({
    try {
        $name = Account $username.Text
        Start-Channel $name
        if ($list.Items[$name]) {
            $list.Items[$name].Selected = $true
            $username.Clear()
            $hint.Text = 'Có thể thêm kênh tiếp theo trong lúc kênh này đang chạy.'
        }
    } catch { $hint.Text = $_.Exception.Message }
})
$remove.Add_Click({
    if ($list.SelectedItems.Count -ne 1) { return }
    $name = $list.SelectedItems[0].Name
    if ($script:testChannels.ContainsKey($name)) {
        $script:testChannels.Remove($name)
        Set-Row $name 'Đã dừng thử.'
    } else { Stop-Channel $name }
})
$probe.Add_Click({
    try {
        $name = if ($username.Text) { Account $username.Text } elseif ($list.SelectedItems.Count -eq 1) { $list.SelectedItems[0].Name } else { throw 'Nhập @username đang phát LIVE.' }
        if ($script:jobs.Count -ge 3 -or $script:jobs.ContainsKey($name) -or $script:testChannels.ContainsKey($name)) { throw 'Dừng kênh này hoặc bớt một kênh trước khi thử.' }
        $file = Get-SettingsFile $name
        $module = $mapModule
        if (Test-Path -LiteralPath $file) {
            $s = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($s.module) { $module = $s.module }
        }
        $dialog = [Windows.Forms.MessageBox]::Show($window,
            "Kiểm tra một bình luận thử trên kênh @$name trong 90 giây. Chỉ tiếp tục nếu bạn sở hữu hoặc được phép thử kênh này.",
            'Kiểm tra LIVE điện thoại', 'OKCancel', 'Information')
        if ($dialog -ne 'OK') { return }
        $marker = 'DKHLX-' + [Guid]::NewGuid().ToString('N').Substring(0,8).ToUpperInvariant()
        $psi = New-ConnectorProcess $name $module -Probe
        $psi.EnvironmentVariables.Remove('DKHLX_CONNECTOR_TOKEN')
        $psi.EnvironmentVariables['DKHLX_TEST_MARKER'] = $marker
        Start-ConnectorProcess $name $psi 'Đang mở kết nối thử…'
        $list.Items[$name].Selected = $true
        $hint.Text = "Khi đã nối LIVE, gửi bình luận $marker từ tài khoản thử."
    } catch { $hint.Text = $_.Exception.Message }
})
$config.Add_Click({
    if ($list.SelectedItems.Count -ne 1 -and !$username.Text) { $hint.Text = 'Chọn kênh hoặc nhập username để cấu hình.'; return }
    try {
        $name = if ($list.SelectedItems.Count -eq 1) { $list.SelectedItems[0].Name } else { Account $username.Text }
        if ($script:jobs.ContainsKey($name)) { throw 'Dừng kênh trước khi đổi cấu hình.' }
        if (Write-ChannelSettings $name) {
            $hint.Text = 'Đã lưu cấu hình bằng bảo vệ dữ liệu của tài khoản Windows.'
            if (!$list.Items[$name]) { Set-Row $name 'Đã cấu hình.' }
        }
    } catch { $hint.Text = $_.Exception.Message }
})
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 300
$timer.Add_Tick({
    foreach ($name in @($script:testChannels.Keys)) {
        $count=[Math]::Min(5,[Math]::Floor(([DateTime]::UtcNow-$script:testChannels[$name].Started).TotalSeconds))
        Set-Row $name ('Thử giao diện · Bình luận giả '+$count)
    }
    foreach ($name in @($script:jobs.Keys)) {
        $job = $script:jobs[$name]
        for ($i=0; $i -lt 20 -and $job.Read.IsCompleted; $i++) {
            $line = $job.Read.GetAwaiter().GetResult()
            if ($null -eq $line) {
                $job.Process.Dispose()
                $script:jobs.Remove($name)
                Set-Row $name $job.Last
                break
            }
            $job.Last = $line
            Set-Row $name $line
            $job.Read = $job.Process.StandardOutput.ReadLineAsync()
        }
    }
    $mode.Enabled = $script:jobs.Count -eq 0 -and $script:testChannels.Count -eq 0
    if ($script:closeRequested -and $script:jobs.Count -eq 0) { $window.Close() }
})
$window.Add_FormClosing({
    param($sender,$event)
    if ($script:jobs.Count -eq 0) { return }
    $event.Cancel = $true
    $script:closeRequested = $true
    $add.Enabled = $false
    $config.Enabled = $false
    $probe.Enabled = $false
    $hint.Text = 'Đang dừng các kênh. Hàng đợi chưa gửi vẫn nằm trên máy.'
    foreach ($name in @($script:jobs.Keys)) { Stop-Channel $name }
})
if ($SelfTest) {
    $window.Add_Shown({
        try {
            foreach ($name in 'user001','user002','user003') {
                $username.Text = '@'+$name
                $add.PerformClick()
            }
            if ($list.Items.Count -ne 3 -or $script:testChannels.Count -ne 3) { throw 'Three channels did not start.' }
            $bitmap = New-Object Drawing.Bitmap $window.Width, $window.Height
            try {
                $rect = [Drawing.Rectangle]::new(0,0,$window.Width,$window.Height)
                $window.DrawToBitmap($bitmap, $rect)
                $bitmap.Save((Join-Path $env:TEMP 'dkhlx-live-three-channels.png'), [Drawing.Imaging.ImageFormat]::Png)
            } finally { $bitmap.Dispose() }
            $username.Text = '@USER001'
            $add.PerformClick()
            if ($hint.Text -notlike '*đang chạy*') { throw 'Duplicate channel was not rejected.' }
            $username.Text = '@user004'
            $add.PerformClick()
            if ($hint.Text -notlike '*tối đa 3*') { throw 'Concurrent limit was not enforced.' }
            $list.Items['user002'].Selected = $true
            $remove.PerformClick()
            if ($script:testChannels.Count -ne 2 -or $script:testChannels.ContainsKey('user002')) { throw 'Independent stop failed.' }
            [Console]::WriteLine('PASS: WinForms add 3 channels, reject duplicate and 4th channel, stop only the selected channel.')
        } catch { [Console]::Error.WriteLine($_.Exception.Message); $script:failed = $true }
        finally { $window.Close() }
    })
}
$timer.Start()
$null = $window.ShowDialog()
$timer.Dispose()
$window.Dispose()
$font.Dispose()
if ($script:failed) { exit 1 }
