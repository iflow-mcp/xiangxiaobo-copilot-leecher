import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ReviewSession, ReviewStatus } from './types.js';

/**
 * Session 在磁盘上的序列化格式（不含 agentResolve 回调）
 */
interface PersistedSession {
  sessionId: string;
  taskId: string;
  summary: string;
  details?: string;
  status: ReviewStatus;
  feedback?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * 共享状态管理 - 基于文件系统的持久化
 * 
 * Session 数据持久化到 /tmp/copilot-reviewer-sessions/ 目录，
 * 使多个 VS Code / MCP 实例能够共享同一份 session 数据。
 * agentResolve 回调仅存在于创建该 session 的进程内存中。
 */
class SharedState {
  private readonly sessionDir: string;
  /** 进程本地的 agentResolve 回调（不可序列化） */
  private resolvers: Map<string, (feedback: string) => void> = new Map();

  constructor() {
    this.sessionDir = join(tmpdir(), 'copilot-reviewer-sessions');
    if (!existsSync(this.sessionDir)) {
      mkdirSync(this.sessionDir, { recursive: true });
    }
  }

  private sessionPath(sessionId: string): string {
    return join(this.sessionDir, `${sessionId}.json`);
  }

  private readSession(sessionId: string): PersistedSession | undefined {
    const filePath = this.sessionPath(sessionId);
    try {
      if (!existsSync(filePath)) return undefined;
      const data = readFileSync(filePath, 'utf-8');
      return JSON.parse(data) as PersistedSession;
    } catch {
      return undefined;
    }
  }

  private writeSession(session: PersistedSession): void {
    const filePath = this.sessionPath(session.sessionId);
    writeFileSync(filePath, JSON.stringify(session, null, 2), 'utf-8');
  }

  private toReviewSession(persisted: PersistedSession): ReviewSession {
    const session: ReviewSession = { ...persisted };
    const resolver = this.resolvers.get(persisted.sessionId);
    if (resolver) {
      session.agentResolve = resolver;
    }
    return session;
  }

  /**
   * 创建新的审查会话
   */
  createSession(session: ReviewSession): void {
    // 保存 agentResolve 到进程内存
    if (session.agentResolve) {
      this.resolvers.set(session.sessionId, session.agentResolve);
    }
    // 序列化到磁盘（不含回调）
    const { agentResolve, ...persisted } = session;
    this.writeSession(persisted);
  }

  /**
   * 获取审查会话
   */
  getSession(sessionId: string): ReviewSession | undefined {
    const persisted = this.readSession(sessionId);
    if (!persisted) return undefined;
    return this.toReviewSession(persisted);
  }

  /**
   * 获取所有待审查的会话
   */
  getPendingSessions(): ReviewSession[] {
    return this.getAllSessions().filter(s => s.status === 'pending');
  }

  /**
   * 获取所有会话
   */
  getAllSessions(): ReviewSession[] {
    try {
      const files = readdirSync(this.sessionDir).filter(f => f.endsWith('.json'));
      const sessions: ReviewSession[] = [];
      for (const file of files) {
        try {
          const data = readFileSync(join(this.sessionDir, file), 'utf-8');
          const persisted = JSON.parse(data) as PersistedSession;
          sessions.push(this.toReviewSession(persisted));
        } catch {
          // 忽略损坏的文件
        }
      }
      return sessions.sort((a, b) => b.createdAt - a.createdAt);
    } catch {
      return [];
    }
  }

  /**
   * 更新会话状态
   */
  updateSession(sessionId: string, updates: Partial<ReviewSession>): boolean {
    const persisted = this.readSession(sessionId);
    if (!persisted) return false;

    const { agentResolve, ...safeUpdates } = updates;
    Object.assign(persisted, safeUpdates, { updatedAt: Date.now() });
    this.writeSession(persisted);

    if (agentResolve) {
      this.resolvers.set(sessionId, agentResolve);
    }
    return true;
  }

  /**
   * 提供审查反馈
   */
  provideFeedback(sessionId: string, feedback: string): boolean {
    const persisted = this.readSession(sessionId);
    if (!persisted || persisted.status !== 'pending') {
      return false;
    }

    // 判断是否批准
    const normalizedFeedback = feedback.toLowerCase().trim();
    const isApproved = normalizedFeedback === 'ok' ||
                       normalizedFeedback === 'approved' ||
                       normalizedFeedback === 'lgtm' ||
                       normalizedFeedback === '通过';

    persisted.status = isApproved ? 'approved' : 'needs_revision';
    persisted.feedback = feedback;
    persisted.updatedAt = Date.now();
    this.writeSession(persisted);

    // 通知等待中的 agent（如果在本进程中）
    const resolver = this.resolvers.get(sessionId);
    if (resolver) {
      resolver(feedback);
      this.resolvers.delete(sessionId);
    }

    return true;
  }

  /**
   * 清理旧会话
   */
  cleanup(maxAge: number = 24 * 60 * 60 * 1000): void {
    const now = Date.now();
    try {
      const files = readdirSync(this.sessionDir).filter(f => f.endsWith('.json'));
      for (const file of files) {
        try {
          const filePath = join(this.sessionDir, file);
          const data = readFileSync(filePath, 'utf-8');
          const session = JSON.parse(data) as PersistedSession;
          if (now - session.createdAt > maxAge) {
            unlinkSync(filePath);
            const id = file.replace('.json', '');
            this.resolvers.delete(id);
          }
        } catch {
          // 忽略
        }
      }
    } catch {
      // 忽略
    }
  }
}

// 导出单例
export const sharedState = new SharedState();
