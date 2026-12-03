(function(root){
 const M=root.QingchangRecordingModel;
 const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const pad=value=>String(value).padStart(2,'0');
 function dateTime(value){
  if(!value)return '刚刚';
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return '刚刚';
  return `${date.getMonth()+1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
 }
 function durationWords(ms){
  const total=Math.max(0,Math.floor((Number(ms)||0)/1000));
  const hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),seconds=total%60;
  if(hours)return `${hours} 小时 ${minutes?`${minutes} 分 `:''}${seconds} 秒`.trim();
  if(minutes)return `${minutes} 分 ${seconds} 秒`;
  return `${seconds} 秒`;
 }
 function audioLabel(item){
  if(item.hasGameAudio&&item.hasMicrophone)return '系统声音 + 麦克风';
  if(item.hasGameAudio)return '系统声音';
  if(item.hasMicrophone)return '麦克风';
  return item.hasAudio?'有声音':'无声音';
 }
 function actualSize(item){
  const preset=M.preset(item.presetId);
  const width=item.width||preset.width,height=item.height||preset.height;
  const fps=item.fps?Number(item.fps).toFixed(1).replace(/\.0$/,''):String(preset.fps);
  return {resolution:`${width}×${height}`,fps:`${fps} 帧`};
 }
 const QUALITY_COPY={
  '1080p30':['省空间','1080p · 30帧'],
  '1080p60':['推荐流畅','1080p · 60帧'],
  '1440p60':['高清','2K · 60帧'],
  '720p30':['小体积','720p · 30帧'],
  '720p60':['小体积高刷','720p · 60帧'],
  '1440p30':['高分省资源','2K · 30帧']
 };
 const PRIMARY_QUALITY=['1080p30','1080p60','1440p60'];
 const MORE_QUALITY=['720p30','720p60','1440p30'];
 function qualitySummary(value){
  const [title,detail]=QUALITY_COPY[value]||QUALITY_COPY[M.DEFAULT_QUALITY];
  return `${title} ${detail.replaceAll(' · ','·')}`;
 }
 function qualityChoice(value,checked,disabled){
  const [title,detail]=QUALITY_COPY[value]||[value,''];
  return `<label class="recording-quality-card${checked?' is-selected':''}">
   <input type="radio" name="recording-quality" data-recording-setting="quality" value="${esc(value)}" ${checked?'checked':''} ${disabled}>
   <span><b>${esc(title)}</b><small>${esc(detail)}</small></span>
  </label>`;
 }
 function qualityChoices(values,selected,disabled){
  return values.map(value=>qualityChoice(value,selected===value,disabled)).join('');
 }
 function captureScopeChoices(selected,disabled){
  const choices=[
   ['window','仅录游戏窗口（推荐）','不会录到桌面'],
   ['monitor','录整个显示器（兼容兜底）','录制鼠标所在屏幕']
  ];
  return choices.map(([value,title,detail])=>`<label class="recording-choice recording-scope-choice">
   <input type="radio" name="recording-capture-scope" data-recording-setting="captureScope" value="${value}" ${selected===value?'checked':''} ${disabled}>
   <span><b>${title}</b><small>${detail}</small></span>
  </label>`).join('');
 }
 function switchRow(key,title,description,checked,disabled){
  return `<div class="recording-setting-row recording-switch-row">
   <div class="recording-setting-copy"><b>${esc(title)}</b><span>${esc(description)}</span></div>
   <label class="settings-switch recording-switch"><input type="checkbox" data-recording-setting="${key}" ${checked?'checked':''} ${disabled}><span class="settings-switch-track" aria-hidden="true"></span><span class="settings-switch-text">${checked?'已开启':'已关闭'}</span></label>
  </div>`;
 }
 function render(state,{status,viewerId='',viewerError='',shortcutBinder=null,shortcutState={},shortcutScopes={},settingsOpen=false,moreQualityOpen=null}={}){
  const runtime=status||{};
  const settings=M.normalizeSettings(runtime.settings||state.settings?.recording);
  const windowInfo=runtime.recordingWindow||{};
  const phase=runtime.phase||'idle';
  const recordings=M.normalizeRecordingList(runtime.recordings||state.recordings||[]);
  const viewer=recordings.find(item=>item.id===viewerId);
  const savedRecord=M.normalizeRecording(runtime.lastSaved||null);
  const busy=['starting','recording','saving'].includes(phase);
  const disabled=busy?'disabled':'';
  const backend=String(runtime.backend?.label||'Windows Graphics Capture · WASAPI 系统声音 · FFmpeg 合并');
  const wcapCommit=String(runtime.reference?.commit||'aa25ccb806d7a6e1c0bfdcca863aabcd8e9badfa').slice(0,8);
  const shortcut=runtime.savedShortcut||state.settings?.shortcuts?.recordToggle||M.DEFAULT_SHORTCUT;
  const shortcutBadge=root.QingchangShortcutModel?.badgeMarkup?.(shortcut)||esc(shortcut||'设快捷键');
  const shortcutStatus=shortcutState?.recordToggle;
  const primaryQuality=PRIMARY_QUALITY.includes(settings.quality);
  const currentQuality=qualitySummary(settings.quality);
  const folder=String(runtime.folder||settings.folder||'跟随文件存储');
  const monitorScope=settings.captureScope==='monitor';
  const captureReady=monitorScope||windowInfo.found===true;
  const drawerOpen=settingsOpen===true&&!busy;
  const showMoreQuality=primaryQuality?moreQualityOpen===true:moreQualityOpen!==false;
  const autoAdjusted=settings.autoAdjustedFrom?`<div class="notice warn">上次录制电脑吃力，已自动调到 ${esc(M.preset(settings.quality).label.replace(' · ',' '))}。你仍可以手动改回更高画质。</div>`:'';
  const found=windowInfo.found===true;
  const windowMinimized=windowInfo.minimized===true||windowInfo.sizeReliable===false;
  const windowDetail=windowMinimized
   ? '游戏窗口已最小化 · 切回游戏后按原分辨率录制'
   : found
   ? `${windowInfo.width&&windowInfo.height?`${windowInfo.width}×${windowInfo.height}`:'窗口尺寸将在连接时读取'}${windowInfo.fullscreen?' · 全屏':''}`
   : String(windowInfo.message||'进入游戏后重新检测窗口。');
  const captureScopeDetail=monitorScope
   ? '整个显示器 · 开录时按鼠标所在屏幕确定范围'
   : windowMinimized?'游戏窗口已最小化'
   : `${found?'游戏窗口':'等待游戏窗口'}${windowInfo.width&&windowInfo.height?` · ${windowInfo.width}×${windowInfo.height}`:''}`;
  const message=String(runtime.message||'').trim();
  const warning=runtime.warning?`<div class="recording-warning" role="status"><b>${runtime.warning.code==='frozen'?'画面可能停住了':runtime.warning.code==='black'?'画面持续发黑':'录制提醒'}</b><span>${esc(runtime.warning.message)}</span></div>`:'';
  const diskConfirm=runtime.diskConfirm?`<div class="recording-confirm-audio recording-confirm-disk"><div><b>硬盘空间不太够</b><p>${esc(runtime.message||'硬盘剩余空间不足，仍可继续录制。')}。如果继续，空间用完前轻场会自动保存已经录下的部分。</p></div><div class="recording-confirm-actions"><button class="btn" data-act="recording-cancel-disk">先不录</button><button class="btn primary" data-act="recording-confirm-disk-start">仍然录制</button></div></div>`:'';
  const audioConfirm=runtime.needsAudioConfirm?`<div class="recording-confirm-audio"><div><b>先确认会录到什么声音</b><p>轻场录的是电脑正在播放的全部声音，没法只录游戏。开启“系统声音”后，浏览器、语音、系统提示音也会进入录像；麦克风仍单独控制。</p></div><div class="recording-confirm-actions"><button class="btn" data-act="recording-cancel-audio">先不录</button><button class="btn primary" data-act="recording-confirm-audio-start">知道了，开始录制</button></div></div>`:'';
  const recordRows=recordings.length?recordings.map(item=>{
   const size=actualSize(item);
   const recordWarning=item.warning&&String(runtime.warning?.message||'')!==item.warning?`<p class="recording-file-warning" role="status">${esc(item.warning)}</p>`:'';
   const recoveryProgress=runtime.recovery?.id===item.id?`<div class="recording-recovery-progress"><progress max="100" value="${Number(runtime.recovery.percent)||0}"></progress><span>${Math.round(Number(runtime.recovery.percent)||0)}%</span></div>`:'';
   return `<article class="recording-file${item.missing?' is-missing':''}" title="${esc(item.fileName)}">
    <div class="recording-file-main">
     <div class="recording-file-headline"><time>${esc(dateTime(item.createdAt))}</time><strong>${esc(durationWords(item.durationMs))}</strong></div>
     <div class="recording-file-meta"><span>${esc(size.resolution)}</span><span>${esc(size.fps)}</span><span>${esc(M.formatBytes(item.fileSize))}</span><span class="recording-audio-state${item.hasAudio?' is-on':''}">${esc(audioLabel(item))}</span></div>
     <small class="recording-file-name" title="${esc(item.fileName)}">${esc(item.fileName||'录像')}${item.missing?' · 文件已移动或删除':''}</small>
     ${recordWarning}
     ${item.audioPending?`<div class="recording-recovery-copy"><b>声音待恢复</b><span>这段录像的声音没保存上，点这里找回来。</span></div>`:''}
     ${recoveryProgress}
    </div>
    <div class="recording-file-actions">
     <button class="btn sm recording-file-play" data-act="recording-play" data-id="${esc(item.id)}" ${item.missing?'disabled':''}>播放</button>
     <button class="btn sm recording-file-highlight" data-act="recording-highlight" data-id="${esc(item.id)}" title="自动识别本段录像中的击杀与灭队，不修改原文件" ${item.missing?'disabled':''}>提取高光</button>
     ${item.audioPending?`<button class="btn sm primary" data-act="recording-recover" data-id="${esc(item.id)}" ${runtime.recovery?'disabled':''}>恢复声音</button>`:''}
     <button class="btn sm recording-file-delete" data-act="recording-remove" data-id="${esc(item.id)}" ${disabled}>${item.missing?'从列表移除':'删除'}</button>
    </div>
   </article>`;
  }).join(''):'<div class="recording-empty"><b>还没有录像</b><p>完成第一局后，录像会按时间排列在这里。</p></div>';

  let stateKicker='准备录制';
  let stateTitle='';
  let stateDetail='';
  let mainActions='';
  if(phase==='recording'){
   stateKicker='正在录制';
   stateTitle=`<span class="recording-live-lockup"><i class="recording-live-dot" aria-hidden="true"></i><strong data-recording-clock>${esc(M.formatDuration(runtime.elapsedMs||0))}</strong></span>`;
   stateDetail=monitorScope?'整个显示器 · 切换窗口时会录到桌面内容':(windowMinimized?windowDetail:found?`三角洲行动 · ${windowDetail}`:(message||'正在读取游戏窗口'));
   mainActions=`<button class="btn danger recording-main-button" data-act="recording-stop">结束并保存</button>`;
  }else if(phase==='saving'){
   const percent=Math.max(0,Math.min(100,Math.round(Number(runtime.saveProgress?.percent)||0)));
   stateKicker='正在保存';
   stateTitle='正在保存录像';
   stateDetail=message||'完成后会出现在最近录像中。';
   mainActions=`<div class="recording-save-progress"><progress max="100" value="${percent}" aria-label="保存进度"></progress><span>${percent}%</span></div><button class="btn recording-main-button" disabled>正在保存录像</button>`;
  }else if(phase==='starting'){
   stateKicker=monitorScope?'兼容兜底':'准备连接';
   stateTitle=monitorScope?'正在连接鼠标所在显示器…':'正在连接游戏窗口…';
   stateDetail=message||(monitorScope?'轻场会录制鼠标所在整个显示器。':'轻场只会录制三角洲行动窗口。');
   mainActions=`<button class="btn recording-main-button" disabled>正在连接…</button>`;
  }else if(phase==='saved'&&savedRecord){
   stateKicker='已保存';
   stateTitle=`录像已保存 <em>· ${esc(durationWords(savedRecord.durationMs))}</em>`;
   stateDetail='可以立即回看这一局，也可以继续录制下一局。';
   mainActions=`<button class="btn primary recording-main-button" data-act="recording-play" data-id="${esc(savedRecord.id)}" ${savedRecord.missing?'disabled':''}>播放录像</button><button class="btn recording-secondary-button" data-act="recording-highlight" data-id="${esc(savedRecord.id)}" ${savedRecord.missing?'disabled':''}>提取本局高光</button><button class="btn recording-secondary-button" data-act="recording-start" ${captureReady?'':'disabled'}>再次录制</button>`;
  }else if(phase==='error'){
   const listWriteFailed=runtime.warning?.code==='record'&&savedRecord;
   const folderWriteFailed=!listWriteFailed&&/这个位置存不了文件|保存目录没有写入权限|保存目录不能写入|保存目录不存在|磁盘空间不够/.test(message);
   stateKicker=listWriteFailed?'录像已保存':'录制失败';
   stateTitle=listWriteFailed?`录像已保存 <em>· ${esc(durationWords(savedRecord.durationMs))}</em>`:(captureReady?'这次没有保存成功':`<span class="recording-missing-title">还没找到三角洲行动</span><button class="recording-inline-action" data-act="recording-refresh-window">重新检测</button>`);
   stateDetail=listWriteFailed?'文件已经保存在保存目录里，但最近录像列表没记下来。请点“打开保存目录”查看文件。':folderWriteFailed?'这个文件夹存不了录像，换一个再试':message.replace(/^录像保存失败：/,'')||'请检查游戏窗口、保存目录和磁盘空间后重试。';
   mainActions=listWriteFailed
     ? `<button class="btn primary recording-main-button" data-act="recording-play" data-id="${esc(savedRecord.id)}" ${savedRecord.missing?'disabled':''}>播放录像</button><button class="btn recording-secondary-button" data-act="recording-open-folder">打开保存目录</button>`
     : folderWriteFailed
     ? `<button class="btn primary recording-main-button" data-act="recording-choose-folder">更换目录</button><button class="btn recording-secondary-button" data-act="recording-open-folder">打开保存目录</button>`
     : `<button class="btn primary recording-main-button" data-act="recording-start" ${captureReady?'':'disabled'}>${captureReady?'重试录制':'开始录制'}</button>${captureReady?'<button class="btn recording-secondary-button" data-act="recording-open-folder">打开保存目录</button>':''}`;
  }else if(captureReady){
   stateKicker=monitorScope?'兼容兜底':'准备录制';
   stateTitle=monitorScope?'准备录制整个显示器':'已找到三角洲行动';
   stateDetail=monitorScope?'开录时录制鼠标所在显示器，结束并保存后得到一段 MP4 视频':windowMinimized?windowDetail:`${windowDetail} · 开打时开始，结束后保存成一段 MP4 视频`;
   mainActions=`<button class="btn primary recording-main-button" data-act="recording-start">开始录制</button>`;
  }else{
   stateKicker='等待游戏';
   stateTitle=`<span class="recording-missing-title">还没有找到三角洲行动</span><button class="recording-inline-action" data-act="recording-refresh-window">重新检测</button>`;
   stateDetail=windowDetail;
   mainActions=`<button class="btn primary recording-main-button" data-act="recording-start" disabled>开始录制</button>`;
  }

  return `<div class="recording-page" data-recording-phase="${phase}">
   <div class="recording-recordings-view">
   <section class="recording-console" data-mode="${phase}" aria-label="对局录屏录制台">
    <div class="recording-console-state">
     <span class="recording-console-kicker">${esc(stateKicker)}</span>
     <div class="recording-console-title">${stateTitle}</div>
     <p>${esc(stateDetail)}</p>
    </div>
    <div class="recording-console-control">
     <div class="recording-console-actions">${mainActions}</div>
     <span class="recording-shortcut-note">快捷键 ${shortcutBadge}</span>
    </div>
   </section>
   <section class="recording-highlight-handoff" aria-label="高光剪辑承接">
    <div>
     <b>高光剪辑 · 自动挑出击杀与灭队</b>
     <p>本机离线识别击杀横幅与枪声，自动剔除助攻和小兵；支持轻场录屏、N 卡即时回放与 OBS 录像，不会修改原文件。</p>
    </div>
    <button class="btn sm" data-act="recording-subpage" data-subpage="highlight">进入高光剪辑</button>
   </section>
   ${noticeMarkup(phase,runtime,found)}
   ${warning}${diskConfirm}${audioConfirm}
   <section class="recording-settings-shell" data-recording-settings-shell>
    <button type="button" class="recording-settings-summary" data-act="recording-toggle-settings" aria-expanded="${drawerOpen}" ${busy?'disabled':''}>
      <span class="recording-settings-summary-main"><b>${busy?'录制中已收起设置':currentQuality}</b><small>${busy?'结束录制后再调整画质、范围、声音和保存位置':`${esc(captureScopeDetail)} · 游戏音${settings.gameSound?'开':'关'} · 麦克风${settings.microphone?'开':'关'} · 存至 ${esc(folder)}`}</small></span>
      <span class="recording-settings-summary-action">${drawerOpen?'收起':'调整设置'}<i class="qc-collapse-caret" aria-hidden="true"></i></span>
    </button>
    <div class="qc-collapse${drawerOpen?' is-open':''}" data-recording-settings-collapse aria-hidden="${!drawerOpen}">
     <div>
      <section class="recording-settings-drawer" aria-label="录制设置">
       ${autoAdjusted}
       <div class="recording-setting-row recording-quality-row">
        <div class="recording-setting-copy"><b>常用画质</b><span>选一个适合当前电脑的档位，录像分辨率以${monitorScope?'鼠标所在显示器':'游戏窗口'}为准。</span></div>
        <div class="recording-quality-grid" role="radiogroup" aria-label="常用画质">${qualityChoices(PRIMARY_QUALITY,settings.quality,disabled)}</div>
       </div>
       <div class="recording-more-quality">
        <button type="button" class="recording-more-quality-toggle${showMoreQuality?' is-open':''}" data-act="recording-toggle-more-quality" aria-expanded="${showMoreQuality}" ${disabled}><span>更多画质<i class="qc-collapse-caret" aria-hidden="true"></i></span><small>${showMoreQuality?'收起':'720p 和 2K · 30帧'}</small></button>
        <div class="qc-collapse${showMoreQuality?' is-open':''}" data-recording-more-quality aria-hidden="${!showMoreQuality}">
         <div><div class="recording-quality-grid recording-quality-grid-more" role="radiogroup" aria-label="更多画质">${qualityChoices(MORE_QUALITY,settings.quality,disabled)}</div></div>
        </div>
       </div>
       <div class="recording-setting-row recording-scope-row">
        <div class="recording-setting-copy"><b>录制范围</b><span>默认只录游戏窗口；窗口捕获失败或全屏不兼容时，可改为录制整个显示器。</span></div>
        <div class="recording-choice-group recording-scope-group" role="radiogroup" aria-label="录制范围">${captureScopeChoices(settings.captureScope,disabled)}</div>
       </div>
       ${monitorScope?`<div class="recording-scope-warning" role="status"><b>兼容兜底模式</b><span>会录制鼠标所在整个显示器，切出游戏时会录到桌面内容；建议在游戏屏幕内按快捷键开录，仅在游戏窗口录不到或全屏不兼容时切换使用。</span></div>`:''}
       <div class="recording-settings-columns">
        <div>
         ${switchRow('gameSound','系统声音','会收录默认播放设备的全部声音，包括游戏、浏览器和系统提示音。',settings.gameSound,disabled)}
         ${switchRow('microphone','麦克风','单独录制麦克风，默认关闭。',settings.microphone,disabled)}
         ${switchRow('autoWithStream','开播时自动录屏','开播计时时自动开始录屏，下播时自动保存。',settings.autoWithStream,disabled)}
        </div>
        <div>
         <div class="recording-setting-row recording-folder-row">
          <div class="recording-setting-copy"><b>保存位置</b><span>录像保存到“文件存储”里的“对局录像”文件夹；第一次保存时自动创建。</span></div>
          <div class="recording-folder-control"><button class="btn sm" data-act="recording-open-folder" ${disabled}>打开文件夹</button><button class="btn sm" data-act="recording-choose-folder" ${disabled}>更换目录</button></div>
         </div>
         <div class="recording-setting-row recording-shortcut-row">
          <div class="recording-setting-copy"><b>录制快捷键</b><span>在游戏里也能开始和结束录制。</span></div>
          <div class="recording-shortcut-control">${shortcutBadge}<button class="btn sm" data-act="shortcut-capture" data-action="recordToggle" ${disabled}>${shortcutBinder?.action==='recordToggle'&&shortcutBinder.phase==='capturing'?'请按键…':'修改快捷键'}</button></div>
          ${shortcutBinder?.action==='recordToggle'&&root.QingchangSettingsPage?.shortcutBinderMarkup?root.QingchangSettingsPage.shortcutBinderMarkup(shortcutBinder,shortcut):''}
         </div>
         ${shortcutStatus&&!shortcutStatus.unbound&&shortcutStatus.ok===false?`<div class="notice warn">快捷键未启用：${esc(shortcutStatus.message||'输入监听未启动')}。</div>`:''}
        </div>
       </div>
       <details class="recording-tech-details"><summary>录制方式与来源</summary><p class="recording-footnote">画面：Windows Graphics Capture ${monitorScope?'采集鼠标所在整个显示器；切出游戏时可能录到桌面内容':'只采集游戏窗口，不录桌面'}；始终使用纯显卡捕获与编码，不会再回退到 GDI 或 CPU 软件编码。声音：WASAPI 采集全部系统播放声音，麦克风单独控制。保存：FFmpeg 只负责合并音轨。</p><p class="recording-footnote">录制方式：${esc(backend)}。窗口捕获与封装参考 wcap ${esc(wcapCommit)}；录制组件随轻场交付，不需要安装 OBS。</p></details>
      </section>
     </div>
    </div>
   </section>
   <section class="card recording-recent">
    <div class="recording-section-head"><div><h2>最近录像</h2><p>${recordings.length} 个录像 · 按录制时间倒序</p></div><button class="btn sm" data-act="recording-open-folder">打开保存目录</button></div>
    <div class="recording-file-list">${recordRows}</div>
   </section>
   ${viewer?`<div class="recording-viewer-backdrop" data-recording-viewer-backdrop><section class="recording-viewer" role="dialog" aria-modal="true" aria-label="${esc(viewer.fileName)}" tabindex="-1"><header class="recording-viewer-head"><div><small>轻场录像查看器</small><h2 title="${esc(viewer.fileName)}">${esc(viewer.fileName)}</h2><p>${esc(durationWords(viewer.durationMs))} · ${esc(M.qualityLabel(viewer))}</p></div><div class="recording-viewer-head-actions"><button class="btn sm primary" data-act="recording-close-viewer">关闭</button></div></header><div class="recording-viewer-stage">${viewer.missing||!viewer.url?'<div class="recording-viewer-error">录像文件已被移动或删除，请重新选择保存目录或在文件管理器中查找。</div>':viewerError?`<div class="recording-viewer-error">${esc(viewerError)}</div>`:`<video class="recording-viewer-video" src="${esc(viewer.url)}" controls autoplay playsinline></video>`}</div><footer class="recording-viewer-foot"><span>按 Esc 关闭</span><span>${esc(M.qualityLabel(viewer))}</span></footer></section></div>`:''}
   </div>
  </div>`;
 }
 function noticeMarkup(phase,runtime,found){
  const text=String(runtime.message||'').trim();
  if(!text)return '';
  if(phase==='recording'||phase==='saving'||phase==='starting'||phase==='error')return '';
  if(!found&&/正在读取游戏窗口/.test(text))return '';
  if(text==='录像已保存')return '';
  return `<div class="recording-inline-notice" role="status">${esc(text)}</div>`;
 }
 const api={render,durationWords,dateTime,audioLabel};
 root.QingchangRecordingPage=api;
 if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
