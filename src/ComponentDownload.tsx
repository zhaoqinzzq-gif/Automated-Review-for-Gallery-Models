import { useId, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { WorkspaceDialog } from './WorkspaceControls'

const downloadBase = 'https://garden.tripolabs.com/seed/gen3d-eval-control/downloads/'
const installers = {
  windows: { title: 'Windows x64', version: '1.6.0', file: 'gen3d-eval-control-windows-x64-1.6.0.zip', size: '约 39 MB', install: 'install.cmd', login: 'login.cmd', open: 'open-demo.cmd' },
  mac: { title: 'Mac · Apple Silicon', version: '1.6.0', file: 'gen3d-eval-control-macos-arm64-1.6.0.zip', size: '约 43 MB', install: 'install.command', login: 'login.command', open: 'open-demo.command' },
} as const
type Platform = keyof typeof installers
const isMacBrowser = () => typeof navigator !== 'undefined' && /Macintosh|Mac OS X/.test(navigator.userAgent) && !/iPhone|iPad|iPod/.test(navigator.userAgent)

function fallbackCommand(platform: Platform) {
  const installer = installers[platform]
  const url = downloadBase + installer.file
  const checksumUrl = url + '.sha256'
  if (platform === 'mac') return `(
set -eu
mkdir -p "$HOME/Downloads"
dir="$(mktemp -d "$HOME/Downloads/Gen3D-Mac.XXXXXX")"
cd "$dir"
curl --fail --location --connect-timeout 30 --retry 3 --output '${installer.file}' '${url}'
curl --fail --location --connect-timeout 30 --retry 3 --output '${installer.file}.sha256' '${checksumUrl}'
shasum -a 256 -c '${installer.file}.sha256'
printf '\\n已下载并校验：%s/${installer.file}\\n' "$dir"
)`
  return `$url='${url}'; $dir=Join-Path $env:USERPROFILE ('Downloads/Gen3D-' + [guid]::NewGuid().ToString('N').Substring(0,8)); New-Item -ItemType Directory -Path $dir -Force | Out-Null; $file=Join-Path $dir '${installer.file}'; curl.exe --fail --location --connect-timeout 30 --retry 3 --output $file $url; if ($LASTEXITCODE -ne 0) { throw 'Download failed' }; $expected=((Invoke-WebRequest -UseBasicParsing -Uri '${checksumUrl}').Content -split '\\s+')[0].Trim(); if ($expected -notmatch '^[a-fA-F0-9]{64}$') { throw 'Invalid checksum file' }; if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) { throw 'Checksum mismatch; do not install this file' }; Write-Host ('Downloaded: ' + $file)`
}

function PlatformIcon({ platform }: { platform: Platform }) {
  return <svg className="component-platform-icon" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false">
    {platform === 'windows' ? <path d="M2 4.4 10.2 3.3v7.9H2V4.4Zm9.2-1.3L22 1.6v9.6H11.2V3.1ZM2 12.3h8.2v8L2 19.2v-6.9Zm9.2 0H22v10l-10.8-1.5v-8.5Z"/> : <><path d="M16.9 2.2c.1 1.3-.5 2.5-1.3 3.4-.8.8-1.9 1.4-3.1 1.3-.1-1.2.5-2.5 1.3-3.3.8-.8 2-1.4 3.1-1.4Z"/><path d="M19.8 15.6c-.5 1.3-.8 1.9-1.4 3-.9 1.3-2.1 3-3.6 3-1.4 0-1.7-.9-3.5-.9-1.7 0-2.1.9-3.5.9-1.4 0-2.6-1.5-3.5-2.8C1.8 15.1 1.1 10.7 2.8 8c1.2-1.8 3.2-2.9 5.2-2.5 1.5.3 2.4 1 3.6 1 1.1 0 1.8-.7 3.6-1 1.8-.3 3.6.5 4.7 1.8-3.1 1.7-2.8 6.1-.1 8.3Z"/></>}
  </svg>
}
function DownloadIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/></svg>
}

export function ComponentDownload({ open, onOpenChange, connectionLabel, onReconnect, reconnectDisabled = false }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  connectionLabel: string
  onReconnect: () => void
  reconnectDisabled?: boolean
}) {
  const [platform, setPlatform] = useState<Platform>(() => isMacBrowser() ? 'mac' : 'windows')
  const [status, setStatus] = useState('')
  const [requested, setRequested] = useState(false)
  const address = useRef<HTMLInputElement>(null)
  const command = useRef<HTMLTextAreaElement>(null)
  const addressId = useId()
  const embedded = typeof window !== 'undefined' && window.self !== window.top
  const browserIsMac = isMacBrowser()
  const installer = installers[platform]
  const installerUrl = downloadBase + installer.file
  const copyKey = browserIsMac ? '⌘C' : 'Ctrl+C'
  const newTabKey = browserIsMac ? '⌘T' : 'Ctrl+T'
  const downloadCommand = fallbackCommand(platform)
  const installDirectory = platform === 'mac' ? '~/Library/Application Support/Gen3DEvalControl/app' : '%LOCALAPPDATA%\\Gen3DEvalControl\\app'
  const desktopEntry = platform === 'mac' ? 'Gen3D Eval Control.command' : 'Gen3D Eval Control'
  const showHelp = () => { setStatus(''); setRequested(false); onOpenChange(true) }
  const closeHelp = () => { setStatus(''); setRequested(false); onOpenChange(false) }
  const download = (event: MouseEvent<HTMLAnchorElement>, target: Platform) => {
    // Embedded Garden previews can block downloads; retain the copy-address route there.
    if (embedded) event.preventDefault()
    setPlatform(target)
    setStatus('')
    setRequested(true)
    onOpenChange(true)
  }
  const copy = async (kind: 'address' | 'command') => {
    try {
      await navigator.clipboard.writeText(kind === 'address' ? installerUrl : downloadCommand)
      setStatus(kind === 'address' ? '下载地址已复制。请新建标签页，在地址栏粘贴并按 Enter。'
        : `命令已复制。请在${platform === 'mac' ? 'Mac 的终端（Terminal）' : 'Windows PowerShell'}中粘贴执行。`)
    } catch {
      const field = kind === 'address' ? address.current : command.current
      field?.focus(); field?.select()
      setStatus(`浏览器不允许自动复制，内容已选中，请按 ${copyKey} 复制。`)
    }
  }

  return <>
    <div className="workspace-support-actions" role="group" aria-label="本地组件下载与帮助">
      {(['windows', 'mac'] as const).map(target => <a key={target} className="component-quick-download" href={downloadBase + installers[target].file} download={installers[target].file} target="_blank" rel="noopener noreferrer"
        title={target === 'mac' ? '下载 macOS 版 · Apple Silicon（M 系列）' : '下载 Windows 版 · x64'}
        aria-label={target === 'mac' ? '下载 macOS 版（Apple Silicon）' : '下载 Windows 版（x64）'} aria-haspopup="dialog" onClick={event => download(event, target)}>
        <PlatformIcon platform={target}/><span>{target === 'mac' ? 'macOS 下载' : 'Windows 下载'}</span><DownloadIcon/>
      </a>)}
      <button type="button" className="component-help-trigger" onClick={showHelp} aria-haspopup="dialog">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.7-2.5 1.7-2.5 3.5M12 16h.01" strokeLinecap="round"/></svg>
        本地组件与帮助
      </button>
    </div>
    <WorkspaceDialog open={open} title="本地组件与帮助" onClose={closeHelp}>
      <div className="component-help">
        <div className="component-connection-row"><span>连接状态：<b>{connectionLabel}</b></span><button type="button" disabled={reconnectDisabled} onClick={onReconnect}>重新连接</button></div>
        <div className="component-platform-picker" role="group" aria-label="选择安装系统">
          {(['windows', 'mac'] as const).map(target => <button type="button" key={target} aria-pressed={platform === target} onClick={() => { setPlatform(target); setStatus(''); setRequested(false) }}><PlatformIcon platform={target}/>{target === 'mac' ? 'macOS · M 系列' : 'Windows · x64'}</button>)}
        </div>
        <div className="component-package-row"><div><strong>{installer.title}</strong><span>版本 {installer.version} · {installer.size}</span></div><a className="component-download-primary" href={installerUrl} download={installer.file} target="_blank" rel="noopener noreferrer" onClick={event => download(event, platform)}><DownloadIcon/>下载{platform === 'mac' ? ' macOS' : ' Windows'} 版</a></div>
        {platform === 'mac' ? <p className="component-platform-note">适用于 Apple Silicon（M 系列）、macOS 13.5 及以上；不支持 Intel Mac。</p> : null}
        {requested ? <p className="component-download-notice" role="status">{embedded ? '当前内嵌页面限制直接下载。请展开下方“下载没有开始？”，复制地址并在新标签页打开。' : '已向浏览器发起下载。若没有出现下载任务，请使用下方“下载没有开始？”中的备用方式。'}</p> : null}
        <h3 className="component-help-heading">首次使用，按顺序完成这 5 步</h3>
        <ol className="component-setup-steps">
          <li><strong>完整解压安装包</strong><p>{platform === 'mac' ? '在 Finder 中双击下载的 ZIP，打开解压得到的 tripo-cli 文件夹。' : '在文件资源管理器中右键点击下载的 ZIP，选择“全部解压”，再打开里面的 tripo-cli 文件夹。'}保留整个文件夹，不要只取出一个脚本运行。</p></li>
          <li><strong>安装本地组件</strong><p>在解压后的 <code>tripo-cli</code> 中双击 <code>{installer.install}</code>，等待安装完成；成功时会输出 <code>Installed:</code> 和安装路径。{platform === 'windows' ? '窗口可能随后自动关闭，桌面会出现 Gen3D Eval Control 快捷方式。' : '桌面会出现 Gen3D Eval Control.command 入口。'}</p><p>默认安装目录：<code className="component-path">{installDirectory}</code></p></li>
          <li><strong>登录你的 Tripo 账号</strong><p>进入上一步安装后的 <code>app</code> 文件夹，双击 <code>{installer.login}</code>。按窗口提示完成登录；如提示邮箱或验证码，填写你自己的账号信息，看到登录成功提示后再继续。</p><p className="component-step-tip">{platform === 'mac' ? <>找不到文件夹：在 Finder 按 <kbd>⇧⌘G</kbd>，粘贴上面的安装目录并回车。</> : <>找不到文件夹：按 <kbd>Win+R</kbd>，粘贴上面的安装目录并回车。</>}</p><p className="component-step-tip">此登录用于读取 Tripo 项目；仅在浏览器登录 Tripo，不代表本地组件已经登录。</p></li>
          <li><strong>打开 Demo，登录 Garden</strong><p>双击桌面的 <code>{desktopEntry}</code>，或安装目录内的 <code>{installer.open}</code>。它会启动本地组件并打开 Garden 中的 Demo。按网页提示登录 Garden 内部账号，才能使用 AI 测评。</p><p className="component-step-tip">Tripo 登录用于读取模型，Garden 登录用于 AI 测评；首次使用需要分别完成。</p></li>
          <li><strong>确认连接，再导入模型</strong><p>如果浏览器询问“访问本地网络”，选择允许。回到 Demo 在“本地组件与帮助”中点击“重新连接”，左上角显示“已连接”后，即可导入模型并开始测评。</p></li>
        </ol>
        <p className="component-daily-use"><strong>以后怎么打开？</strong>双击桌面的 <code>{desktopEntry}</code> 即可。登录仍有效时，无需重复安装或登录。更新组件会保留已有模型和测评记录。</p>
        <details className="component-help-details" open={requested && embedded ? true : undefined}>
          <summary>下载没有开始？复制链接或使用备用下载</summary>
          <p>按 <kbd>{newTabKey}</kbd> 手动新建浏览器标签页，将下方地址粘贴到地址栏，按 Enter。</p>
          <label htmlFor={addressId}>安装包地址</label>
          <div className="component-download-copy-row"><input ref={address} id={addressId} aria-label="安装包地址" readOnly value={installerUrl} onFocus={event => event.currentTarget.select()}/><button type="button" onClick={() => void copy('address')}>复制下载地址</button></div>
          <details className="component-download-alternative"><summary>{platform === 'mac' ? 'Mac 终端' : 'PowerShell'}下载命令</summary><p>仅下载并校验安装包。下载完成后仍需解压，再按上面的步骤安装。</p><textarea ref={command} aria-label={platform === 'mac' ? 'Mac 终端下载命令' : 'PowerShell 下载命令'} readOnly value={downloadCommand} onFocus={event => event.currentTarget.select()}/><button type="button" onClick={() => void copy('command')}>复制下载命令</button></details>
        </details>
        <details className="component-help-details"><summary>安装后仍未连接，或提示未登录</summary><dl className="component-troubleshooting"><dt>一直显示未连接</dt><dd>在使用当前浏览器的同一台电脑上运行 <code>{installer.open}</code>。确认浏览器允许访问本地网络，再点击上方“重新连接”。</dd><dt>读取 Tripo 项目时提示未登录</dt><dd>重新运行安装目录内的 <code>{installer.login}</code>，完成 Tripo 账号登录后，再回到导入窗口刷新项目。</dd><dt>AI 测评提示需要登录</dt><dd>在浏览器完成 Garden 内部账号登录，再刷新 Demo 页面。</dd></dl></details>
        {platform === 'mac' ? <details className="component-help-details"><summary>Mac 提示无法打开安装脚本</summary><p>确认下载来源后，按 macOS“系统设置 → 隐私与安全性”的提示处理对应文件，详见包内 <code>INSTALL.md</code>。当前 Mac 包未作 Apple 公证，尚未进行真实 Mac 安装验收。</p></details> : null}
        {status ? <p className="component-download-status" role="status" aria-live="polite">{status}</p> : null}
      </div>
    </WorkspaceDialog>
  </>
}
