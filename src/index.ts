#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { nanoid } from 'nanoid';
import { sharedState } from './shared-state.js';
import { RequestReviewInput, ReviewSession } from './types.js';
import { startReviewerServer } from './reviewer-server.js';

/**
 * Copilot Leecher MCP Server
 *
 * 将「追问 / 后续提问」这种会消耗额外 premium request 的交互，
 * 通过 MCP tool call 的方式合并进同一次 request，实现薅羊毛。
 */
class ReviewerMCPServer {
  private server: Server;
  private readonly reviewerUrl = 'http://127.0.0.1:3456';
  private readonly timeout = 30000000;

  constructor() {
    this.server = new Server(
      {
        name: 'copilot-leecher',
        version: '1.0.0',
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupHandlers();
    this.setupErrorHandling();
  }

  private setupHandlers(): void {
    // 列出可用的工具
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'request_review',
          description: 
            '请求专家审查你完成的工作。调用此工具后，会话将被发送到审查服务器，' +
            '你需要等待专家在 Web 界面上提供反馈。如果反馈是 "ok" 或 "approved"，' +
            '表示工作已通过审查；否则，你需要根据反馈意见改进工作并再次请求审查。',
          inputSchema: {
            type: 'object',
            properties: {
              taskId: {
                type: 'string',
                description: '任务的唯一标识符（例如：task-20260217-001）',
              },
              summary: {
                type: 'string',
                description: '工作摘要：用2-3句话简要描述你完成了什么',
              },
            },
            required: ['taskId', 'summary'],
          },
        },
      ],
    }));

    // 处理工具调用
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      if (request.params.name !== 'request_review') {
        throw new Error(`Unknown tool: ${request.params.name}`);
      }

      const input = (request.params.arguments as unknown) as RequestReviewInput;
      
      // 验证输入
      if (!input.taskId || !input.summary) {
        throw new Error('taskId and summary are required');
      }

      // 创建审查会话
      const sessionId = nanoid(10);
      const session: ReviewSession = {
        sessionId,
        taskId: input.taskId,
        summary: input.summary,
        details: input.details,
        status: 'pending',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      // 创建等待反馈的 Promise
      const feedbackPromise = new Promise<string>((resolve) => {
        session.agentResolve = resolve;
      });

      // 保存会话到共享状态
      sharedState.createSession(session);

      // 同时设置超时（使用 unref 避免阻止进程退出，及时清理 timer）
      let timeoutTimer: ReturnType<typeof setTimeout>;
      const timeoutPromise = new Promise<string>((resolve) => {
        timeoutTimer = setTimeout(() => {
          resolve('TIMEOUT: 审查超时，请稍后重试或联系审查者');
        }, this.timeout);
        timeoutTimer.unref();
      });

      // 等待反馈或超时
      const feedback = await Promise.race([feedbackPromise, timeoutPromise]);
      clearTimeout(timeoutTimer!);

      // 更新会话状态
      const updatedSession = sharedState.getSession(sessionId);
      if (!updatedSession) {
        throw new Error('Session lost');
      }

      // 检查是否批准
      const normalizedFeedback = feedback.toLowerCase().trim();
      const isApproved = normalizedFeedback === 'ok' || 
                         normalizedFeedback === 'approved' ||
                         normalizedFeedback === 'lgtm' ||
                         normalizedFeedback === '通过';

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              status: updatedSession.status,
              feedback: feedback,
              sessionId: sessionId,
              reviewerUrl: `${this.reviewerUrl}?session=${sessionId}`,
              message: isApproved 
                ? '✅ 审查通过！工作完成得很好，可以结束任务了。'
                : `⚠️ 需要改进：${feedback}\n\n请根据反馈意见改进你的工作，然后再次调用 request_review 请求审查。`,
            }, null, 2),
          },
        ],
      };
    });
  }

  private setupErrorHandling(): void {
    this.server.onerror = (error) => {
      console.error('[MCP Error]', error);
    };

    process.on('SIGINT', async () => {
      await this.server.close();
      process.exit(0);
    });
  }

  async run(): Promise<void> {
    // 先启动 HTTP Reviewer 服务器（同进程，共享 sharedState）
    // 如果端口已被占用，会优雅跳过（另一个实例已在提供 dashboard）
    startReviewerServer();

    // 定期清理旧会话（每小时）
    setInterval(() => {
      sharedState.cleanup();
    }, 60 * 60 * 1000);

    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('Copilot Leecher MCP Server running on stdio');
  }
}

// 启动服务器
const server = new ReviewerMCPServer();
server.run().catch(console.error);
