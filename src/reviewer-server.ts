import express, { Request, Response } from 'express';
import { sharedState } from './shared-state.js';

const app = express();
const PORT = 3456;

// 中间件
app.use(express.json());
app.use(express.static('public'));

/**
 * API: 获取所有审查会话
 */
app.get('/api/sessions', (_req: Request, res: Response) => {
  const sessions = sharedState.getAllSessions();
  res.json({ sessions });
});

/**
 * API: 获取待审查的会话
 */
app.get('/api/sessions/pending', (_req: Request, res: Response) => {
  const sessions = sharedState.getPendingSessions();
  res.json({ sessions });
});

/**
 * API: 获取特定会话的详情
 */
app.get('/api/sessions/:sessionId', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const session = sharedState.getSession(sessionId);
  
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  
  res.json({ session });
});

/**
 * API: 提交审查反馈
 */
app.post('/api/sessions/:sessionId/feedback', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { feedback } = req.body;
  
  if (!feedback || typeof feedback !== 'string' || feedback.trim().length === 0) {
    return res.status(400).json({ error: 'Feedback is required and must be a non-empty string' });
  }
  
  const success = sharedState.provideFeedback(sessionId, feedback.trim());
  
  if (!success) {
    return res.status(404).json({ error: 'Session not found or already reviewed' });
  }
  
  const session = sharedState.getSession(sessionId);
  res.json({ 
    success: true, 
    session,
    message: session?.status === 'approved' 
      ? 'Review approved - Agent can proceed' 
      : 'Feedback provided - Agent will address the issues'
  });
});

/**
 * 健康检查
 */
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ 
    status: 'ok', 
    timestamp: Date.now(),
    pendingSessions: sharedState.getPendingSessions().length,
    totalSessions: sharedState.getAllSessions().length
  });
});

/**
 * 主页 - 提供 Web UI
 */
app.get('/', (_req: Request, res: Response) => {
  res.send(`
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Copilot Leecher — Review Dashboard</title>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      min-height: 100vh;
      padding: 20px;
    }
    
    .container {
      max-width: 1400px;
      margin: 0 auto;
    }
    
    header {
      background: white;
      padding: 20px 30px;
      border-radius: 12px;
      box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
      margin-bottom: 20px;
    }
    
    h1 {
      color: #333;
      font-size: 28px;
      margin-bottom: 8px;
    }
    
    .subtitle {
      color: #666;
      font-size: 14px;
    }
    
    .stats {
      display: flex;
      gap: 15px;
      margin-bottom: 20px;
    }
    
    .stat-card {
      flex: 1;
      background: white;
      padding: 20px;
      border-radius: 12px;
      box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
    }
    
    .stat-value {
      font-size: 32px;
      font-weight: bold;
      color: #667eea;
      margin-bottom: 5px;
    }
    
    .stat-label {
      color: #666;
      font-size: 14px;
    }
    
    .main-content {
      display: grid;
      grid-template-columns: 1fr 2fr;
      gap: 20px;
    }
    
    .session-list {
      background: white;
      border-radius: 12px;
      padding: 20px;
      box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
      max-height: calc(100vh - 240px);
      overflow-y: auto;
    }
    
    .session-list h2 {
      margin-bottom: 15px;
      color: #333;
      font-size: 20px;
    }
    
    .session-item {
      padding: 15px;
      border: 2px solid #eee;
      border-radius: 8px;
      margin-bottom: 10px;
      cursor: pointer;
      transition: all 0.2s;
    }
    
    .session-item:hover {
      border-color: #667eea;
      background: #f8f9ff;
    }
    
    .session-item.active {
      border-color: #667eea;
      background: #f0f2ff;
    }
    
    .session-item.pending {
      border-left: 4px solid #f59e0b;
    }
    
    .session-item.approved {
      border-left: 4px solid #10b981;
    }
    
    .session-item.needs_revision {
      border-left: 4px solid #ef4444;
    }
    
    .session-task-id {
      font-weight: 600;
      color: #333;
      margin-bottom: 5px;
    }
    
    .session-summary {
      font-size: 13px;
      color: #666;
      margin-bottom: 8px;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    
    .session-meta {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: #999;
    }
    
    .status-badge {
      display: inline-block;
      padding: 3px 8px;
      border-radius: 12px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
    }
    
    .status-badge.pending {
      background: #fef3c7;
      color: #92400e;
    }
    
    .status-badge.approved {
      background: #d1fae5;
      color: #065f46;
    }
    
    .status-badge.needs_revision {
      background: #fee2e2;
      color: #991b1b;
    }
    
    .detail-panel {
      background: white;
      border-radius: 12px;
      padding: 30px;
      box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
      max-height: calc(100vh - 240px);
      overflow-y: auto;
    }
    
    .empty-state {
      text-align: center;
      padding: 60px 20px;
      color: #999;
    }
    
    .empty-state svg {
      width: 80px;
      height: 80px;
      margin-bottom: 20px;
      opacity: 0.5;
    }
    
    .detail-section {
      margin-bottom: 25px;
    }
    
    .detail-section h3 {
      color: #333;
      font-size: 16px;
      margin-bottom: 10px;
      padding-bottom: 8px;
      border-bottom: 2px solid #f0f0f0;
    }
    
    .detail-content {
      color: #666;
      line-height: 1.6;
      white-space: pre-wrap;
    }
    
    .feedback-form {
      margin-top: 25px;
      padding-top: 25px;
      border-top: 2px solid #f0f0f0;
    }
    
    .feedback-form textarea {
      width: 100%;
      min-height: 120px;
      padding: 12px;
      border: 2px solid #e5e7eb;
      border-radius: 8px;
      font-family: inherit;
      font-size: 14px;
      resize: vertical;
      transition: border-color 0.2s;
    }
    
    .feedback-form textarea:focus {
      outline: none;
      border-color: #667eea;
    }
    
    .feedback-hint {
      font-size: 13px;
      color: #999;
      margin-top: 8px;
      margin-bottom: 15px;
    }
    
    .button-group {
      display: flex;
      gap: 10px;
    }
    
    button {
      padding: 10px 20px;
      border: none;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
    }
    
    .btn-approve {
      background: #10b981;
      color: white;
      flex: 1;
    }
    
    .btn-approve:hover {
      background: #059669;
    }
    
    .btn-submit {
      background: #667eea;
      color: white;
      flex: 2;
    }
    
    .btn-submit:hover {
      background: #5568d3;
    }
    
    button:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    
    .refresh-btn {
      background: #f3f4f6;
      color: #374151;
      padding: 8px 16px;
      font-size: 13px;
    }
    
    .refresh-btn:hover {
      background: #e5e7eb;
    }
    
    .header-actions {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 15px;
    }
    
    .no-sessions {
      text-align: center;
      padding: 40px 20px;
      color: #999;
    }
    
    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.5; }
    }
    
    .loading {
      animation: pulse 1.5s ease-in-out infinite;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>🦫 Copilot Leecher — Review Dashboard</h1>
      <p class="subtitle">Squeeze every drop out of your premium requests</p>
    </header>
    
    <div class="stats">
      <div class="stat-card">
        <div class="stat-value" id="pendingCount">-</div>
        <div class="stat-label">待审查</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" id="approvedCount">-</div>
        <div class="stat-label">已通过</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" id="revisionCount">-</div>
        <div class="stat-label">需改进</div>
      </div>
    </div>
    
    <div class="main-content">
      <div class="session-list">
        <div class="header-actions">
          <h2>审查会话</h2>
          <button class="refresh-btn" onclick="loadSessions()">🔄 刷新</button>
        </div>
        <div id="sessionList"></div>
      </div>
      
      <div class="detail-panel" id="detailPanel">
        <div class="empty-state">
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"></path>
          </svg>
          <p>选择一个会话查看详情</p>
        </div>
      </div>
    </div>
  </div>
  
  <script>
    let currentSessionId = null;
    let sessions = [];
    
    // 加载会话列表
    async function loadSessions() {
      try {
        const res = await fetch('/api/sessions');
        const data = await res.json();
        sessions = data.sessions;
        renderSessions();
        updateStats();
        
        // 如果当前选中的会话存在，更新详情（但不打断用户输入）
        if (currentSessionId) {
          const session = sessions.find(s => s.sessionId === currentSessionId);
          if (session) {
            // 如果用户正在编辑 textarea，跳过重新渲染详情面板
            const feedbackInput = document.getElementById('feedbackInput');
            const isEditing = feedbackInput && document.activeElement === feedbackInput;
            if (!isEditing) {
              renderDetail(session);
            }
          }
        }
      } catch (error) {
        console.error('Failed to load sessions:', error);
      }
    }
    
    // 渲染会话列表
    function renderSessions() {
      const listEl = document.getElementById('sessionList');
      
      if (sessions.length === 0) {
        listEl.innerHTML = '<div class="no-sessions">暂无审查会话</div>';
        return;
      }
      
      listEl.innerHTML = sessions.map(session => {
        const time = new Date(session.createdAt).toLocaleString('zh-CN');
        return \`
          <div class="session-item \${session.status} \${session.sessionId === currentSessionId ? 'active' : ''}" 
               onclick="selectSession('\${session.sessionId}')">
            <div class="session-task-id">\${escapeHtml(session.taskId)}</div>
            <div class="session-summary">\${escapeHtml(session.summary)}</div>
            <div class="session-meta">
              <span>\${time}</span>
              <span class="status-badge \${session.status}">\${getStatusText(session.status)}</span>
            </div>
          </div>
        \`;
      }).join('');
    }
    
    // 更新统计数据
    function updateStats() {
      const pending = sessions.filter(s => s.status === 'pending').length;
      const approved = sessions.filter(s => s.status === 'approved').length;
      const revision = sessions.filter(s => s.status === 'needs_revision').length;
      
      document.getElementById('pendingCount').textContent = pending;
      document.getElementById('approvedCount').textContent = approved;
      document.getElementById('revisionCount').textContent = revision;
    }
    
    // 选择会话
    function selectSession(sessionId) {
      currentSessionId = sessionId;
      const session = sessions.find(s => s.sessionId === sessionId);
      if (session) {
        renderDetail(session);
        renderSessions(); // 重新渲染以更新活动状态
      }
    }
    
    // 渲染详情面板
    function renderDetail(session) {
      const panel = document.getElementById('detailPanel');
      const time = new Date(session.createdAt).toLocaleString('zh-CN');
      const isPending = session.status === 'pending';
      
      panel.innerHTML = \`
        <div class="detail-section">
          <h3>任务 ID</h3>
          <div class="detail-content"><strong>\${escapeHtml(session.taskId)}</strong></div>
        </div>
        
        <div class="detail-section">
          <h3>工作摘要</h3>
          <div class="detail-content">\${escapeHtml(session.summary)}</div>
        </div>
        
        \${session.details ? \`
          <div class="detail-section">
            <h3>详细说明</h3>
            <div class="detail-content">\${escapeHtml(session.details)}</div>
          </div>
        \` : ''}
        
        <div class="detail-section">
          <h3>状态信息</h3>
          <div class="detail-content">
            <p><strong>状态:</strong> <span class="status-badge \${session.status}">\${getStatusText(session.status)}</span></p>
            <p><strong>创建时间:</strong> \${time}</p>
            <p><strong>会话 ID:</strong> <code>\${session.sessionId}</code></p>
          </div>
        </div>
        
        \${session.feedback ? \`
          <div class="detail-section">
            <h3>审查反馈</h3>
            <div class="detail-content">\${escapeHtml(session.feedback)}</div>
          </div>
        \` : ''}
        
        \${isPending ? \`
          <div class="feedback-form">
            <h3>提供审查反馈</h3>
            <textarea id="feedbackInput" placeholder="输入你的反馈意见...

提示：
- 输入 'ok' 或 'approved' 表示通过审查
- 输入具体意见让 Agent 继续改进"></textarea>
            <div class="feedback-hint">💡 如果工作完成得很好，直接输入 "ok" 或 "approved" 即可</div>
            <div class="button-group">
              <button class="btn-approve" onclick="submitFeedback('ok')">✓ 批准通过</button>
              <button class="btn-submit" onclick="submitFeedback()">📝 提交反馈</button>
            </div>
          </div>
        \` : ''}
      \`;
    }
    
    // 提交反馈
    async function submitFeedback(predefinedFeedback) {
      const feedback = predefinedFeedback || document.getElementById('feedbackInput').value.trim();
      
      if (!feedback) {
        alert('请输入反馈意见');
        return;
      }
      
      try {
        const res = await fetch(\`/api/sessions/\${currentSessionId}/feedback\`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ feedback })
        });
        
        if (!res.ok) {
          throw new Error('Failed to submit feedback');
        }
        
        const data = await res.json();
        alert(data.message || '反馈已提交！');
        
        // 重新加载数据
        await loadSessions();
      } catch (error) {
        console.error('Failed to submit feedback:', error);
        alert('提交失败，请重试');
      }
    }
    
    // 辅助函数
    function getStatusText(status) {
      const map = {
        pending: '待审查',
        approved: '已通过',
        needs_revision: '需改进',
        timeout: '超时'
      };
      return map[status] || status;
    }
    
    function escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }
    
    // 初始化
    loadSessions();
    
    // 自动刷新（每5秒）
    setInterval(loadSessions, 5000);
    
    // 检查 URL 参数
    const urlParams = new URLSearchParams(window.location.search);
    const sessionParam = urlParams.get('session');
    if (sessionParam) {
      setTimeout(() => selectSession(sessionParam), 500);
    }
  </script>
</body>
</html>
  `);
});

/**
 * 启动 HTTP Reviewer 服务器
 * 可由 MCP Server 进程调用，确保共享同一 sharedState 实例
 * 如果端口已被占用（另一个实例已启动），则跳过启动
 */
export function startReviewerServer(port: number = PORT): void {
  const server = app.listen(port, '127.0.0.1', () => {
    console.error(`[Reviewer HTTP Server] Running on http://127.0.0.1:${port}`);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[Reviewer HTTP Server] Port ${port} already in use — another instance is serving the dashboard. Sessions are shared via /tmp/.`);
    } else {
      console.error(`[Reviewer HTTP Server] Failed to start:`, err.message);
    }
  });
}

// 如果直接运行此文件（独立模式），自动启动服务器
const isDirectRun = process.argv[1]?.endsWith('reviewer-server.js');
if (isDirectRun) {
  startReviewerServer();

  // 定期清理旧会话（每小时）
  setInterval(() => {
    sharedState.cleanup();
  }, 60 * 60 * 1000);
}
