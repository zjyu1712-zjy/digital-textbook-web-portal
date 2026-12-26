'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  };
  const storageKey = 'shuye-conversion-tasks-v1';
  const terminal = new Set(['ready', 'needs_attention', 'failed', 'cancelled', 'interrupted']);
  const stageLabels = {
    estimating: '估算处理量',
    queued: '等待处理', running: '正在处理', extracting: '读取资料', inventory: '核对资料清单',
    planning: '确定学习结构', generating: '构建学习内容', reviewing: '核查内容与来源', sampling: '独立抽样对读',
    validating: '检查与打包', testing: '检验学习页面', ready: '可以下载',
    needs_attention: '需要补充核对', failed: '转换未完成', cancelled: '已取消', interrupted: '处理中断'
  };
  const progress = [
    ['queued', '任务已提交', '等待服务安排处理'],
    ['extracting', '读取与核对资料', '识别页面、结构及资料关系'],
    ['planning', '确定学习结构', '依据学习任务与资料建立范围'],
    ['generating', '构建学习内容', '保留实质讲解、原题与答案出处'],
    ['reviewing', '核查内容与来源', '独立核对覆盖情况和解答'],
    ['sampling', '独立抽样对读', '先读原页，再核对知识点、总结与重点'],
    ['validating', '打包与功能检查', '检查结构、公式与离线学习功能'],
    ['ready', '下载学习页面', '交付一个可以离线打开的 HTML']
  ];
  const roles = [
    ['textbook', '教材'], ['teacher_slides', '教师课件'], ['outline', '提纲'],
    ['solution', '配套答案与解析'], ['exam', '真题试卷'], ['question_bank', '题库'], ['auxiliary', '其他辅助资料']
  ];
  const reviewRoles = [['learning_record', '学习记录（完整备份 JSON）'], ['course_snapshot', '原课程快照（HTML / JSON）']];
  const documentFormats = ['pdf', 'txt', 'md', 'docx', 'pptx'];
  const taskNames = { textbook: '数字教材', 'exam-prep': '比赛 / 考试备考', 'targeted-review': '学习记录复盘' };
  const learningTask = () => document.querySelector('input[name="learningTask"]:checked').value;
  const isReview = () => learningTask() === 'targeted-review';
  const extension = file => file.name.split('.').pop().toLowerCase();
  const state = {
    config: null, files: [], submitting: false, task: null, job: null,
    tasks: [], selectedId: null, pollTimer: null, requestVersion: 0, pollVersion: 0, storageWarning: false
  };

  function showMessage(target, message) {
    const node = byId(target);
    node.textContent = message || '';
    node.hidden = !message;
  }
  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  function formatDate(raw) {
    if (!raw) return '';
    const date = new Date(typeof raw === 'number' && raw < 1e12 ? raw * 1000 : raw);
    return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  }
  function cleanError(error, fallback = '暂时无法完成操作，请稍后重试。') {
    if (error && typeof error.userMessage === 'string') return error.userMessage.slice(0, 2000);
    if (error && error.name === 'AbortError') return '连接等待超时，请重试。已经提交的任务仍可能继续处理。';
    return fallback;
  }
  function statusText(status) { return stageLabels[status] || '正在处理'; }
  function safeTask(raw) {
    return raw && typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(raw.id)
      && typeof raw.token === 'string' && /^[a-zA-Z0-9._~-]{8,512}$/.test(raw.token)
      ? { id: raw.id, token: raw.token } : null;
  }
  function loadTasks() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      if (Array.isArray(saved.tasks)) {
        const ids = new Set();
        state.tasks = saved.tasks.map(safeTask).filter(task => task && !ids.has(task.id) && ids.add(task.id));
      }
      state.selectedId = state.tasks.some(task => task.id === saved.selectedId) ? saved.selectedId : null;
    } catch (_) {
      warnStorage();
    }
  }
  function warnStorage() {
    if (state.storageWarning) return;
    state.storageWarning = true;
    showMessage('global-message', '这个浏览器无法保留任务入口。请保持本页打开并及时下载成品；关闭页面后可能无法恢复任务。');
  }
  function saveTasks() {
    try {
      const payload = JSON.stringify({ tasks: state.tasks, selectedId: state.selectedId });
      localStorage.setItem(storageKey, payload);
      if (localStorage.getItem(storageKey) !== payload) warnStorage();
    } catch (_) { warnStorage(); }
    renderSavedTasks();
  }
  function renderSavedTasks() {
    byId('task-count').textContent = String(state.tasks.length);
    byId('saved-list').replaceChildren();
    if (!state.tasks.length) {
      byId('saved-list').append(el('p', 'subtle', '还没有保留的任务。提交转换后，任务入口会保存在当前浏览器。'));
      return;
    }
    [...state.tasks].reverse().forEach((task, index) => {
      const button = el('button', 'saved-task', `转换任务 ${state.tasks.length - index}`);
      button.type = 'button';
      button.dataset.taskId = task.id;
      const current = state.job && task.id === state.task?.id;
      button.append(el('span', '', current ? `${state.job.title || '未命名教材'} · ${statusText(state.job.status)}` : `任务标识 ${task.id.slice(0, 10)}… · 点击读取状态`));
      button.addEventListener('click', () => openTask(task, true));
      byId('saved-list').append(button);
    });
  }
  async function api(path, options = {}, task = null, timeout = 30000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    const headers = new Headers(options.headers || {});
    if (task) headers.set('Authorization', `Bearer ${task.token}`);
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    try {
      const response = await fetch(path, { ...options, headers, signal: controller.signal, credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) {
        let message = '服务暂时无法处理此操作，请稍后重试。';
        try {
          const body = await response.json();
          if (typeof body.error === 'string') message = body.error;
        } catch (_) {
          if (response.status === 413) message = '资料总体积超过服务限制，请减少文件后重试。';
          if (response.status === 404) message = '任务不存在或已到期清理。';
        }
        const error = new Error('Request did not complete');
        error.userMessage = message;
        error.httpStatus = response.status;
        throw error;
      }
      return response;
    } finally { clearTimeout(timer); }
  }
  function taskPath(task = state.task) { return `/api/jobs/${encodeURIComponent(task.id)}`; }
  async function loadConfig() {
    byId('refresh-service').disabled = true;
    try {
      const response = await api('/api/config');
      const config = await response.json();
      if (!config || typeof config.ready !== 'boolean' || !config.limits || !['openai', 'bailian'].includes(config.providerId)) throw new Error('Invalid configuration');
      if (state.config?.providerId !== config.providerId) byId('consent').checked = false;
      state.config = config;
      const ready = config.ready;
      byId('service-status').classList.toggle('is-ready', ready);
      byId('service-title').textContent = ready ? '转换服务已就绪' : '转换服务尚未启用';
      const reasons = Array.isArray(config.reasons) ? config.reasons.filter(reason => typeof reason === 'string') : [];
      byId('service-detail').textContent = ready
        ? '选择学习任务与资料后即可提交。服务会分批处理内容，通过检查后提供下载。'
        : (reasons.join(' ') || '管理员尚未完成转换服务配置。') + ' 你仍可先选择文件、设置资料关系。';
      byId('refresh-service').hidden = ready;
      updateTaskView();
      const hours = Number(config.retentionHours);
      const retention = Number.isFinite(hours) && hours > 0 ? `${hours} 小时` : '服务规定的期限';
      byId('retention-note').textContent = `资料和成品自提交起保留 ${retention}，随后自动清理。你也可以在任务页面主动删除，请及时下载成品。`;
      byId('consent-retention').textContent = `资料和成品自提交起保留 ${retention}，也可在任务页面主动删除。`;
      byId('skill-version').textContent = typeof config.skillVersion === 'string' ? `转换组件 ${config.skillVersion}` : '转换组件版本未提供';
      byId('provider-name').textContent = typeof config.provider === 'string' && config.provider ? config.provider : '模型服务（待确认）';
      byId('access-code-field').hidden = !config.accessCodeRequired;
      byId('access-code').required = Boolean(config.accessCodeRequired);
      validateChosenFiles();
      if (state.job) renderJob(state.job);
    } catch (error) {
      state.config = null;
      byId('service-status').classList.remove('is-ready');
      byId('service-title').textContent = '暂时无法连接转换服务';
      byId('service-detail').textContent = '可以先准备资料。恢复连接后重新检查服务状态，再提交转换。';
      byId('refresh-service').hidden = false;
    } finally {
      byId('refresh-service').disabled = false;
      updateSubmit();
    }
  }
  function supportedFormats() {
    if (isReview()) return ['json', 'html', 'htm'];
    const formats = state.config?.formats;
    return Array.isArray(formats) && formats.length ? formats.map(value => String(value).toLowerCase().replace(/^\./, '')).filter(value => documentFormats.includes(value)) : documentFormats;
  }
  function updateTaskView() {
    const task = learningTask(), review = isReview();
    const descriptions = {
      textbook: '上传教材与配套资料，保留完整内容、原题和答案出处。',
      'exam-prep': '以题库为起点，结合学习基础、天数和每天可用时间，安排备考内容与练习。',
      'targeted-review': '根据完整学习备份，找出当前仍不懂的题，结合对应原课程生成独立复盘专题。'
    };
    byId('task-description').textContent = descriptions[task];
    byId('materials-description').textContent = review ? '需要完整学习备份与对应原课程，不能只上传错题导出或未保存草稿。' : task === 'exam-prep' ? '至少上传一份题库并选为“题库”；可同时上传教材、提纲、真题或解析，也可以只用题库开始。' : '一本教材就可以开始，也可以加入课件、提纲、解析或真题。';
    byId('preparation-fields').hidden = task === 'textbook';
    byId('review-upload-guide').hidden = !review;
    byId('title-hint').textContent = review ? '选填，默认命名为学习记录复盘专题' : '选填，默认使用主资料文件名';
    byId('format-note').textContent = review ? '完整备份仅接受 JSON；原课程接受 HTML 或课程 JSON。JSON 会在本机只读辨别类型，无法辨别时请在文件行选择正确类型；不会运行上传 HTML。' : 'Word、PPT 简单文稿可尝试直接上传；含复杂图形或公式时，请先在原应用导出为 PDF。扫描件的清晰度会影响识别结果。';
    byId('scope').placeholder = review ? '选填：补充当前困惑、想重点理解的内容。复盘对象以备份中当前仍不懂的题为准。' : task === 'exam-prep' ? '例如：准备比赛初赛；重点练习计算题，结合提纲安排学习。' : '默认完整处理所上传的资料。也可说明：只转换第 1–3 章；以教师课件为主，教材补充推导。';
    const formats = supportedFormats(), limits = state.config?.limits;
    byId('file-input').accept = formats.map(type => `.${type}`).join(',');
    byId('file-input').setAttribute('aria-label', review ? '选择完整学习备份 JSON 与对应原学习 HTML 或课程 JSON' : '选择教材、题库和配套资料');
    const fileCount = review
      ? (limits && limits.maxFiles < 2 ? '复盘暂不可用，需 2 份文件，当前仅允许 1 份' : '需 2 份文件')
      : (limits ? `最多 ${limits.maxFiles} 份` : '可一次选择多份资料');
    const sizes = limits ? ` · 单份 ${formatSize(limits.maxFileBytes)} · 共 ${formatSize(limits.maxTotalBytes)}` : '';
    byId('upload-limits').textContent = `${formats.join(' / ').toUpperCase()} · ${fileCount}${sizes}`;
    updateModeHint();
    renderFiles();
  }
  function updateModeHint() {
    const hints = {
      auto: isReview() ? '根据当前仍不懂的题组织复盘内容，结合原课程核对。' : learningTask() === 'exam-prep' ? '根据题库与配套资料安排学习结构。' : '只上传一本教材时，默认按教材目录组织。',
      textbook: '完整展开教材，配套资料用于解释、解析与补充。',
      slides: '以标记的教师主课件组织学习内容，教材补充解释。',
      outline: '覆盖提纲各条目，结合教材展开实质讲解。',
      combined: isReview() ? '结合原课程与学习记录组织复盘，两份文件都仅用于对照。' : '请标记主资料，并在补充要求中说明重要的主次关系。'
    };
    byId('mode-hint').textContent = hints[byId('material-mode').value];
  }
  function learningIssue() {
    if (learningTask() === 'textbook') return '';
    if (byId('learner').value.length > 1000) return '学习基础与使用设备说明不能超过 1000 字。';
    const days = Number(byId('study-days').value), minutes = Number(byId('minutes-per-day').value);
    if (!Number.isInteger(days) || days < 1 || days > 60) return '计划学习天数请输入 1–60 之间的整数。';
    if (!Number.isInteger(minutes) || minutes < 10 || minutes > 1440) return '每天可用时间请输入 10–1440 之间的整数分钟数。';
    return '';
  }
  function fileIssue() {
    const limits = state.config?.limits;
    if (isReview() && limits && limits.maxFiles < 2) return '复盘需要 2 份文件，请联系管理员调高单次上传数量上限。';
    if (!state.files.length) return '';
    const total = state.files.reduce((sum, entry) => sum + entry.file.size, 0);
    if (limits && state.files.length > limits.maxFiles) return `一次最多上传 ${limits.maxFiles} 份资料，请移除多余文件。`;
    const unsupported = state.files.find(entry => !supportedFormats().includes(extension(entry.file)));
    if (unsupported) return `当前“${taskNames[learningTask()]}”暂不支持“${unsupported.file.name}”的文件格式，请移除该文件或切换到对应学习任务。`;
    const empty = state.files.find(entry => entry.file.size === 0);
    if (empty) return `“${empty.file.name}”为空文件，请重新选择有效资料。`;
    const oversize = limits && state.files.find(entry => entry.file.size > limits.maxFileBytes);
    if (oversize) return `“${oversize.file.name}”超过单份 ${formatSize(limits.maxFileBytes)} 的限制。`;
    if (limits && total > limits.maxTotalBytes) return `资料总体积超过 ${formatSize(limits.maxTotalBytes)}，请减少文件后再提交。`;
    if (state.files.some(entry => entry.identifying)) return '正在本机辨别 JSON 文件类型，请稍候。';
    const allowedRoles = (isReview() ? reviewRoles : roles).map(([role]) => role);
    const wrongRole = state.files.find(entry => !allowedRoles.includes(entry.role));
    if (wrongRole) return `请为“${wrongRole.file.name}”选择当前学习任务对应的资料类型；不适用的文件请移除。`;
    if (isReview()) {
      const wrongFormat = state.files.find(entry => entry.role === 'learning_record' && extension(entry.file) !== 'json');
      if (wrongFormat) return `“${wrongFormat.file.name}”不能作为完整学习备份：学习记录必须是 JSON，请选择正确类型或移除。`;
      if (state.files.length !== 2 || state.files.filter(entry => entry.role === 'learning_record').length !== 1 || state.files.filter(entry => entry.role === 'course_snapshot').length !== 1) return '学习记录复盘需要恰好一份完整学习备份 JSON 和一份对应原学习 HTML 或课程 JSON，请检查资料类型并移除多余文件。';
      if (state.files.some(entry => entry.primary || entry.usage !== 'reference')) return '复盘的两份文件都应仅用于对照，无需主资料。请重新选择对应的复盘资料类型。';
      return '';
    }
    if (learningTask() === 'exam-prep' && !state.files.some(entry => entry.role === 'question_bank')) return '比赛 / 考试备考至少需要一份题库，请上传题库并将资料类型选为“题库”。';
    if (!state.files.some(entry => entry.primary)) return '请至少标记一份主资料，明确学习内容以什么为准。';
    return '';
  }
  function validateChosenFiles() { showMessage('file-error', fileIssue()); }
  function updateSubmit() {
    const hasFiles = state.files.length > 0;
    const consent = byId('consent').checked;
    const access = !state.config?.accessCodeRequired || byId('access-code').value.trim().length > 0;
    const issue = fileIssue();
    const formIssue = learningIssue();
    showMessage('learning-error', formIssue);
    byId('submit-job').disabled = state.submitting || !state.config?.ready || !hasFiles || !consent || !access || Boolean(issue || formIssue);
    byId('submit-label').textContent = state.submitting ? '正在安全提交资料…' : ({ textbook: '开始转换', 'exam-prep': '生成备考学习页', 'targeted-review': '生成复盘专题' }[learningTask()]);
    let hint = '资料会分批处理并检查，内容较多或题目较复杂时需要更多时间。';
    if (state.submitting) hint = '请保持本页打开，收到任务确认后可稍后返回查看。';
    else if (!state.config?.ready) hint = '服务尚未就绪，当前不能提交转换。';
    else if (!hasFiles) hint = isReview() ? '先选择完整学习备份与对应的原课程文件。' : '先选择本次学习使用的资料。';
    else if (issue) hint = '请先处理上方资料提示。';
    else if (formIssue) hint = '请先检查学习天数、每天可用时间和基础说明。';
    else if (!access) hint = '请输入服务管理员提供的访问码。';
    else if (!consent) hint = '请先阅读并确认资料处理授权。';
    byId('submit-hint').textContent = hint;
  }
  function chooseFiles(files) {
    if (state.submitting) return;
    let duplicates = 0;
    for (const file of files) {
      if (state.files.some(entry => entry.file.name === file.name && entry.file.size === file.size && entry.file.lastModified === file.lastModified)) { duplicates += 1; continue; }
      const isFirst = !state.files.length;
      const id = globalThis.crypto?.randomUUID ? crypto.randomUUID() : `file-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const review = isReview(), json = review && extension(file) === 'json';
      const entry = { id, file, role: review ? (['html', 'htm'].includes(extension(file)) ? 'course_snapshot' : '') : learningTask() === 'exam-prep' ? 'question_bank' : 'textbook', primary: !review && isFirst, usage: review ? 'reference' : 'explanation', purpose: '', identifying: json };
      state.files.push(entry);
      if (json) identifyReviewJSON(entry);
    }
    showMessage('submit-error', duplicates ? `已跳过 ${duplicates} 份名称、大小和修改时间均相同的重复选择；内容不同的文件请使用不同名称。` : '');
    renderFiles();
  }
  async function identifyReviewJSON(entry) {
    try {
      if (entry.file.size > (state.config?.limits.maxFileBytes || 25 * 1024 * 1024)) return;
      const data = JSON.parse(await entry.file.text());
      if (data && data.format === 'digital-textbook-backup') entry.role = 'learning_record';
      else if (data && [1, 2].includes(data.schemaVersion) && typeof data.id === 'string' && Array.isArray(data.chapters) && Array.isArray(data.questions)) entry.role = 'course_snapshot';
    } catch (_) { /* An unrecognized JSON stays visible and requires an explicit role choice. */ }
    finally {
      entry.identifying = false;
      if (state.files.includes(entry)) renderFiles();
    }
  }
  function renderFiles() {
    const list = byId('file-list');
    const review = isReview();
    list.replaceChildren();
    state.files.forEach((entry, index) => {
      const row = el('div', 'file-row');
      row.dataset.fileId = entry.id;
      const top = el('div', 'file-top');
      top.append(el('span', 'file-type', entry.file.name.split('.').pop().slice(0, 5).toUpperCase()));
      const info = el('div', 'file-info');
      info.append(el('div', 'file-name', entry.file.name), el('div', 'file-meta', formatSize(entry.file.size)));
      top.append(info);
      const remove = el('button', 'remove-file', '×');
      remove.id = `remove-file-${index}`;
      remove.type = 'button';
      remove.setAttribute('aria-label', `移除 ${entry.file.name}`);
      remove.addEventListener('click', () => { state.files = state.files.filter(item => item.id !== entry.id); renderFiles(); });
      top.append(remove);
      const controls = el('div', 'file-controls');
      const label = el('label', '', '资料类型');
      const select = el('select');
      select.id = `file-role-${index}`;
      select.setAttribute('aria-label', `${entry.file.name} 的资料类型`);
      const availableRoles = review ? reviewRoles : roles;
      if (!availableRoles.some(([role]) => role === entry.role)) {
        const currentTitle = [...roles, ...reviewRoles].find(([role]) => role === entry.role)?.[1];
        const option = el('option', '', entry.identifying ? '正在辨别文件类型…' : currentTitle ? `${currentTitle}（请重新选择类型）` : '请选择资料类型');
        option.value = entry.role;
        option.disabled = true;
        select.append(option);
      }
      availableRoles.forEach(([value, title]) => { const option = el('option', '', title); option.value = value; select.append(option); });
      select.value = entry.role;
      select.disabled = entry.identifying;
      select.addEventListener('change', () => {
        entry.role = select.value;
        if (review) { entry.primary = false; entry.usage = 'reference'; }
        renderFiles();
      });
      label.append(select);
      const primaryLabel = el('label', 'primary-checkbox');
      const primary = el('input');
      primary.type = 'checkbox';
      primary.id = `file-primary-${index}`;
      primary.checked = entry.primary;
      primary.disabled = review;
      primary.setAttribute('aria-label', `将 ${entry.file.name} 设为主资料`);
      primary.addEventListener('change', () => { entry.primary = primary.checked; usage.disabled = entry.primary; usage.value = entry.primary ? 'primary' : entry.usage; updateFileSummary(); validateChosenFiles(); updateSubmit(); });
      primaryLabel.append(primary, el('span', '', review ? '无需主资料' : '主资料'));
      const usageLabel = el('label', '', '资料用途');
      const usage = el('select');
      usage.id = `file-usage-${index}`;
      usage.setAttribute('aria-label', `${entry.file.name} 的资料用途`);
      [['primary','学习主线'],['explanation','补充解释'],['example','补充例证'],['practice','题目与解析'],['reference','仅作对照或存档']].forEach(([value,title]) => { const option=el('option','',title); option.value=value; option.disabled=value==='primary'; usage.append(option); });
      usage.value = entry.primary ? 'primary' : entry.usage;
      usage.disabled = entry.primary || review;
      usage.addEventListener('change', () => { entry.usage = usage.value; validateChosenFiles(); updateSubmit(); });
      usageLabel.append(usage);
      const purposeLabel = el('label', '', '具体要求（选填）');
      const purpose = el('input');
      purpose.type = 'text'; purpose.maxLength = 1000;
      purpose.id = `file-purpose-${index}`;
      purpose.value = entry.purpose;
      purpose.setAttribute('aria-label', `${entry.file.name} 的具体要求`);
      purpose.placeholder = '例如：案例融入讲解，重点比较适用条件';
      purpose.addEventListener('input', () => { entry.purpose = purpose.value; });
      purposeLabel.append(purpose);
      controls.append(label, primaryLabel, usageLabel, purposeLabel);
      row.append(top, controls);
      list.append(row);
    });
    updateFileSummary();
    validateChosenFiles();
    updateSubmit();
  }
  function updateFileSummary() {
    byId('file-summary').textContent = `${state.files.length} 份资料 · 合计 ${formatSize(state.files.reduce((sum, entry) => sum + entry.file.size, 0))} · ${isReview() ? '复盘文件仅用于对照' : `主资料 ${state.files.filter(entry => entry.primary).length} 份`}`;
    byId('file-summary').hidden = !state.files.length;
  }
  function fileBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result);
        const separator = result.indexOf(',');
        if (separator < 0) { reject(new Error('Could not read file')); return; }
        resolve(result.slice(separator + 1));
      };
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.readAsDataURL(file);
    });
  }
  async function submit(event) {
    event.preventDefault();
    validateChosenFiles();
    updateSubmit();
    if (byId('submit-job').disabled) return;
    const task = learningTask();
    state.submitting = true;
    showMessage('submit-error', '');
    const fields = [...byId('conversion-form').querySelectorAll('input,select,textarea,button')];
    fields.forEach(node => { node.disabled = true; });
    updateSubmit();
    try {
      const files = [];
      for (const entry of state.files) files.push({ name: entry.file.name, role: entry.role, primary: entry.primary, usage: entry.primary ? 'primary' : entry.usage, purpose: entry.purpose.trim(), data: await fileBase64(entry.file) });
      const body = {
        title: byId('book-title').value.trim() || (state.files.find(entry => entry.primary)?.file.name || (task === 'targeted-review' ? '学习记录复盘专题' : '交互学习教材')).replace(/\.[^.]+$/, '').slice(0, 120), mode: byId('material-mode').value,
        learningTask: task, learner: task === 'textbook' ? '' : byId('learner').value.trim(),
        studyDays: task === 'textbook' ? 5 : Number(byId('study-days').value), minutesPerDay: task === 'textbook' ? 150 : Number(byId('minutes-per-day').value),
        scope: byId('scope').value.trim(), consent: byId('consent').checked, consentProvider: state.config.providerId, files
      };
      if (state.config.accessCodeRequired) body.accessCode = byId('access-code').value;
      const response = await api('/api/jobs', { method: 'POST', body: JSON.stringify(body) }, null, 120000);
      const raw = await response.json();
      const receipt = safeTask(raw);
      if (!receipt) throw new Error('Missing task receipt');
      state.tasks.push(receipt);
      state.selectedId = receipt.id;
      saveTasks();
      state.files = [];
      byId('conversion-form').reset();
      updateTaskView();
      await openTask(receipt, true);
    } catch (error) {
      const reviewHint = task === 'targeted-review' ? ' 请确认完整备份与原课程的版本相互对应；原文件和原学习记录保持不变，复盘将生成独立专题。' : '';
      showMessage('submit-error', cleanError(error, '资料未能确认提交，请检查连接后重试。若请求已到达服务，任务可能已经建立，请勿连续重复提交。') + reviewHint);
      if (error.httpStatus === 503) await loadConfig();
    } finally {
      state.submitting = false;
      fields.forEach(node => { node.disabled = false; });
      renderFiles();
    }
  }
  function cancelPolling() { clearTimeout(state.pollTimer); state.pollTimer = null; }
  async function openTask(task, focus = false) {
    cancelPolling();
    showMessage('deletion-message', '');
    state.requestVersion += 1;
    state.task = task;
    state.job = null;
    state.selectedId = task.id;
    saveTasks();
    byId('prepare-view').hidden = true;
    byId('job-panel').hidden = false;
    byId('job-title').textContent = '正在读取任务';
    byId('job-message').textContent = '正在恢复本次转换的实际状态。';
    byId('job-status').textContent = '读取中';
    byId('progress-steps').replaceChildren();
    byId('event-list').replaceChildren();
    byId('job-checks').hidden = true;
    byId('work-estimate').hidden = true;
    byId('review-job-note').hidden = true;
    byId('no-events').hidden = false;
    byId('job-expiry').textContent = '';
    ['download-job', 'retry-job', 'cancel-job'].forEach(id => { byId(id).hidden = true; });
    showMessage('job-error', '');
    if (focus) { byId('job-panel').focus({ preventScroll: true }); byId('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    await refreshTask();
  }
  async function refreshTask() {
    if (!state.task) return;
    const task = state.task;
    const version = state.requestVersion;
    const pollVersion = ++state.pollVersion;
    try {
      const response = await api(taskPath(task), {}, task);
      const job = await response.json();
      if (version !== state.requestVersion || pollVersion !== state.pollVersion || state.task?.id !== task.id) return;
      if (!job || typeof job.status !== 'string') throw new Error('Invalid job status');
      state.job = job;
      showMessage('job-error', '');
      renderJob(job);
      if (!terminal.has(job.status)) state.pollTimer = setTimeout(refreshTask, 2500);
    } catch (error) {
      if (version !== state.requestVersion || pollVersion !== state.pollVersion) return;
      showMessage('job-error', cleanError(error, '暂时无法读取进度，正在尝试重新连接。请不要重复提交资料。'));
      if ([401, 403, 404, 410].includes(error.httpStatus)) {
        byId('job-status').textContent = '任务不可访问';
        byId('job-message').textContent = '任务可能已到期清理，或当前浏览器的任务凭证已失效。';
        byId('delete-job').textContent = '移除本机任务入口';
        ['download-job', 'retry-job', 'cancel-job'].forEach(id => { byId(id).hidden = true; });
      } else state.pollTimer = setTimeout(refreshTask, 6000);
    }
  }
  function progressIndex(stage) {
    const mapped = { inventory: 'extracting', estimating: 'extracting', testing: 'validating', running: 'extracting' }[stage] || stage;
    return progress.findIndex(([key]) => key === mapped);
  }
  function renderEstimate(estimate) {
    byId('work-estimate').hidden = !estimate;
    if (!estimate) return;
    const known = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    const integer = value => known(value) ? value.toLocaleString('zh-CN') : '待确定';
    const range = (value, digits = 0) => {
      if (!value || !known(value.low)) return '未知';
      const format = n => n.toLocaleString('zh-CN', { maximumFractionDigits: digits });
      if (!known(value.high)) return `至少 ${format(value.low)}，上限待确定`;
      return value.low === value.high ? format(value.low) : `${format(value.low)}–${format(value.high)}`;
    };
    const scope = estimate.scope || {};
    const calls = estimate.calls || {};
    byId('estimate-phase').textContent = `${estimate.phase || '当前阶段'}${estimate.testDouble ? ' · 测试数据，非真实用量' : ''}`;
    byId('estimate-counts').replaceChildren(...[
      ['页或文字段', scope.pageCount], ['章节', scope.chapterCount], ['处理单元', scope.unitCount], ['抽检样本', scope.sampleCount]
    ].map(([label, count]) => { const node = el('div'); node.append(el('strong', '', integer(count)), el('span', '', label)); return node; }));
    byId('estimate-range').textContent = `本阶段剩余成功回复：${range(calls.successfulResponses)}。计入最多三次连接尝试后，请求次数：${range(calls.networkAttempts)}。`;
    byId('estimate-budget').textContent = `已请求 ${integer(calls.spentModelCalls)} 次 / 任务限额 ${integer(calls.maxModelCalls)} 次，尚余 ${integer(calls.availableModelCalls)} 次。失败和重试计入限额，读取已有缓存不占调用次数。`;
    const metrics = estimate.metrics || {};
    const duration = metrics.elapsedSeconds?.status === 'conditional' ? `${range(metrics.elapsedSeconds, 1)} 秒` : '未知';
    const tokenRange = metrics.inputTokens?.status === 'conditional' && metrics.outputTokens?.status === 'conditional'
      ? `输入 ${range(metrics.inputTokens)} / 输出 ${range(metrics.outputTokens)}` : '未知';
    const cost = estimate.priceSupplied && metrics.cost?.status === 'conditional'
      ? `${range(metrics.cost, 6)} ${metrics.cost.currency || ''}（按显式单价计算）` : '未知';
    byId('estimate-metrics').textContent = `剩余成功请求的条件估计：模型用时 ${duration}；tokens ${tokenRange}；费用 ${cost}。${estimate.calibrated ? '依据已提供或已记录的阶段样本，样本范围不是保证。' : '尚无完整阶段基线，不推测分钟数、tokens 或费用。'}`;
    const usage = estimate.usage || {};
    const outcomes = usage.outcomes || {};
    const total = usage.totals?.totalTokens;
    const measured = total && known(total.knownTotal) ? `${integer(total.knownTotal)}${total.complete ? '' : '（只含已知部分）'}` : '未知';
    byId('estimate-history').textContent = `已记录成功 ${integer(outcomes.success)} 次、失败 ${integer(outcomes.failed)} 次、缓存命中 ${integer(outcomes.cacheHits)} 次；已知 tokens ${measured}。${known(usage.unclassifiedAttempts) && usage.unclassifiedAttempts > 0 ? `另有 ${integer(usage.unclassifiedAttempts)} 次请求结果未完整记录。` : ''}`;
    const pending = estimate.stageCoverage?.unestimatedStages || [];
    const extra = [
      pending.includes('exclusion-review') && '高风险排除复核',
      pending.includes('preparation-plan') && '备考规划与逐单元学习流审查'
    ].filter(Boolean).join('、') || '部分审阅步骤';
    byId('estimate-note').textContent = (estimate.stageCoverage?.status === 'incomplete' ? extra + '尚未计入估算，调用上限、用时和费用暂时未知。' : '') + '按真实页数、单元和样本更新；每单元最多涉及 8 个原页。调用估算不会发起模型请求。用时不含排队、本地构建、浏览器检查和失败重试，不是完成倒计时。重试会重新校验资料与页面，仍匹配的模型回复可复用。';
    const warning = calls.limitAssessment === 'below-minimum' ? '当前剩余额度低于本阶段完成流程的最低调用量；达到限额时会保留检查点并暂停。'
      : calls.limitAssessment === 'may-stop-before-worst-case' ? '章节或样本尚未确定，或修复重试较多时，可能达到本任务调用限额。' : '';
    showMessage('estimate-warning', warning);
  }
  function renderJob(job) {
    renderEstimate(job.estimate);
    const stopped = terminal.has(job.status) && job.status !== 'ready';
    const stage = job.status === 'ready' ? 'ready' : (job.stage || job.status);
    byId('job-title').textContent = job.title || '你的学习教材';
    byId('job-status').textContent = statusText(terminal.has(job.status) ? job.status : stage);
    byId('job-status').classList.toggle('is-error', stopped && job.status !== 'cancelled');
    byId('job-message').textContent = job.message || (job.status === 'queued' ? '资料已收到，等待处理。' : '正在按资料范围处理。');
    byId('job-kicker').textContent = job.status === 'ready' ? '制作完成' : '转换进度';
    showMessage('review-job-note', job.learningTask === 'targeted-review' ? (stopped ? '复盘未完成。请根据上方原因核对完整学习备份与原课程、题目和答案版本是否匹配；不要用无关版本替代。原文件与原学习记录保留，后续复盘仍会生成独立专题。' : '本次将围绕当前仍不懂的题生成独立复盘专题。原文件与原学习记录保留；新专题中的练习记录独立保存。') : '');
    byId('delete-job').textContent = '删除资料与成品';
    const stageIndex = progressIndex(stage);
    const events = Array.isArray(job.events) ? job.events : [];
    // Mark only stages evidenced by server events; do not invent percentages or elapsed progress.
    const reported = new Set(events.map(event => progressIndex(event.stage)).filter(index => index >= 0));
    const steps = progress.map(([key, title, detail], index) => {
      const node = el('li', 'progress-step');
      const done = !stopped && (key === 'ready' ? job.status === 'ready' :
        reported.has(index) && (job.status === 'ready' || index < stageIndex));
      const current = !stopped && index === stageIndex;
      node.classList.toggle('is-done', done);
      node.classList.toggle('is-current', current);
      if (current) node.setAttribute('aria-current', 'step');
      node.append(el('span', 'progress-indicator', done ? '✓' : ''), el('span', '', title), el('small', '', detail));
      return node;
    });
    byId('progress-steps').replaceChildren(...steps);
    byId('event-list').replaceChildren();
    const recentEvents = events.slice(-60).reverse();
    recentEvents.forEach(event => {
      const item = el('li');
      const date = formatDate(event.at);
      if (date) { const time = el('time', '', date); item.append(time); }
      item.append(el('span', '', typeof event.message === 'string' ? event.message : statusText(event.stage)));
      byId('event-list').append(item);
    });
    byId('no-events').hidden = recentEvents.length > 0;
    byId('check-list').replaceChildren();
    const checks = Array.isArray(job.checks) ? job.checks : [];
    checks.forEach(check => {
      const item = el('li');
      const status = ['pass', 'fail', 'warning'].includes(check.status) ? check.status : 'unverified';
      item.append(el('span', `check-label ${status === 'warning' ? 'unverified' : status}`, { pass: '通过', fail: '未通过', warning: '提示', unverified: '未验证' }[status]));
      const info = el('div', '', check.name || '质量检查');
      if (check.detail) info.append(el('span', 'check-detail', check.detail));
      item.append(info);
      byId('check-list').append(item);
    });
    byId('job-checks').hidden = checks.length === 0;
    byId('download-job').hidden = job.status !== 'ready' || !job.downloadAvailable;
    byId('retry-job').hidden = !['needs_attention', 'failed', 'interrupted', 'cancelled'].includes(job.status);
    byId('retry-job').disabled = !state.config?.ready;
    byId('cancel-job').hidden = terminal.has(job.status);
    const expiry = formatDate(job.expiresAt);
    byId('job-expiry').textContent = expiry ? `本任务预计于 ${expiry} 到期清理。请在此前下载成品。` : '资料和成品会按服务规定的保留期限清理，请及时下载。';
    renderSavedTasks();
  }
  async function action(kind) {
    if (!state.task) return;
    const button = byId(`${kind}-job`);
    const task = state.task;
    button.disabled = true;
    showMessage('job-error', '');
    try {
      await api(`${taskPath(task)}/${kind}`, { method: 'POST', body: '{}' }, task);
      if (state.task?.id !== task.id) return;
      cancelPolling();
      await refreshTask();
    } catch (error) {
      showMessage('job-error', cleanError(error));
    } finally { button.disabled = false; }
  }
  function confirmAction(title, message, label) {
    return new Promise(resolve => {
      const dialog = byId('confirm-dialog');
      byId('confirm-title').textContent = title;
      byId('confirm-message').textContent = message;
      byId('confirm-yes').textContent = label;
      let resolved = false;
      const finish = value => {
        if (resolved) return;
        resolved = true;
        dialog.close();
        byId('confirm-yes').onclick = null;
        byId('confirm-no').onclick = null;
        dialog.oncancel = null;
        resolve(value);
      };
      byId('confirm-yes').onclick = () => finish(true);
      byId('confirm-no').onclick = () => finish(false);
      dialog.oncancel = event => { event.preventDefault(); finish(false); };
      dialog.showModal();
      byId('confirm-no').focus();
    });
  }
  async function deleteTask() {
    if (!state.task) return;
    const task = state.task;
    const accepted = await confirmAction('删除这次转换？', '将取消处理并删除服务上的原资料、成品和任务记录。已经下载到你的设备上的 HTML 不受影响。此操作无法撤销。', '确认删除');
    if (!accepted) return;
    byId('delete-job').disabled = true;
    try {
      try { await api(taskPath(task), { method: 'DELETE' }, task); }
      catch (error) { if (![401, 403, 404, 410].includes(error.httpStatus)) throw error; }
      state.tasks = state.tasks.filter(item => item.id !== task.id);
      if (state.task?.id === task.id) {
        showPreparation();
        showMessage('deletion-message', '本次转换已删除，或已不再可访问。本机任务入口已移除。你下载的文件不受影响。');
      }
      saveTasks();
    } catch (error) { showMessage('job-error', cleanError(error)); }
    finally { byId('delete-job').disabled = false; }
  }
  async function download() {
    if (!state.task) return;
    const task = state.task;
    const job = state.job;
    byId('download-job').disabled = true;
    showMessage('job-error', '');
    try {
      const response = await api(`${taskPath(task)}/download`, {}, task, 120000);
      const blob = await response.blob();
      if (!blob.size) throw new Error('Empty download');
      const url = URL.createObjectURL(blob);
      const anchor = el('a');
      anchor.href = url;
      const name = (job?.title || '交互学习教材').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 100);
      anchor.download = `${name}.html`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      showMessage('job-error', '');
    } catch (error) { showMessage('job-error', cleanError(error, '下载未完成，请检查连接后重试。')); }
    finally { byId('download-job').disabled = false; }
  }
  function showPreparation() {
    cancelPolling();
    state.requestVersion += 1;
    state.task = null;
    state.job = null;
    state.selectedId = null;
    saveTasks();
    byId('job-panel').hidden = true;
    byId('prepare-view').hidden = false;
    byId('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  byId('file-input').addEventListener('change', event => { chooseFiles(event.target.files); event.target.value = ''; });
  const dropZone = byId('drop-zone');
  ['dragenter', 'dragover'].forEach(name => dropZone.addEventListener(name, event => { event.preventDefault(); dropZone.classList.add('is-dragging'); }));
  ['dragleave', 'drop'].forEach(name => dropZone.addEventListener(name, event => { event.preventDefault(); dropZone.classList.remove('is-dragging'); }));
  dropZone.addEventListener('drop', event => { if (event.dataTransfer) chooseFiles(event.dataTransfer.files); });
  document.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
  document.addEventListener('drop', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
  byId('file-input').addEventListener('focus', () => dropZone.classList.add('has-input-focus'));
  byId('file-input').addEventListener('blur', () => dropZone.classList.remove('has-input-focus'));
  byId('consent').addEventListener('change', updateSubmit);
  document.querySelectorAll('input[name="learningTask"]').forEach(input => input.addEventListener('change', updateTaskView));
  ['learner', 'study-days', 'minutes-per-day'].forEach(id => byId(id).addEventListener('input', updateSubmit));
  byId('access-code').addEventListener('input', updateSubmit);
  byId('conversion-form').addEventListener('submit', submit);
  byId('refresh-service').addEventListener('click', loadConfig);
  byId('material-mode').addEventListener('change', updateModeHint);
  byId('history-toggle').addEventListener('click', () => {
    const hidden = !byId('saved-tasks').hidden;
    byId('saved-tasks').hidden = hidden;
    byId('history-toggle').setAttribute('aria-expanded', String(!hidden));
    if (!hidden) byId('saved-tasks').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  byId('cancel-job').addEventListener('click', async () => {
    if (await confirmAction('取消本次转换？', '已完成的处理记录会保留，但本次转换将停止。你可以稍后重试，或主动删除资料。', '确认取消')) action('cancel');
  });
  byId('retry-job').addEventListener('click', () => action('retry'));
  byId('delete-job').addEventListener('click', deleteTask);
  byId('download-job').addEventListener('click', download);
  byId('new-job').addEventListener('click', showPreparation);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.task && (!state.job || !terminal.has(state.job.status))) { cancelPolling(); refreshTask(); }
  });
  window.addEventListener('online', () => { loadConfig(); if (state.task) { cancelPolling(); refreshTask(); } });
  loadTasks();
  renderSavedTasks();
  updateTaskView();
  loadConfig().then(() => {
    const selected = state.tasks.find(task => task.id === state.selectedId);
    if (selected) openTask(selected);
  });
})();
