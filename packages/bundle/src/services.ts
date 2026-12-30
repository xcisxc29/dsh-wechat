/**
 * Host surface this plugin needs, declared locally.
 *
 * The shapes match the official controllers shipped inside DSH. They are declared
 * here rather than imported because an installable bundle must not depend on the
 * host's internal packages at build time — the same approach the official
 * `dsh-orb` bundle takes. Anything missing here simply keeps the plugin pending.
 *
 * @module dsh-wechat/services
 */

/** Session identifiers DSH mints look like `session-<uuid>`. */
export type SessionId = string

/** One entry from the host's session list. */
export interface SessionSummary {
  readonly sessionId: SessionId
  readonly updatedAt: number
  readonly cwd?: string
  /**
   * Current list rows carry display values as projection hints. `title` is the title projection's
   * accepted string; older rows exposed it directly, which the optional field below still tolerates.
   */
  readonly projections?: {
    readonly kind?: 'cached' | 'sequenced'
    readonly values?: { readonly title?: unknown }
  }
  readonly title?: string
}

/** One provider, model and reasoning effort — what a session runs on. */
export interface ModelSelection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** One reasoning effort a model accepts. */
export interface ModelReasoningEffort {
  readonly id: string
  readonly name: string
  readonly description?: string
}

/** One model a selector may offer. */
export interface ModelCatalogModel {
  readonly id: string
  readonly name: string
  readonly description?: string
  /**
   * Present only on models that expose reasoning levels.
   *
   * `defaultEffort` is what the host itself selects with, so it is what this plugin passes back
   * rather than leaving the choice to a resolve step the user cannot see.
   */
  readonly reasoning?: {
    readonly efforts: readonly ModelReasoningEffort[]
    readonly defaultEffort?: string
  }
}

/** Models under one provider, which is how the desktop picker groups them. */
export interface ModelProviderGroup {
  readonly id: string
  readonly name: string
  readonly models: readonly ModelCatalogModel[]
}

/** One provider whose models could not be listed, with the host's own reason. */
export interface ModelCatalogFailure {
  readonly id: string
  readonly name: string
  readonly message: string
}

/** Every model the deployment can currently route to. */
export interface ModelCatalog {
  readonly default: ModelSelection
  readonly routableProviders: readonly string[]
  readonly groups: readonly ModelProviderGroup[]
  readonly failures: readonly ModelCatalogFailure[]
}

/**
 * Which model, and which reasoning level, one session runs on.
 *
 * `next` is the selection the next request will use — the pending choice when one was just installed,
 * otherwise the one the last request header logged. `lastUsed` is that logged one on its own. Both are
 * `{provider, model, reasoningEffort?}`, and `null` until the session has a request of its own, which
 * is why the caller falls back to the catalog's default.
 */
export interface ModelSelectionProjection {
  readonly lastUsed: ModelSelection | null
  readonly next: ModelSelection | null
}

/** What one session's registered projections currently hold, as far as this plugin reads them. */
export interface SessionProjections {
  readonly modelSelection?: ModelSelectionProjection
}

/** The current read result: authoritative values, or hints that must not drive a model choice. */
export interface SessionProjectionsValue {
  readonly kind: 'sequenced' | 'migration-required'
  readonly values?: SessionProjections
}

/** The subset of the session controller this plugin drives. */
export interface SessionControllerService {
  /**
   * Create a session with this id.
   *
   * The host reuses a named session only while it is still blank. Once that session has run a turn,
   * the call mints a new session instead — the id it answers with is not the one that was asked for.
   * So this is not an "ensure": callers check for an existing session first, and resume it through
   * {@link SessionControllerService.prompt} rather than re-creating it.
   */
  create(request: {
    readonly sessionId?: SessionId
    readonly cwd?: string
    readonly workspaceId?: string
    readonly agentPreset?: string
  }): Promise<{ readonly sessionId: SessionId; readonly agentPreset?: string }>

  /**
   * Submit a user message to a session.
   *
   * `mode` decides what happens when a turn is already running: `queue` appends the message
   * after it, `steer` interrupts it. When nothing is running the two are equivalent.
   */
  prompt(
    request: {
      readonly requestId: string
      readonly sessionId: SessionId
      readonly mode: 'queue' | 'steer'
      readonly content: readonly { readonly type: 'text'; readonly text: string }[]
      readonly clientTimeZone?: string
    },
    signal: AbortSignal,
  ): Promise<{ readonly accepted: true }>

  /** Recent sessions, newest first. */
  list(
    request: object,
    signal: AbortSignal,
  ): Promise<{ readonly items?: readonly SessionSummary[] } | readonly SessionSummary[]>

  /** Abort the session's current work. */
  cancel(request: { readonly sessionId: SessionId }): Promise<unknown>

  /**
   * Every registered projection for one session, read without activating its Agent.
   *
   * This is the only way to learn which model and reasoning level a *particular* session runs on: the
   * catalog answers deployment-wide, and the picker's default is not the session's choice. It is
   * optional on purpose — the per-session projection is a host generation detail, and a composition
   * that cannot answer must leave `/model` marking the deployment default exactly as it did before,
   * never failing the command. Answers `null` for a session that does not exist.
   */
  projections?(
    request: { readonly sessionId: SessionId },
    signal?: AbortSignal,
  ): Promise<SessionProjectionsValue | null>

  /**
   * Point one session at a model, and optionally at one reasoning level.
   *
   * Takes the session id as an argument instead of resolving the caller, because the person asking
   * is on a phone: the session that must change is the one the conversation is bound to, which is
   * not necessarily the session the agent runs in. Throws when the provider or model is unknown, and
   * when the model does not publish the requested level.
   */
  selectModel(request: {
    readonly sessionId: SessionId
    readonly provider: string
    readonly model: string
    readonly reasoningEffort?: string
  }): Promise<{ readonly selected: ModelSelection }>
}

/**
 * The deployment model catalog.
 *
 * Since DSH 0.2.3-alpha.3 the catalog is its own `modelController` service (backing the `models`
 * Remote namespace) instead of a method on the Session controller. It is reached through `ctx.get`,
 * so a composition that does not mount it still loads the channel; only the model listing needs it.
 */
export interface ModelControllerService {
  catalog(): Promise<ModelCatalog>
}

/** One registered Workspace, as far as this plugin needs it. */
export interface Workspace {
  readonly id: string
  /** Environment whose first directory is where new sessions of this Workspace start. */
  readonly defaultEnvironmentId: string
  readonly title: string
  setTitle(title: string): Promise<void>
}

/**
 * The Workspace registry.
 *
 * Sessions are grouped on the desktop by Workspace: a session created with a bare
 * `cwd` and no workspace lands in the built-in "Ungrouped" bucket, which is not a
 * folder anyone can name. Passing a `workspaceId` is what puts sessions in a named
 * group — and `sessionController.create` accepts `workspaceId` or `cwd`, never both.
 */
export interface WorkspaceRegistryService {
  resolveByPath(path: string): Promise<Workspace | undefined>
  create(path: string, title?: string): Promise<Workspace>
  get(id: string): Workspace | undefined
  list(): readonly Workspace[]
  /**
   * The Workspace that accounts a session, by id. This is authoritative now that a session can
   * change directory without leaving its Workspace.
   */
  resolveBySession?(sessionId: string): Workspace | undefined
  /** The saved environments behind Workspaces; the first resource is the main directory. */
  readonly environments?: {
    mainDirectory(environmentId: string): string
  }
}

/** The current Workspace follow stream, used only to track the archive set. */
export interface WorkspaceControllerService {
  follow(signal: AbortSignal): AsyncIterable<WorkspaceFollowFrame>
}

export interface WorkspaceFollowFrame {
  readonly type: string
  readonly value?: { readonly archivedSessionIds?: readonly string[] }
  readonly archivedSessionIds?: readonly string[]
}

/** Live session registry, used to read a session's header. */
export interface SessionsService {  get(id: SessionId):
    | {
        readonly header?: { readonly cwd?: string; readonly agentPreset?: string }
      }
    | undefined
}

/** Host facts this plugin reads but can live without. */
export interface OptionalServices {
  /** Registered web routes; present in the browser surface. */
  webServer?: {
    readonly port: number
    register(route: {
      kind: 'prefix'
      path: string
      handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>
    }): () => void
  }
  /** Home path helper, when the host exposes one. */
  homePaths?: { home: string }
}

/** One handler registration's disposer. */
export type Disposer = () => void

/**
 * One tool as the registry accepts it.
 *
 * `parameters` is a plain JSON Schema object. The first-party packages build this with
 * `defineTool`, but that helper lives in `@deepseek-ai/dsh-tools`, which a
 * profile-installed plugin cannot resolve — so the schema is written out directly.
 * `defineTool` only converts a parameter spec into exactly this shape.
 */
export interface ToolDefinition {
  readonly name: string
  readonly description: string
  readonly parameters: {
    readonly type: 'object'
    readonly properties: Record<string, unknown>
    readonly required?: readonly string[]
    readonly additionalProperties?: boolean
  }
  readonly output: {
    readonly schema: Record<string, unknown>
    readonly render: (
      args: Record<string, unknown>,
      value: unknown,
    ) => readonly { readonly type: 'text'; readonly text: string }[]
  }
  execute(
    args: unknown,
    exec: ToolRunContext,
  ): Promise<unknown>
}

/** The current execution context's fields this plugin reads. */
export interface ToolRunContext {
  readonly signal: AbortSignal
  readonly agent?: unknown
}

/** The tool registry. */
export interface ToolsService {
  register(definition: ToolDefinition): Disposer
}

/**
 * The Cordis context as this plugin uses it.
 *
 * `effect` owns setup/teardown, `on` subscribes to host events, and `get` reaches
 * optional services without creating a hard dependency on them.
 */
export interface WechatContext {
  readonly sessionController: SessionControllerService
  readonly sessions: SessionsService
  /**
   * Optional: a composition without the Workspace feature still runs the channel,
   * it just leaves sessions in the built-in Ungrouped bucket.
   */
  readonly workspaceRegistry?: WorkspaceRegistryService
  /**
   * Optional: the tool registry. Present in every real composition, and the only way
   * the agent can send a file back to WeChat.
   */
  readonly tools?: ToolsService
  effect(execute: () => void | (() => void)): void
  get(name: string): unknown
  provide(name: string, value: unknown): void
  on(
    name: 'session/created',
    listener: (session: { readonly header?: { readonly cwd?: string; readonly agentPreset?: string } }) => void,
  ): (() => void) | void
  on(
    name: 'agent/assistant-stream',
    listener: (payload: AssistantStreamPayload) => void,
    options?: { readonly global?: boolean; readonly prepend?: boolean },
  ): (() => void) | void
  /**
   * One finished tool call.
   *
   * Optional to receive: the harness dispatches this against the calling agent's scope, so a
   * host-scope plugin may never be inside it. Used only to give tool cards their real status.
   */
  on(
    name: 'tools/result',
    listener: (exec: unknown, result: unknown) => void,
    options?: { readonly global?: boolean; readonly prepend?: boolean },
  ): (() => void) | void
  /**
   * One pending permission prompt, to be answered or delegated.
   *
   * A waterfall: returning an outcome claims the request, calling `next()` leaves it to another
   * answerer. This is what lets a phone-only user answer a prompt the desktop pane would
   * otherwise own, and what makes abstaining on desktop-bound sessions safe.
   */
  on<T>(
    name: 'approval/request',
    listener: (request: unknown, next: () => Promise<T>) => Promise<T>,
    options?: { readonly global?: boolean; readonly prepend?: boolean },
  ): (() => void) | void
  /** One pending structured question, answered or delegated. */
  on<T>(
    name: 'user-questions/request',
    listener: (request: unknown, next: () => Promise<T>) => Promise<T>,
    options?: { readonly global?: boolean; readonly prepend?: boolean },
  ): (() => void) | void
  on(name: string, listener: (...args: unknown[]) => void): (() => void) | void
}

/**
 * One assistant stream frame.
 *
 * DSH emits these while a session is generating; the channel turns them into
 * WeChat replies. The frame is `{ revision, type, attemptId, turn, step }` for
 * `start`, `{ revision, type: 'chunk', chunk }` for `chunk`, and a matching shape
 * for `end`. The text lives one level deeper, on the model chunk.
 *
 * @see `@deepseek-ai/dsh-llm` `AssistantStreamAccumulator` for the chunk variants.
 */
export interface AssistantStreamPayload {
  readonly agent?: { readonly session?: { readonly id?: unknown } }
  readonly frame?: unknown
}

/** What one frame means for the channel. */
export interface StreamFrame {
  /** Session the frame belongs to, when the payload names one. */
  sessionId?: string
  /** Attempt identity, present on current start, chunk and end frames. */
  attemptId?: string
  /** `start`, `chunk` or `end`; retained because a start frame carries no text but does open an attempt. */
  frameType?: string
  /**
   * User-visible text carried by this frame.
   *
   * Only model *output* text appears here. Reasoning deltas are deliberately
   * excluded: they are the model's private scratchpad, not a reply.
   */
  text?: string
  /** Set on a frame that ends the assistant's output, so the reply can be flushed. */
  completed?: boolean
  /**
   * How the attempt ended.
   *
   * `committed` with `committedAs === 'assistant/message'` is the reply that may be delivered.
   * `abandoned` and an `assistant/attempt` commitment are failed attempts and their buffered text
   * must not reach the chat. Undefined is the pre-outcome frame shape, which stays a legacy end.
   */
  attemptOutcome?: 'committed' | 'abandoned' | 'discarded'
  /** Recorded event type for a committed end: only an assistant message is user-visible output. */
  committedAs?: 'assistant/message' | 'assistant/attempt' | string
  /**
   * Every chunk kind this reader has seen, e.g. `text-delta`.
   *
   * Chunk types are a closed set, so a caller can log each one once and learn the stream's
   * whole vocabulary from a single run. That is how a wrong assumption about which chunk
   * announces a tool call gets settled, instead of guessed at a second time.
   */
  chunkType?: string
  /**
   * The field set of a frame this reader could not interpret, e.g. `frame:type,revision;type=start`.
   *
   * Same purpose as {@link chunkType}, for frames that carry no chunk at all.
   */
  frameShape?: string
}

/**
 * Extract the session, visible text, and completion signal from a stream payload.
 *
 * The frame shape is host-owned, so this reads it defensively and tolerates
 * unknown variants rather than throwing. Getting this wrong fails silently — a
 * mismatched field name means the reply is dropped with no error anywhere — so it
 * is written against the documented chunk variants.
 *
 * @param payload - The `agent/assistant-stream` payload.
 */
export function readStreamFrame(payload: AssistantStreamPayload): StreamFrame {
  const rawId = payload.agent?.session?.id
  const sessionId = typeof rawId === 'string' ? rawId : undefined
  const withId: StreamFrame = sessionId === undefined ? {} : { sessionId }

  const frame = payload.frame
  if (typeof frame !== 'object' || frame === null) return withId
  const record = frame as Record<string, unknown>
  const attemptId = typeof record.attemptId === 'string' ? record.attemptId : undefined
  const frameType = typeof record.type === 'string' ? record.type : undefined
  const withMeta: StreamFrame = {
    ...withId,
    ...(attemptId === undefined ? {} : { attemptId }),
    ...(frameType === undefined ? {} : { frameType }),
  }

  if (record.type === 'end') {
    const outcome = record.outcome as
      | { readonly kind?: unknown; readonly eventType?: unknown }
      | undefined
    if (outcome?.kind === 'abandoned') {
      return { ...withMeta, attemptOutcome: 'abandoned' }
    }
    if (outcome?.kind === 'committed') {
      const eventType = typeof outcome.eventType === 'string' ? outcome.eventType : undefined
      if (eventType === 'assistant/attempt') {
        return {
          ...withMeta,
          attemptOutcome: 'discarded',
          ...(eventType === undefined ? {} : { committedAs: eventType }),
        }
      }
      return {
        ...withMeta,
        completed: true,
        attemptOutcome: 'committed',
        ...(eventType === undefined ? {} : { committedAs: eventType }),
      }
    }
    // A pre-outcome end frame still closes the output. Current hosts always include `outcome`.
    return { ...withMeta, completed: true }
  }
  if (record.type === 'start') {
    return attemptId === undefined
      ? {
          ...withMeta,
          frameShape: `frame:${Object.keys(record).join(',')};type=${String(record.type)}`,
        }
      : withMeta
  }

  // The model chunk carries the content; `start` frames carry none.
  const chunk = record.chunk
  if (typeof chunk !== 'object' || chunk === null) {
    // A frame with no chunk is not a shape this reader understands. Reporting the frame kind
    // is the only way to learn what the harness actually sends: the tool-call chunks this
    // plugin keys on were never observed arriving, and an unobserved assumption cannot be
    // distinguished from a wrong one by reading the code.
    return {
      ...withMeta,
      frameShape: `frame:${Object.keys(record).join(',')};type=${String(record.type)}`,
    }
  }
  const item = chunk as Record<string, unknown>
  // Every chunk kind seen, reported once by the caller. Chunk types are a closed set, so this
  // is bounded and shows exactly which vocabulary the stream uses.
  const observed: StreamFrame = { ...withMeta, chunkType: String(item.type) }

  switch (item.type) {
    case 'text-delta':
      // The model's actual output.
      return typeof item.text === 'string' ? { ...observed, text: item.text } : observed
    default:
      // `reasoning-delta`, `block-start`, `block-end`, `usage`, `finish`, and anything added
      // later: not user-visible text.
      //
      // `block-end` and `finish` are deliberately not completion signals, even though they
      // read like ones. `finish` fires once per model step, and a turn that calls tools has
      // several steps, so flushing on it splits one answer into several WeChat messages. Only
      // the `end` frame — handled above — closes the turn.
      return observed
  }
}
