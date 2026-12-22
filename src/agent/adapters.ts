import {
  STROFA_AGENT_API_VERSION,
  STROFA_AGENT_PROTOCOL,
  type AgentManifest,
  type AgentToolDefinition,
} from './toolDefinitions';
import type {
  AgentCallResponse,
  AgentStateSnapshot,
  StrofaAgentController,
} from './strofaAgentCore';

export interface WebMcpToolRegistration {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args: unknown) => Promise<string>;
}

export interface WebMcpModelContextLike {
  registerTool?: (
    tool: WebMcpToolRegistration,
    options?: { signal?: AbortSignal }
  ) => void | Promise<void>;
}

export interface StrofaWindowApi {
  readonly version: string;
  readonly protocol: string;
  readonly transportStatus: {
    webmcp: 'document.modelContext' | 'navigator.modelContext' | 'unavailable';
    postMessage: 'same-origin';
    windowGlobal: 'active';
  };
  listTools: () => readonly AgentToolDefinition[];
  getSchema: () => AgentManifest;
  getState: () => AgentStateSnapshot;
  call: (toolName: string, args?: unknown) => Promise<AgentCallResponse>;
  subscribe: (listener: (state: AgentStateSnapshot) => void) => () => void;
}

declare global {
  interface Window {
    strofa?: StrofaWindowApi;
  }
}

export interface MountedAdapterHandle {
  webmcpTransport: 'document.modelContext' | 'navigator.modelContext' | 'unavailable';
  webmcpRegisteredCount: number;
  dispose: () => void;
}

export interface PostMessageRequestEnvelope {
  protocol: string;
  id: string;
  type: 'listTools' | 'getSchema' | 'getState' | 'call';
  tool?: string;
  args?: unknown;
}

export interface PostMessageResponseEnvelope {
  protocol: string;
  type: 'result';
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
}

/**
 * Registers all Strofa tools via WebMCP:
 * - Prefers current W3C draft `document.modelContext.registerTool(tool, { signal })`
 * - Falls back to early Chromium preview `navigator.modelContext.registerTool`
 * - Never calls deprecated/removed `provideContext()` or `clearContext()`.
 */
export function mountWebMcpAdapter(
  controller: StrofaAgentController,
  env?: { doc?: Document | { modelContext?: WebMcpModelContextLike }; nav?: Navigator | { modelContext?: WebMcpModelContextLike } }
): {
  transport: 'document.modelContext' | 'navigator.modelContext' | 'unavailable';
  registeredCount: number;
  dispose: () => void;
} {
  const doc = env?.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const nav = env?.nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);

  const docCtx = (doc as { modelContext?: WebMcpModelContextLike } | undefined)?.modelContext;
  const navCtx = (nav as { modelContext?: WebMcpModelContextLike } | undefined)?.modelContext;

  const targetCtx =
    docCtx && typeof docCtx.registerTool === 'function'
      ? docCtx
      : navCtx && typeof navCtx.registerTool === 'function'
        ? navCtx
        : null;

  const transport: 'document.modelContext' | 'navigator.modelContext' | 'unavailable' =
    targetCtx === docCtx && targetCtx !== null
      ? 'document.modelContext'
      : targetCtx === navCtx && targetCtx !== null
        ? 'navigator.modelContext'
        : 'unavailable';

  if (!targetCtx || typeof targetCtx.registerTool !== 'function') {
    return {
      transport: 'unavailable',
      registeredCount: 0,
      dispose: () => undefined,
    };
  }

  const abortController = new AbortController();
  let registeredCount = 0;

  for (const tool of controller.listTools()) {
    try {
      const maybePromise = targetCtx.registerTool(
        {
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema as unknown as Record<string, unknown>,
          execute: async (rawArgs: unknown) => {
            const response = await controller.call(tool.name, rawArgs);
            return JSON.stringify(response);
          },
        },
        { signal: abortController.signal }
      );
      if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
        void (maybePromise as Promise<void>).catch(() => {
          // Ignore individual registration rejections from experimental browser previews
        });
      }
      registeredCount += 1;
    } catch {
      // Continue registering remaining tools cleanly
    }
  }

  return {
    transport,
    registeredCount,
    dispose: () => {
      abortController.abort();
    },
  };
}

/**
 * Checks whether an incoming postMessage event origin is permitted.
 * By default, ONLY same-origin messages (or opaque `file://` self-window messages)
 * are allowed; cross-origin origins are rejected unless explicitly allowlisted.
 */
export function isAllowedMessageOrigin(
  eventOrigin: string,
  eventSource: unknown,
  currentOrigin: string,
  selfWindow: unknown,
  allowedOrigins?: readonly string[]
): boolean {
  if (allowedOrigins && allowedOrigins.length > 0 && allowedOrigins.includes(eventOrigin)) {
    return true;
  }
  if (currentOrigin && currentOrigin !== 'null') {
    return eventOrigin === currentOrigin;
  }
  // On `file://`, browsers report origin as "null"; restrict strictly to self window
  return eventOrigin === 'null' && eventSource === selfWindow;
}

/**
 * Mounts a strict same-origin `postMessage` JSON-RPC bridge (`strofa.agent.v1`).
 * Never uses wildcard targetOrigin `'*'` for replies except opaque `file://` self-origin.
 */
export function mountPostMessageAdapter(
  controller: StrofaAgentController,
  options?: {
    win?: Pick<Window, 'addEventListener' | 'removeEventListener' | 'location' | 'postMessage'>;
    allowedOrigins?: readonly string[];
  }
): () => void {
  const win =
    options?.win ?? (typeof window !== 'undefined' ? window : undefined);
  if (!win) return () => undefined;

  const currentOrigin = win.location?.origin || '';

  const onMessage = async (event: MessageEvent<unknown>) => {
    if (
      !isAllowedMessageOrigin(
        event.origin,
        event.source,
        currentOrigin,
        win,
        options?.allowedOrigins
      )
    ) {
      return;
    }

    const data = event.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    const envelope = data as Partial<PostMessageRequestEnvelope>;
    if (envelope.protocol !== STROFA_AGENT_PROTOCOL) return;
    if (typeof envelope.id !== 'string' || !envelope.id.trim()) return;

    const replyTarget = event.source as { postMessage?: (msg: unknown, targetOrigin: string) => void } | null;
    if (!replyTarget || typeof replyTarget.postMessage !== 'function') return;

    const targetOrigin =
      event.origin && event.origin !== 'null' ? event.origin : currentOrigin || '*';

    const reply = (payload: PostMessageResponseEnvelope) => {
      replyTarget.postMessage!(payload, targetOrigin);
    };

    try {
      if (envelope.type === 'listTools') {
        reply({
          protocol: STROFA_AGENT_PROTOCOL,
          type: 'result',
          id: envelope.id,
          ok: true,
          result: controller.listTools(),
        });
        return;
      }
      if (envelope.type === 'getSchema') {
        reply({
          protocol: STROFA_AGENT_PROTOCOL,
          type: 'result',
          id: envelope.id,
          ok: true,
          result: controller.getSchema(),
        });
        return;
      }
      if (envelope.type === 'getState') {
        reply({
          protocol: STROFA_AGENT_PROTOCOL,
          type: 'result',
          id: envelope.id,
          ok: true,
          result: controller.getState(),
        });
        return;
      }
      if (envelope.type === 'call') {
        if (typeof envelope.tool !== 'string' || !envelope.tool.trim()) {
          reply({
            protocol: STROFA_AGENT_PROTOCOL,
            type: 'result',
            id: envelope.id,
            ok: false,
            error: { code: 'INVALID_ARGS', message: 'Missing "tool" string in request.' },
          });
          return;
        }
        const callResp = await controller.call(envelope.tool, envelope.args);
        if (callResp.ok) {
          reply({
            protocol: STROFA_AGENT_PROTOCOL,
            type: 'result',
            id: envelope.id,
            ok: true,
            result: callResp.result,
          });
        } else {
          reply({
            protocol: STROFA_AGENT_PROTOCOL,
            type: 'result',
            id: envelope.id,
            ok: false,
            error: callResp.error,
          });
        }
      }
    } catch (err) {
      reply({
        protocol: STROFA_AGENT_PROTOCOL,
        type: 'result',
        id: envelope.id,
        ok: false,
        error: {
          code: 'EXECUTION_ERROR',
          message: err instanceof Error ? err.message : 'Agent bridge error.',
        },
      });
    }
  };

  const listener = onMessage as unknown as EventListener;
  win.addEventListener('message', listener);
  return () => {
    win.removeEventListener('message', listener);
  };
}

/**
 * Mounts all browser agent connectors together:
 * 1. WebMCP (`document.modelContext` / early `navigator.modelContext`)
 * 2. Direct JS API (`window.strofa`)
 * 3. Same-origin `postMessage` bridge (`strofa.agent.v1`)
 */
export function mountAllStrofaAgentAdapters(
  controller: StrofaAgentController,
  options?: { allowedOrigins?: readonly string[] }
): MountedAdapterHandle {
  const webmcp = mountWebMcpAdapter(controller);
  const disposePostMessage = mountPostMessageAdapter(controller, {
    allowedOrigins: options?.allowedOrigins,
  });

  if (typeof window !== 'undefined') {
    const api: StrofaWindowApi = Object.freeze({
      version: STROFA_AGENT_API_VERSION,
      protocol: STROFA_AGENT_PROTOCOL,
      transportStatus: Object.freeze({
        webmcp: webmcp.transport,
        postMessage: 'same-origin' as const,
        windowGlobal: 'active' as const,
      }),
      listTools: () => controller.listTools(),
      getSchema: () => controller.getSchema(),
      getState: () => controller.getState(),
      call: (toolName: string, args?: unknown) => controller.call(toolName, args),
      subscribe: (listener: (state: AgentStateSnapshot) => void) =>
        controller.subscribe(listener),
    });
    window.strofa = api;
  }

  return {
    webmcpTransport: webmcp.transport,
    webmcpRegisteredCount: webmcp.registeredCount,
    dispose: () => {
      webmcp.dispose();
      disposePostMessage();
      if (typeof window !== 'undefined' && window.strofa?.protocol === STROFA_AGENT_PROTOCOL) {
        delete window.strofa;
      }
    },
  };
}
